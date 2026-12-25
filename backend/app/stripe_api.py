"""The few Stripe calls PumpMap makes, behind one small class.

Everything else (the routes, the webhook's plan logic) only talks to `StripeApi`, so their tests
swap in a fake and never reach Stripe; tests/test_stripe_api.py tests the class itself, and that
the fakes match it. Results come back as plain dicts and strings.
"""

from functools import lru_cache

import stripe

from app.config import get_settings

# Seconds to connect and to wait for an answer. With one retry, a call that never gets an answer
# ends in 13 s at most: inside the function's 15 s, so the caller can still report it, or the job
# queue try again later. The library's own default is 80 s.
TIMEOUT = (2, 4)
RETRIES = 1


class StripeApi:
    def __init__(self, secret_key: str, http_client: stripe.HTTPClient | None = None):
        # http_client is for tests, which answer Stripe's requests themselves.
        self.client = stripe.StripeClient(
            secret_key,
            http_client=http_client or stripe.RequestsClient(timeout=TIMEOUT),
            max_network_retries=RETRIES,
        )

    def price_id(self, lookup_key: str) -> str | None:
        """The active price with this lookup key (pro_monthly, pro_yearly)."""
        prices = self.client.v1.prices.list(
            {"lookup_keys": [lookup_key], "active": True, "limit": 1}
        )
        return prices.data[0].id if prices.data else None

    def customer_exists(self, customer_id: str) -> bool:
        """False for a deleted customer, or one that isn't in this Stripe account (a sandbox
        customer after switching to live keys)."""
        try:
            customer = self.client.v1.customers.retrieve(customer_id)
        except stripe.InvalidRequestError as err:
            if err.code == "resource_missing":
                return False
            raise
        return not getattr(customer, "deleted", False)

    def delete_customer(self, customer_id: str) -> None:
        """Deletes the customer, which cancels their subscriptions immediately. Stripe keeps
        their invoices and payments. Already gone counts as done."""
        try:
            self.client.v1.customers.delete(customer_id)
        except stripe.InvalidRequestError as err:
            if err.code != "resource_missing":
                raise

    def checkout_url(self, params: dict) -> str:
        return self.client.v1.checkout.sessions.create(params).url

    def portal_url(self, customer_id: str, return_url: str) -> str:
        session = self.client.v1.billing_portal.sessions.create(
            {"customer": customer_id, "return_url": return_url}
        )
        return session.url

    def subscription(self, subscription_id: str) -> dict:
        return self.client.v1.subscriptions.retrieve(subscription_id).to_dict()


@lru_cache
def _api(secret_key: str) -> StripeApi:
    return StripeApi(secret_key)


def get_stripe() -> StripeApi:
    """FastAPI dependency. Only called once the secret key is known to be set."""
    return _api(get_settings().stripe_secret_key or "")
