"""app.stripe_api.StripeApi itself: the real Stripe library, with its HTTP requests answered here.

The billing and account tests swap in a `FakeStripe`, so these check what that hides: the requests
we send, how Stripe's answers and errors are read, and that both fakes still match the real class.
No key or network is needed.
"""

import inspect
import json
from urllib.parse import parse_qsl, urlsplit

import pytest
import requests
import stripe
from stripe.params import PriceListParams, checkout
from stripe.params.billing_portal import SessionCreateParams as PortalParams
from test_account import FakeStripe as AccountFake
from test_billing import RENEWS, WEBHOOK_SECRET, checkout_completed, send, user_row
from test_billing import FakeStripe as BillingFake

from app.config import get_settings
from app.stripe_api import RETRIES, TIMEOUT, StripeApi


class FakeHttp(stripe.HTTPClient):
    """Answers requests from `answers` ("GET /v1/prices" -> status, body) and keeps them."""

    name = "fake"

    def __init__(self):
        super().__init__()
        self.answers: dict[str, tuple[int, dict]] = {}
        self.sent: list[tuple[str, dict]] = []

    def _sleep_time_seconds(self, num_retries, response=None):
        return 0  # the library retries a 500 twice; don't wait in tests

    def request(self, method, url, headers, post_data=None):
        parts = urlsplit(url)
        assert parts.netloc == "api.stripe.com"
        assert headers["Authorization"] == "Bearer sk_test_fake"
        call = f"{method.upper()} {parts.path}"
        self.sent.append((call, dict(parse_qsl(parts.query or post_data or ""))))
        code, body = self.answers[call]
        return json.dumps(body), code, {}

    def close(self):
        pass


@pytest.fixture
def http():
    return FakeHttp()


@pytest.fixture
def api(http):
    return StripeApi("sk_test_fake", http_client=http)


def error(kind="invalid_request_error", code=None, message="No such customer: 'cus_1'"):
    return {"error": {"type": kind, "code": code, "message": message}}


GONE = (404, error(code="resource_missing"))
# Errors that must not be taken for "already gone": the callers stop and say so.
REAL_FAILURES = [
    pytest.param(400, error(code="parameter_invalid_empty"), stripe.InvalidRequestError, id="400"),
    pytest.param(401, error(message="Invalid API Key"), stripe.AuthenticationError, id="bad key"),
    pytest.param(403, error(message="Not allowed"), stripe.PermissionError, id="restricted key"),
    pytest.param(429, error(code="rate_limit"), stripe.RateLimitError, id="rate limited"),
    pytest.param(500, error("api_error"), stripe.APIError, id="Stripe is down"),
]


def test_a_call_gives_up_before_the_function_does(monkeypatch):
    asked = []

    class Session:
        def request(self, *args, timeout, **kw):
            asked.append(timeout)
            raise requests.exceptions.ReadTimeout("slow")

    monkeypatch.setattr(requests, "Session", Session)
    monkeypatch.setattr("time.sleep", lambda s: None)
    with pytest.raises(stripe.APIConnectionError):
        StripeApi("sk_test_fake").price_id("pro_monthly")
    assert asked == [TIMEOUT] * (1 + RETRIES)
    # The waits between tries are at most a second; the function stops at 15.
    assert len(asked) * sum(TIMEOUT) + RETRIES < 15


# ---- Prices ----


def test_price_found_by_lookup_key(api, http):
    price = {"id": "price_1", "object": "price", "lookup_key": "pro_monthly"}
    http.answers["GET /v1/prices"] = (200, {"object": "list", "data": [price], "has_more": False})
    assert api.price_id("pro_monthly") == "price_1"
    sent = {"lookup_keys[0]": "pro_monthly", "active": "true", "limit": "1"}
    assert http.sent == [("GET /v1/prices", sent)]
    assert {k.split("[")[0] for k in sent} <= set(PriceListParams.__annotations__)


def test_no_price_with_that_lookup_key(api, http):
    http.answers["GET /v1/prices"] = (200, {"object": "list", "data": [], "has_more": False})
    assert api.price_id("pro_monthly") is None


# ---- Customers ----


def test_customer_exists(api, http):
    http.answers["GET /v1/customers/cus_1"] = (200, {"id": "cus_1", "object": "customer"})
    assert api.customer_exists("cus_1") is True


def test_a_deleted_customer_does_not_exist(api, http):
    # Stripe still answers 200 for one, with little more than this.
    gone = {"id": "cus_1", "object": "customer", "deleted": True}
    http.answers["GET /v1/customers/cus_1"] = (200, gone)
    assert api.customer_exists("cus_1") is False


def test_a_customer_from_another_stripe_account_does_not_exist(api, http):
    http.answers["GET /v1/customers/cus_1"] = GONE
    assert api.customer_exists("cus_1") is False


def test_delete_customer(api, http):
    gone = {"id": "cus_1", "object": "customer", "deleted": True}
    http.answers["DELETE /v1/customers/cus_1"] = (200, gone)
    api.delete_customer("cus_1")
    assert http.sent == [("DELETE /v1/customers/cus_1", {})]


def test_deleting_a_customer_already_gone_is_fine(api, http):
    http.answers["DELETE /v1/customers/cus_1"] = GONE
    api.delete_customer("cus_1")


# ---- Checkout and the portal ----


def test_portal_url(api, http):
    url = "https://billing.stripe.com/p/session/x"
    session = {"id": "bps_1", "object": "billing_portal.session", "url": url}
    http.answers["POST /v1/billing_portal/sessions"] = (200, session)
    assert api.portal_url("cus_1", "https://pumpmap.app/settings") == url
    sent = {"customer": "cus_1", "return_url": "https://pumpmap.app/settings"}
    assert http.sent == [("POST /v1/billing_portal/sessions", sent)]
    assert set(sent) <= set(PortalParams.__annotations__)


# ---- Subscriptions ----


def subscription(**over) -> dict:
    """The parts of Stripe's answer that matter, in the shape the pinned API version sends."""
    return {
        "id": "sub_1",
        "object": "subscription",
        "customer": "cus_1",
        "status": "active",
        "cancel_at_period_end": False,
        "cancel_at": None,
        "metadata": {},
        "items": {
            "object": "list",
            "has_more": False,
            "data": [
                {
                    "id": "si_1",
                    "object": "subscription_item",
                    "current_period_end": RENEWS,
                    "quantity": 1,
                    "price": {
                        "id": "price_1",
                        "object": "price",
                        "lookup_key": "pro_yearly",
                        "recurring": {"interval": "year", "interval_count": 1},
                        "unit_amount": 2400,
                        "currency": "usd",
                    },
                }
            ],
        },
        **over,
    }


def test_subscription_comes_back_as_plain_dicts(api, http):
    http.answers["GET /v1/subscriptions/sub_1"] = (200, subscription())
    sub = api.subscription("sub_1")
    assert sub == subscription()

    def plain(value):
        # The webhook uses .get(), which Stripe's own objects don't all have.
        assert type(value) in (dict, list, str, int, bool, type(None)), type(value)
        for v in (
            value.values() if isinstance(value, dict) else value if type(value) is list else ()
        ):
            plain(v)

    plain(sub)


def test_a_missing_subscription_is_an_error(api, http):
    # The webhook answers 500 and Stripe tries again.
    http.answers["GET /v1/subscriptions/sub_1"] = GONE
    with pytest.raises(stripe.InvalidRequestError):
        api.subscription("sub_1")


# ---- Errors that every call passes on ----

CALLS = {
    "GET /v1/prices": lambda api: api.price_id("pro_monthly"),
    "GET /v1/customers/cus_1": lambda api: api.customer_exists("cus_1"),
    "DELETE /v1/customers/cus_1": lambda api: api.delete_customer("cus_1"),
    "POST /v1/checkout/sessions": lambda api: api.checkout_url({"mode": "subscription"}),
    "POST /v1/billing_portal/sessions": lambda api: api.portal_url("cus_1", "https://x.test"),
    "GET /v1/subscriptions/sub_1": lambda api: api.subscription("sub_1"),
}


@pytest.mark.parametrize("call", CALLS)
@pytest.mark.parametrize("code, body, raised", REAL_FAILURES)
def test_other_errors_are_raised(api, http, call, code, body, raised):
    http.answers[call] = (code, body)
    with pytest.raises(raised):
        CALLS[call](api)


# ---- The fakes match the real class ----


def signature(method) -> list[str]:
    return [p for p in inspect.signature(method).parameters if p != "self"]


@pytest.mark.parametrize("fake", [BillingFake, AccountFake])
def test_fakes_take_the_same_arguments(fake):
    real = {n for n, _ in inspect.getmembers(StripeApi, inspect.isfunction) if n[0] != "_"}
    shared = real & set(dir(fake))
    assert shared
    for name in shared:
        assert signature(getattr(fake, name)) == signature(getattr(StripeApi, name)), name


def test_between_them_the_fakes_cover_every_call():
    real = {n for n, _ in inspect.getmembers(StripeApi, inspect.isfunction) if n[0] != "_"}
    assert real <= set(dir(BillingFake)) | set(dir(AccountFake))


def test_the_fake_subscription_is_shaped_like_the_real_one(api, http):
    http.answers["GET /v1/subscriptions/sub_1"] = (200, subscription())
    fake = BillingFake()
    fake.add_subscription(interval="year")

    def same(fake, real, where="subscription"):
        assert type(fake) is type(real), where
        if isinstance(fake, dict):
            for key, value in fake.items():
                assert key in real, f"{where}.{key} isn't in Stripe's"
                same(value, real[key], f"{where}.{key}")
        elif isinstance(fake, list):
            for a, b in zip(fake, real, strict=True):
                same(a, b, f"{where}[]")

    same(fake.subscription("sub_1"), api.subscription("sub_1"))


# ---- The routes on the real class ----


@pytest.fixture
def live(monkeypatch, api):
    """Billing switched on, with the real StripeApi behind the routes."""
    settings = get_settings()
    monkeypatch.setattr(settings, "stripe_secret_key", "sk_test_fake")
    monkeypatch.setattr(settings, "stripe_webhook_secret", WEBHOOK_SECRET)
    monkeypatch.setattr(settings, "billing_enabled_for", "all")
    monkeypatch.setattr(settings, "app_url", "https://pumpmap.test/")
    monkeypatch.setattr("app.routers.billing.get_stripe", lambda: api)
    monkeypatch.setattr("app.routers.billing.send_pro_welcome", lambda *details: None)


def test_checkout_sends_only_parameters_stripe_accepts(client, signed_in, live, http):
    headers = signed_in()
    price = {"id": "price_1", "object": "price"}
    http.answers["GET /v1/prices"] = (200, {"object": "list", "data": [price], "has_more": False})
    url = "https://checkout.stripe.com/c/pay/x"
    session = {"id": "cs_1", "object": "checkout.session", "url": url}
    http.answers["POST /v1/checkout/sessions"] = (200, session)

    res = client.post("/api/billing/checkout", json={"interval": "year"}, headers=headers)
    assert res.json() == {"url": url}
    assert http.sent[0][1]["lookup_keys[0]"] == "pro_yearly"
    user = str(user_row().id)
    sent = http.sent[1][1]
    assert sent == {
        "mode": "subscription",
        "line_items[0][price]": "price_1",
        "line_items[0][quantity]": "1",
        "client_reference_id": user,
        "customer_email": "lifter@example.com",
        "subscription_data[metadata][app_user_id]": user,
        "metadata[app_user_id]": user,
        "allow_promotion_codes": "true",
        "success_url": "https://pumpmap.test/settings?checkout=success",
        "cancel_url": "https://pumpmap.test/settings?checkout=cancel",
    }
    # Stripe refuses a parameter it doesn't know, so check the names against the library's list.
    keys = {k.split("[")[0] for k in sent}
    assert keys <= set(checkout.SessionCreateParams.__annotations__)
    assert {"price", "quantity"} <= set(checkout.SessionCreateParamsLineItem.__annotations__)
    assert "metadata" in checkout.SessionCreateParamsSubscriptionData.__annotations__


def test_webhook_turns_pro_on_from_stripes_own_answer(client, signed_in, live, http):
    signed_in()
    http.answers["GET /v1/subscriptions/sub_1"] = (200, subscription())
    assert send(client, checkout_completed(user_row().id)).status_code == 200
    user = user_row()
    assert (user.plan, user.plan_status, user.plan_interval) == ("pro", "active", "year")
    assert int(user.plan_renews_at.timestamp()) == RENEWS
    assert (user.stripe_customer_id, user.stripe_subscription_id) == ("cus_1", "sub_1")
