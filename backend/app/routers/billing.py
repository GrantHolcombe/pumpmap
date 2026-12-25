"""Pro subscriptions through Stripe: Checkout to start one, the billing portal to manage it, and
the webhook that keeps app_user's plan in step (ported from Setups.Bike's billing Lambdas).

The webhook, not Checkout's return, is what turns Pro on or off. Its safety rules:
- Every event's Stripe-Signature is checked against the raw body; anything else gets a 400.
- A checked event goes on the job queue (app/jobs.py), which retries it. If it can't be queued it's
  handled at once, and a failure is a 500, so Stripe retries it.
- Each event id goes into stripe_event in the same transaction as the plan change, so a repeated
  delivery does nothing and a failed one can be tried again.
- The subscription is always re-read from Stripe rather than trusting the event's copy, so
  events arriving out of order can't leave a stale plan behind.
- Comped accounts are never changed.
- A subscription whose account was deleted before its first event is cancelled, so nobody pays for
  an account that's gone.
"""

import json
import logging
from datetime import UTC, datetime
from typing import Annotated, Literal

import stripe
from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app import jobs
from app.auth import DB, CurrentUser
from app.config import get_settings
from app.email import EmailInProgress, send_pro_welcome
from app.models import StripeEvent, User
from app.stripe_api import StripeApi, get_stripe

router = APIRouter(prefix="/api/billing", tags=["billing"])
log = logging.getLogger("pumpmap.billing")

PRICE_LOOKUP_KEYS = {"month": "pro_monthly", "year": "pro_yearly"}

# Statuses that keep Pro. past_due keeps it while Stripe retries the card; if every retry fails,
# Stripe cancels the subscription and the deleted event moves the user to Free.
PRO_STATUSES = {"active", "trialing", "past_due"}
# Statuses that are over for good: nothing left to cancel.
ENDED_STATUSES = {"canceled", "incomplete_expired"}

HANDLED = {
    "checkout.session.completed",
    "customer.subscription.created",
    "customer.subscription.updated",
    "customer.subscription.deleted",
    "invoice.paid",
    "invoice.payment_failed",
}


class CheckoutIn(BaseModel):
    interval: Literal["month", "year"]


class RedirectOut(BaseModel):
    url: str


def billing_stripe() -> StripeApi:
    """Stripe, for the signed-in routes. 503 until the secret key is set."""
    if not get_settings().stripe_secret_key:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Payments aren't set up yet")
    return get_stripe()


Stripe = Annotated[StripeApi, Depends(billing_stripe)]


def usable_customer(api: StripeApi, db: Session, user: User) -> str | None:
    """The user's Stripe customer, or None. A stored customer can stop existing (a sandbox one
    after switching to live keys, or a deleted test customer): then the stale ids are cleared
    and the user is treated as new, instead of failing."""
    if not user.stripe_customer_id:
        return None
    if api.customer_exists(user.stripe_customer_id):
        return user.stripe_customer_id
    log.warning("clearing stale Stripe customer for user %s", user.id)
    user.stripe_customer_id = None
    user.stripe_subscription_id = None
    db.commit()
    return None


@router.post("/checkout")
def checkout(body: CheckoutIn, user: CurrentUser, db: DB, api: Stripe) -> RedirectOut:
    """A Stripe Checkout page for Pro. The app sends the browser there; Stripe sends it back to
    Settings afterwards."""
    settings = get_settings()
    if not settings.billing_enabled(user.email):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Pro isn't available yet")
    if user.plan == "pro":
        raise HTTPException(status.HTTP_409_CONFLICT, "You're already on Pro")
    price = api.price_id(PRICE_LOOKUP_KEYS[body.interval])
    if price is None:
        log.error("no active Stripe price with lookup key %s", PRICE_LOOKUP_KEYS[body.interval])
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Payments aren't set up yet")
    customer = usable_customer(api, db, user)
    app_url = settings.app_url.rstrip("/")
    url = api.checkout_url(
        {
            "mode": "subscription",
            "line_items": [{"price": price, "quantity": 1}],
            # Lets the webhook match the payment to this user.
            "client_reference_id": str(user.id),
            # Reuse their Stripe customer if they've paid before; otherwise prefill the email.
            **({"customer": customer} if customer else {"customer_email": user.email}),
            "subscription_data": {"metadata": {"app_user_id": str(user.id)}},
            "metadata": {"app_user_id": str(user.id)},
            "allow_promotion_codes": True,
            "success_url": f"{app_url}/settings?checkout=success",
            "cancel_url": f"{app_url}/settings?checkout=cancel",
        }
    )
    log.info("checkout session for user %s (%s)", user.id, body.interval)
    return RedirectOut(url=url)


@router.post("/portal")
def portal(user: CurrentUser, db: DB, api: Stripe) -> RedirectOut:
    """Stripe's billing portal: change plan, update the card, cancel, see invoices."""
    customer = usable_customer(api, db, user)
    if customer is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No subscription to manage yet")
    return_url = get_settings().app_url.rstrip("/") + "/settings"
    return RedirectOut(url=api.portal_url(customer, return_url))


def subscription_id_from(event: dict) -> str | None:
    obj = event["data"]["object"]
    kind = event["type"]
    if kind.startswith("customer.subscription."):
        return obj.get("id")
    if kind == "checkout.session.completed":
        return obj.get("subscription")
    if kind.startswith("invoice."):
        # Older API versions put it at invoice.subscription, newer ones under parent.
        details = (obj.get("parent") or {}).get("subscription_details") or {}
        return obj.get("subscription") or details.get("subscription")
    return None


def _first_item(sub: dict) -> dict:
    items = (sub.get("items") or {}).get("data") or []
    return items[0] if items else {}


def _stamp(seconds: int | None) -> datetime | None:
    return datetime.fromtimestamp(seconds, UTC) if seconds else None


def customer_id_from(obj: dict) -> str | None:
    """The customer on an event's object or a subscription: an id, or the whole customer."""
    customer = obj.get("customer")
    return customer.get("id") if isinstance(customer, dict) else customer


def lock_user(db: Session, customer: str | None, user_id: str | None) -> User | None:
    """The user with this Stripe customer, else with this id (put on the checkout), locked until
    the transaction ends. The lock (NO KEY UPDATE) doesn't stop them logging sets meanwhile."""
    matches = []
    if customer:
        matches.append(User.stripe_customer_id == customer)
    if user_id and str(user_id).isdigit():
        matches.append(User.id == int(user_id))
    for match in matches:
        user = db.scalar(
            select(User)
            .where(match)
            .with_for_update(key_share=True)
            .execution_options(populate_existing=True)
        )
        if user is not None:
            return user
    return None


def sync_subscription(
    api: StripeApi, db: Session, subscription_id: str, customer: str | None, hint: str | None
) -> tuple[User, dict] | None:
    """Brings the user's plan in step with the subscription. Returns the user and subscription
    when it changed them, None when it left everything alone."""
    # Locked before asking Stripe: with two events for one user at once, the second then reads the
    # subscription after the first is done, so an older answer can't be saved over a newer one.
    user = lock_user(db, customer, hint)
    sub = api.subscription(subscription_id)
    customer = customer_id_from(sub)
    if user is None:
        user_id = hint or (sub.get("metadata") or {}).get("app_user_id")
        user = lock_user(db, customer, user_id)
        if user is None:
            if user_id and customer and sub["status"] not in ENDED_STATUSES:
                # Bought by an account deleted before this event came. Same as deleting an account
                # that has a customer (account.py). An error: they may be owed a refund.
                api.delete_customer(customer)
                log.error("cancelled subscription %s: its account is deleted", sub["id"])
            else:
                log.warning("no user for subscription %s (customer %s)", sub["id"], customer)
            return
        sub = api.subscription(subscription_id)  # again, now that they're locked

    if user.plan_source == "comp":
        log.info("ignoring subscription %s for comped user %s", sub["id"], user.id)
        return

    # An old, finished subscription mustn't overwrite a newer one.
    is_pro = sub["status"] in PRO_STATUSES
    if user.stripe_subscription_id and user.stripe_subscription_id != sub["id"] and not is_pro:
        log.info("ignoring old subscription %s for user %s", sub["id"], user.id)
        return

    item = _first_item(sub)
    # current_period_end moved from the subscription to its items in newer API versions.
    period_end = sub.get("current_period_end") or item.get("current_period_end")
    user.plan = "pro" if is_pro else "free"
    user.plan_source = "stripe"
    user.plan_status = sub["status"]
    user.plan_interval = ((item.get("price") or {}).get("recurring") or {}).get("interval")
    user.plan_renews_at = _stamp(period_end)
    user.plan_cancel_at_period_end = bool(sub.get("cancel_at_period_end") or sub.get("cancel_at"))
    user.plan_updated_at = func.now()
    user.stripe_customer_id = customer
    user.stripe_subscription_id = sub["id"]
    log.info("user %s -> %s (%s)", user.id, user.plan, sub["status"])
    return user, sub


def welcome_details(user: User, sub: dict, event_id: str) -> dict:
    """What the Pro welcome email needs, read before the session closes."""
    price = _first_item(sub).get("price") or {}
    return {
        "email": user.email,
        "interval": user.plan_interval,
        "cents": price.get("unit_amount"),
        "currency": price.get("currency"),
        "renews_at": user.plan_renews_at.timestamp() if user.plan_renews_at else None,
        "key": f"pro-welcome-{event_id}",
    }


@jobs.handler("pro_welcome")
def pro_welcome_job(db: Session, data: dict) -> None:
    send_pro_welcome(
        data["email"],
        data["interval"],
        data["cents"],
        data["currency"],
        _stamp(data["renews_at"]),
        key=data["key"],
    )


@router.post("/webhook", include_in_schema=False)
async def webhook(request: Request, db: DB) -> dict:
    """Called by Stripe, not the app. Async only to read the raw body (the signature covers
    the exact bytes); the rest runs in the thread pool like the other routes."""
    settings = get_settings()
    if not settings.stripe_secret_key or not settings.stripe_webhook_secret:
        log.error("Stripe keys are not set")
        raise HTTPException(status.HTTP_500_INTERNAL_SERVER_ERROR, "Not configured")
    payload = await request.body()
    try:
        stripe.WebhookSignature.verify_header(
            payload,
            request.headers.get("stripe-signature"),
            settings.stripe_webhook_secret,
            stripe.Webhook.DEFAULT_TOLERANCE,
        )
        event = json.loads(payload)
    except (stripe.SignatureVerificationError, ValueError) as err:
        log.warning("rejected webhook: %s", err)
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Bad signature") from None

    if event["type"] not in HANDLED:
        return {"ignored": event["type"]}
    return await run_in_threadpool(accept_event, event, db)


def accept_event(event: dict, db: Session) -> dict:
    """Queues a verified event, or applies it now if it can't be queued."""
    completed = event["type"] == "checkout.session.completed"
    # Only what's needed goes on the queue, not Stripe's copy of the customer's details.
    data = {
        "id": event["id"],
        "type": event["type"],
        "subscription": subscription_id_from(event),
        "customer": customer_id_from(event["data"]["object"]),
        "hint": event["data"]["object"].get("client_reference_id") if completed else None,
    }
    if jobs.enqueue("stripe_event", data):
        return {"queued": event["id"]}
    try:
        first = apply_event(db, data)
    except Exception:
        db.rollback()
        log.exception("webhook failed, Stripe will retry: %s %s", event["type"], event["id"])
        raise HTTPException(status.HTTP_500_INTERNAL_SERVER_ERROR, "Processing failed") from None
    return {"received": True} if first else {"duplicate": event["id"]}


@jobs.handler("stripe_event")
def apply_event(db: Session, data: dict) -> bool:
    """Applies one event. False if it already was. Raises, with nothing saved, to be retried."""
    first = db.execute(
        insert(StripeEvent)
        .values(event_id=data["id"], event_type=data["type"])
        .on_conflict_do_nothing()
        .returning(StripeEvent.event_id)
    ).one_or_none()
    if first is None:
        db.rollback()
        return False
    welcome = None
    if data["subscription"]:
        # .get: jobs queued before 2026-12-25 have no customer.
        synced = sync_subscription(
            get_stripe(), db, data["subscription"], data.get("customer"), data["hint"]
        )
        # A new subscriber gets the acknowledgment with the renewal terms and how to cancel,
        # once: only for the completed checkout, and a repeat is a duplicate.
        if data["type"] == "checkout.session.completed" and synced and synced[0].plan == "pro":
            welcome = welcome_details(*synced, data["id"])
    # Queued before the commit: if the commit then fails, the retry queues it again and Resend
    # drops the second. After it, a crash in between would lose the email for good.
    queued = welcome is not None and jobs.enqueue("pro_welcome", welcome)
    db.commit()
    log.info("handled %s %s", data["type"], data["id"])
    if welcome and not queued:
        try:
            pro_welcome_job(db, welcome)
        except EmailInProgress:
            pass  # it was queued after all, and is being sent
        except Exception:
            # Not raised: the plan change is saved, and a retry would be a duplicate.
            log.exception("couldn't send the Pro welcome email")
    return True
