"""Billing API: Checkout, the billing portal and the Stripe webhook.

Stripe is never called: `FakeStripe` stands in for app.stripe_api.StripeApi, and webhook events
are signed with the test secret exactly the way Stripe signs them.
"""

import hashlib
import hmac
import json
import time

import pytest
from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.config import get_settings
from app.db import get_engine
from app.models import StripeEvent, User

WEBHOOK_SECRET = "whsec_test_secret"
RENEWS = 1_900_000_000  # 2030-03-17


class FakeStripe:
    def __init__(self):
        self.prices = {"pro_monthly": "price_month", "pro_yearly": "price_year"}
        self.customers = {"cus_old"}
        self.checkouts: list[dict] = []
        self.portals: list[tuple[str, str]] = []
        self.subscriptions: dict[str, dict] = {}
        self.fail = False
        self.deleted: list[str] = []
        # Pro welcome emails sent (filled by the fixture).
        self.welcomes: list[tuple] = []

    def price_id(self, lookup_key):
        return self.prices.get(lookup_key)

    def customer_exists(self, customer_id):
        return customer_id in self.customers

    def checkout_url(self, params):
        self.checkouts.append(params)
        return "https://checkout.stripe.com/c/pay/test"

    def portal_url(self, customer_id, return_url):
        self.portals.append((customer_id, return_url))
        return "https://billing.stripe.com/p/session/test"

    def subscription(self, subscription_id):
        if self.fail:
            raise RuntimeError("Stripe is down")
        return self.subscriptions[subscription_id]

    def delete_customer(self, customer_id):
        self.deleted.append(customer_id)

    def add_subscription(
        self, sub_id="sub_1", customer="cus_1", status="active", interval="month", **extra
    ):
        """A subscription as the 2026 API returns it (period end on the item)."""
        self.subscriptions[sub_id] = {
            "id": sub_id,
            "customer": customer,
            "status": status,
            "cancel_at_period_end": False,
            "cancel_at": None,
            "metadata": {},
            "items": {
                "data": [
                    {
                        "current_period_end": RENEWS,
                        "price": {
                            "id": "price_x",
                            "recurring": {"interval": interval},
                            "unit_amount": 2400 if interval == "year" else 299,
                            "currency": "usd",
                        },
                    }
                ]
            },
            **extra,
        }


@pytest.fixture
def fake(monkeypatch):
    settings = get_settings()
    monkeypatch.setattr(settings, "stripe_secret_key", "sk_test_fake")
    monkeypatch.setattr(settings, "stripe_webhook_secret", WEBHOOK_SECRET)
    monkeypatch.setattr(settings, "billing_enabled_for", "all")
    monkeypatch.setattr(settings, "app_url", "https://pumpmap.test/")
    api = FakeStripe()
    monkeypatch.setattr("app.routers.billing.get_stripe", lambda: api)
    monkeypatch.setattr(
        "app.routers.billing.send_pro_welcome",
        lambda *details, key: api.welcomes.append(details),
    )
    return api


def user_row(email="lifter@example.com") -> User:
    with Session(get_engine()) as db:
        return db.scalar(select(User).where(User.email == email))


def set_user(email="lifter@example.com", **values):
    sets = ", ".join(f"{k} = :{k}" for k in values)
    with get_engine().begin() as conn:
        conn.execute(
            text(f"UPDATE app_user SET {sets} WHERE email = :email"), {**values, "email": email}
        )


def signed(event: dict, secret=WEBHOOK_SECRET, at=None) -> tuple[bytes, dict]:
    body = json.dumps(event).encode()
    stamp = int(at or time.time())
    sig = hmac.new(secret.encode(), f"{stamp}.".encode() + body, hashlib.sha256).hexdigest()
    return body, {"Stripe-Signature": f"t={stamp},v1={sig}", "Content-Type": "application/json"}


def send(client, event, **kw):
    body, headers = signed(event, **kw)
    return client.post("/api/billing/webhook", content=body, headers=headers)


def event(kind, obj, event_id="evt_1"):
    return {"id": event_id, "type": kind, "data": {"object": obj}}


# Checkout


def test_checkout_starts_a_subscription_for_a_new_customer(client, signed_in, fake):
    headers = signed_in()
    res = client.post("/api/billing/checkout", json={"interval": "year"}, headers=headers)
    assert res.status_code == 200, res.text
    assert res.json() == {"url": "https://checkout.stripe.com/c/pay/test"}
    (params,) = fake.checkouts
    user = user_row()
    assert params["mode"] == "subscription"
    assert params["line_items"] == [{"price": "price_year", "quantity": 1}]
    assert params["client_reference_id"] == str(user.id)
    assert params["customer_email"] == "lifter@example.com"
    assert "customer" not in params
    assert params["subscription_data"] == {"metadata": {"app_user_id": str(user.id)}}
    assert params["success_url"] == "https://pumpmap.test/settings?checkout=success"
    assert params["cancel_url"] == "https://pumpmap.test/settings?checkout=cancel"


def test_checkout_reuses_an_existing_customer(client, signed_in, fake):
    headers = signed_in()
    set_user(stripe_customer_id="cus_old")
    client.post("/api/billing/checkout", json={"interval": "month"}, headers=headers)
    (params,) = fake.checkouts
    assert params["customer"] == "cus_old"
    assert params["line_items"][0]["price"] == "price_month"
    assert "customer_email" not in params


def test_checkout_forgets_a_customer_stripe_no_longer_has(client, signed_in, fake):
    headers = signed_in()
    set_user(stripe_customer_id="cus_gone", stripe_subscription_id="sub_gone")
    res = client.post("/api/billing/checkout", json={"interval": "month"}, headers=headers)
    assert res.status_code == 200
    assert fake.checkouts[0]["customer_email"] == "lifter@example.com"
    user = user_row()
    assert user.stripe_customer_id is None and user.stripe_subscription_id is None


def test_checkout_refuses_pro_accounts_including_comped(client, signed_in, fake):
    headers = signed_in()
    set_user(plan="pro", plan_source="comp", plan_status="active")
    res = client.post("/api/billing/checkout", json={"interval": "month"}, headers=headers)
    assert res.status_code == 409
    assert fake.checkouts == []


def test_checkout_needs_a_known_interval(client, signed_in, fake):
    res = client.post("/api/billing/checkout", json={"interval": "week"}, headers=signed_in())
    assert res.status_code == 422


def test_checkout_needs_sign_in(client, fake):
    assert client.post("/api/billing/checkout", json={"interval": "month"}).status_code == 401


def test_checkout_follows_the_rollout_switch(client, signed_in, fake, monkeypatch):
    headers = signed_in()
    settings = get_settings()
    monkeypatch.setattr(settings, "billing_enabled_for", "")
    res = client.post("/api/billing/checkout", json={"interval": "month"}, headers=headers)
    assert res.status_code == 403
    assert client.get("/api/me", headers=headers).json()["billing_enabled"] is False

    monkeypatch.setattr(settings, "billing_enabled_for", "someone@example.com, LIFTER@example.com")
    res = client.post("/api/billing/checkout", json={"interval": "month"}, headers=headers)
    assert res.status_code == 200
    assert client.get("/api/me", headers=headers).json()["billing_enabled"] is True


def test_checkout_without_stripe_keys_is_unavailable(client, signed_in, monkeypatch):
    headers = signed_in()
    monkeypatch.setattr(get_settings(), "stripe_secret_key", None)
    monkeypatch.setattr(get_settings(), "billing_enabled_for", "all")
    res = client.post("/api/billing/checkout", json={"interval": "month"}, headers=headers)
    assert res.status_code == 503
    assert client.get("/api/me", headers=headers).json()["billing_enabled"] is False


def test_checkout_with_a_missing_price_is_unavailable(client, signed_in, fake):
    fake.prices = {}
    res = client.post("/api/billing/checkout", json={"interval": "month"}, headers=signed_in())
    assert res.status_code == 503
    assert fake.checkouts == []


# Portal


def test_portal_opens_for_a_customer(client, signed_in, fake):
    headers = signed_in()
    set_user(stripe_customer_id="cus_old")
    res = client.post("/api/billing/portal", headers=headers)
    assert res.status_code == 200
    assert res.json() == {"url": "https://billing.stripe.com/p/session/test"}
    assert fake.portals == [("cus_old", "https://pumpmap.test/settings")]


def test_portal_needs_a_customer(client, signed_in, fake):
    headers = signed_in()
    assert client.post("/api/billing/portal", headers=headers).status_code == 404
    set_user(stripe_customer_id="cus_gone")
    assert client.post("/api/billing/portal", headers=headers).status_code == 404
    assert user_row().stripe_customer_id is None


# Webhook


def checkout_completed(user_id, sub_id="sub_1", event_id="evt_1"):
    return event(
        "checkout.session.completed",
        {"id": "cs_1", "client_reference_id": str(user_id), "subscription": sub_id},
        event_id,
    )


def test_completed_checkout_turns_pro_on(client, signed_in, fake):
    signed_in()
    user = user_row()
    fake.add_subscription(interval="year")
    res = send(client, checkout_completed(user.id))
    assert res.status_code == 200, res.text
    user = user_row()
    assert user.plan == "pro"
    assert user.plan_source == "stripe"
    assert user.plan_status == "active"
    assert user.plan_interval == "year"
    assert int(user.plan_renews_at.timestamp()) == RENEWS
    assert user.plan_cancel_at_period_end is False
    assert user.plan_updated_at is not None
    assert user.stripe_customer_id == "cus_1"
    assert user.stripe_subscription_id == "sub_1"


def test_me_shows_the_plan(client, signed_in, fake):
    headers = signed_in()
    fake.add_subscription()
    send(client, checkout_completed(user_row().id))
    me = client.get("/api/me", headers=headers).json()
    assert me["plan"] == "pro"
    assert me["plan_source"] == "stripe"
    assert me["plan_interval"] == "month"
    assert me["plan_renews_at"].startswith("2030-03-17")
    assert me["billing_enabled"] is True


def test_subscription_events_find_the_user_by_customer(client, signed_in, fake):
    signed_in()
    fake.add_subscription()
    send(client, checkout_completed(user_row().id))

    fake.add_subscription(cancel_at_period_end=True)
    res = send(client, event("customer.subscription.updated", {"id": "sub_1"}, "evt_2"))
    assert res.status_code == 200
    assert user_row().plan == "pro"
    assert user_row().plan_cancel_at_period_end is True

    fake.add_subscription(status="canceled")
    send(client, event("customer.subscription.deleted", {"id": "sub_1"}, "evt_3"))
    user = user_row()
    assert user.plan == "free"
    assert user.plan_status == "canceled"
    assert user.stripe_customer_id == "cus_1"  # kept, so a later checkout reuses it


def test_failed_payment_keeps_pro_while_stripe_retries(client, signed_in, fake):
    signed_in()
    fake.add_subscription()
    send(client, checkout_completed(user_row().id))
    fake.add_subscription(status="past_due")
    invoice = {"id": "in_1", "parent": {"subscription_details": {"subscription": "sub_1"}}}
    send(client, event("invoice.payment_failed", invoice, "evt_2"))
    assert (user_row().plan, user_row().plan_status) == ("pro", "past_due")

    fake.add_subscription(status="unpaid")
    send(client, event("invoice.payment_failed", {"id": "in_2", "subscription": "sub_1"}, "evt_3"))
    assert (user_row().plan, user_row().plan_status) == ("free", "unpaid")


def test_the_subscription_is_reread_so_order_does_not_matter(client, signed_in, fake):
    """A late 'active' event for a subscription that's since been canceled must not turn Pro
    back on: the webhook asks Stripe for the current state instead of using the event's copy."""
    signed_in()
    fake.add_subscription(status="canceled")
    stale = {"id": "sub_1", "status": "active", "metadata": {}}
    res = send(client, event("customer.subscription.created", stale))
    assert res.status_code == 200
    assert user_row().plan == "free"  # no customer match and no hint: nothing to change
    send(client, checkout_completed(user_row().id, event_id="evt_2"))
    assert user_row().plan == "free"


def test_metadata_finds_the_user_when_the_checkout_event_is_late(client, signed_in, fake):
    signed_in()
    user_id = user_row().id
    fake.add_subscription(metadata={"app_user_id": str(user_id)})
    send(client, event("customer.subscription.created", {"id": "sub_1"}))
    assert user_row().plan == "pro"


def test_comped_accounts_are_never_changed(client, signed_in, fake):
    signed_in()
    set_user(plan="pro", plan_source="comp", plan_status="active")
    fake.add_subscription(status="canceled")
    res = send(client, checkout_completed(user_row().id))
    assert res.status_code == 200
    user = user_row()
    assert (user.plan, user.plan_source, user.stripe_subscription_id) == ("pro", "comp", None)


def test_an_old_subscription_ending_does_not_cancel_the_new_one(client, signed_in, fake):
    signed_in()
    fake.add_subscription("sub_new")
    send(client, checkout_completed(user_row().id, "sub_new"))
    fake.add_subscription("sub_old", status="canceled")
    send(client, event("customer.subscription.deleted", {"id": "sub_old"}, "evt_2"))
    user = user_row()
    assert (user.plan, user.stripe_subscription_id) == ("pro", "sub_new")


def test_a_repeated_event_is_applied_once(client, signed_in, fake):
    signed_in()
    fake.add_subscription()
    assert send(client, checkout_completed(user_row().id)).json() == {"received": True}
    fake.add_subscription(status="canceled")
    assert send(client, checkout_completed(user_row().id)).json() == {"duplicate": "evt_1"}
    assert user_row().plan == "pro"


def test_a_failed_event_is_not_recorded_so_stripe_retries_it(client, signed_in, fake):
    signed_in()
    fake.add_subscription()
    fake.fail = True
    assert send(client, checkout_completed(user_row().id)).status_code == 500
    with Session(get_engine()) as db:
        assert db.scalar(select(StripeEvent)) is None
    fake.fail = False
    assert send(client, checkout_completed(user_row().id)).status_code == 200
    assert user_row().plan == "pro"


def test_bad_signatures_are_rejected(client, signed_in, fake):
    signed_in()
    fake.add_subscription()
    good = checkout_completed(user_row().id)
    assert send(client, good, secret="whsec_wrong").status_code == 400
    assert send(client, good, at=time.time() - 3600).status_code == 400  # replayed
    body, _ = signed(good)
    assert client.post("/api/billing/webhook", content=body).status_code == 400  # unsigned
    body, headers = signed(good)
    tampered = body.replace(b"cs_1", b"cs_2")
    res = client.post("/api/billing/webhook", content=tampered, headers=headers)
    assert res.status_code == 400
    assert user_row().plan == "free"


def test_other_event_types_are_acknowledged_and_ignored(client, fake):
    res = send(client, event("customer.created", {"id": "cus_9"}))
    assert res.status_code == 200
    assert res.json() == {"ignored": "customer.created"}
    with Session(get_engine()) as db:
        assert db.scalar(select(StripeEvent)) is None


def test_webhook_without_keys_fails_so_stripe_retries(client, monkeypatch):
    monkeypatch.setattr(get_settings(), "stripe_secret_key", None)
    assert send(client, event("invoice.paid", {"id": "in_1"})).status_code == 500


def test_webhook_needs_no_sign_in_but_still_the_origin_secret(client, fake, monkeypatch):
    """Stripe reaches it through Cloudflare like everything else under /api."""
    monkeypatch.setattr(get_settings(), "origin_secret", "edge-secret")
    body, headers = signed(event("customer.created", {"id": "cus_9"}))
    assert client.post("/api/billing/webhook", content=body, headers=headers).status_code == 403
    headers["X-Origin-Verify"] = "edge-secret"
    assert client.post("/api/billing/webhook", content=body, headers=headers).status_code == 200


# --- The Pro welcome (auto-renewal acknowledgment) -------------------------------------------


def test_a_completed_checkout_sends_the_welcome_once(client, signed_in, fake):
    signed_in()
    fake.add_subscription(interval="year")
    checkout = checkout_completed(user_row().id)
    assert send(client, checkout).status_code == 200
    assert send(client, checkout).json() == {"duplicate": "evt_1"}  # Stripe retrying

    [(email, interval, cents, currency, renews_at)] = fake.welcomes
    assert (email, interval, cents, currency) == ("lifter@example.com", "year", 2400, "usd")
    assert int(renews_at.timestamp()) == RENEWS


def test_other_subscription_events_send_no_welcome(client, signed_in, fake):
    signed_in()
    fake.add_subscription(customer="cus_1")
    set_user(stripe_customer_id="cus_1")
    sub = {"id": "sub_1", "customer": "cus_1"}
    send(client, event("customer.subscription.created", sub, "evt_a"))
    send(client, event("customer.subscription.updated", sub, "evt_b"))
    assert user_row().plan == "pro"
    assert fake.welcomes == []


def test_no_welcome_for_a_comped_account(client, signed_in, fake):
    signed_in()
    set_user(plan="pro", plan_source="comp", plan_status="active")
    fake.add_subscription()
    send(client, checkout_completed(user_row().id))
    assert fake.welcomes == []


def test_a_failed_welcome_still_turns_pro_on(client, signed_in, fake, monkeypatch):
    def broken(*details, key):
        raise RuntimeError("Resend is down")

    monkeypatch.setattr("app.routers.billing.send_pro_welcome", broken)
    signed_in()
    fake.add_subscription()
    res = send(client, checkout_completed(user_row().id))
    assert res.status_code == 200
    assert user_row().plan == "pro"


def test_the_welcome_states_the_renewal_terms_and_how_to_cancel(monkeypatch):
    from datetime import UTC, datetime

    from app.email import money, pro_welcome_email

    settings = get_settings()
    monkeypatch.setattr(settings, "app_url", "https://pumpmap.test/")
    monkeypatch.setattr(settings, "billing_email_from", "PumpMap <billing@send.pumpmap.test>")
    renews = datetime(2027, 12, 3, tzinfo=UTC)
    msg = pro_welcome_email("lifter@example.com", "year", 2400, "usd", renews)
    text = msg["text"]
    assert msg["from"] == "PumpMap <billing@send.pumpmap.test>"
    assert msg["to"] == ["lifter@example.com"] and "reply_to" not in msg
    assert "renews automatically every year at $24 until you cancel" in text
    assert "no minimum term" in text
    assert "next renewal is on December 3, 2027" in text
    assert "Settings > Manage subscription" in text
    assert "https://pumpmap.test/settings" in text
    assert "https://pumpmap.test/legal/refunds/" in text

    monthly = pro_welcome_email("lifter@example.com", "month", 299, "usd", None)["text"]
    assert "every month at $2.99 until you cancel" in monthly
    assert "next renewal" not in monthly

    assert (money(2400, "usd"), money(299, "usd"), money(2400, "cad")) == (
        "$24",
        "$2.99",
        "24.00 CAD",
    )


# Two things at once


def test_the_user_is_locked_before_stripe_is_asked(client, signed_in, fake, monkeypatch):
    """Else two events could read the subscription in one order and save it in the other."""
    signed_in()
    set_user(stripe_customer_id="cus_1")
    fake.add_subscription()
    locked = []
    real = fake.subscription

    def subscription(subscription_id):
        with get_engine().connect() as other:
            free = "SELECT id FROM app_user FOR NO KEY UPDATE SKIP LOCKED"
            locked.append(other.execute(text(free)).first() is None)
            # They can still log a set meanwhile (its foreign key takes this lock).
            assert other.execute(text("SELECT id FROM app_user FOR KEY SHARE SKIP LOCKED")).first()
        return real(subscription_id)

    monkeypatch.setattr(fake, "subscription", subscription)
    send(client, event("customer.subscription.updated", {"id": "sub_1", "customer": "cus_1"}))
    assert locked == [True]
    assert user_row().plan == "pro"

    # Found only by the metadata Stripe answers with: asked again once locked.
    locked.clear()
    set_user(stripe_customer_id=None, stripe_subscription_id=None, plan="free")
    fake.subscriptions["sub_1"]["metadata"] = {"app_user_id": str(user_row().id)}
    send(client, event("customer.subscription.updated", {"id": "sub_1"}, "evt_2"))
    assert locked == [False, True]
    assert user_row().plan == "pro"


@pytest.mark.parametrize("status, cancelled", [("active", ["cus_1"]), ("canceled", [])])
def test_a_subscription_of_a_deleted_account_is_cancelled(
    client, signed_in, fake, status, cancelled
):
    """Paid, then deleted the account before Stripe's first event arrived."""
    headers = signed_in()
    user_id = user_row().id
    fake.add_subscription(status=status, metadata={"app_user_id": str(user_id)})
    gone = client.request(
        "DELETE", "/api/me", json={"email": "lifter@example.com"}, headers=headers
    )
    assert gone.status_code == 204
    paid = {"subscription": "sub_1", "customer": "cus_1", "client_reference_id": str(user_id)}
    assert send(client, event("checkout.session.completed", paid)).json() == {"received": True}
    assert fake.deleted == cancelled
    assert fake.welcomes == []


def test_a_subscription_that_names_no_account_is_left_alone(client, fake):
    fake.add_subscription()
    send(client, event("customer.subscription.updated", {"id": "sub_1", "customer": "cus_1"}))
    assert fake.deleted == []
