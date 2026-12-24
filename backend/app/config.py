"""Settings, read from the environment or backend/.env."""

from functools import lru_cache
from pathlib import Path
from urllib.parse import urlsplit

from pydantic_settings import BaseSettings, SettingsConfigDict

# backend/.env, wherever the server is started from.
ENV_FILE = Path(__file__).resolve().parent.parent / ".env"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=ENV_FILE, extra="ignore")

    # "dev" prints sign-in codes to the console when RESEND_API_KEY isn't set.
    env: str = "dev"
    # Neon gives a postgresql:// URL; it's converted to the psycopg driver below.
    database_url: str = "postgresql://localhost/pumpmap"
    jwt_secret: str = "dev-only-change-me"
    token_days: int = 30
    resend_api_key: str | None = None
    signin_email_from: str = "PumpMap <signin@example.com>"
    # Subscription emails (the Pro welcome). Same verified sending domain as sign-in.
    billing_email_from: str = "PumpMap <billing@example.com>"
    # Replies to sign-in emails go here (Cloudflare Email Routing forwards it to Grant).
    support_email: str = "support@pumpmap.app"
    # Comma-separated. The Vite dev server proxies /api, so this only matters once the
    # frontend is hosted on another origin.
    cors_origins: str = ""
    # Behind Cloudflare the TCP peer isn't the user, so the per-IP sign-in rate limit reads the
    # client address from this header (Cloudflare sets cf-connecting-ip itself). Falls back to
    # the connection's address when unset or missing.
    client_ip_header: str | None = None
    # When set, every request except /api/health must carry this value in the X-Origin-Verify
    # header. Cloudflare adds it, so calling the Lambda Function URL directly gets a 403 and the
    # client IP header above can't be forged by skipping Cloudflare.
    origin_secret: str | None = None
    # Dev only (ignored unless ENV=dev): also write each sign-in code to <dir>/<email>.txt, so the
    # Playwright tests can sign in. Production never prints or stores a code.
    dev_code_dir: str | None = None
    # Stripe (sandbox keys until launch). Without the secret key, billing is off: checkout and
    # the portal answer 503 and the webhook 500s (Stripe retries it for 3 days).
    stripe_secret_key: str | None = None
    stripe_webhook_secret: str | None = None
    # Rollout switch: who sees Go Pro. "all", or a comma-separated list of email addresses.
    # Empty means nobody, so billing ships dark. Comped accounts are Pro either way.
    billing_enabled_for: str = ""
    # Where Stripe's Checkout and billing portal send people back to.
    app_url: str = "https://pumpmap.app"
    # Passkeys are bound to a domain (the RP ID) and only accepted from these origins. Both
    # default to APP_URL's; in dev, to localhost and the Vite ports (5180, and 5190 for e2e).
    passkey_rp_id: str | None = None
    passkey_origins: str = ""

    # Rest alerts on a locked phone (app/push.py). The VAPID private key (base64url, made by
    # scripts/new_vapid_key.py) identifies us to the browsers' push services; without it the
    # alerts are off and the app hides them. The SQS queue does the waiting; dev and tests do
    # without one.
    vapid_private_key: str | None = None
    rest_queue_url: str | None = None

    # Emails and webhook events wait on this SQS queue (app/jobs.py). Without it they're handled
    # inside the request, which is what dev and tests do.
    job_queue_url: str | None = None

    @property
    def passkey_rp(self) -> str:
        if self.passkey_rp_id:
            return self.passkey_rp_id
        if self.env in ("dev", "test"):
            return "localhost"
        return urlsplit(self.app_url).hostname or "pumpmap.app"

    @property
    def passkey_origin_list(self) -> list[str]:
        given = [o.strip().rstrip("/") for o in self.passkey_origins.split(",") if o.strip()]
        if given:
            return given
        if self.env in ("dev", "test"):
            return ["http://localhost:5180", "http://localhost:5190"]
        return [self.app_url.rstrip("/")]

    @property
    def sqlalchemy_url(self) -> str:
        url = self.database_url
        for prefix in ("postgresql://", "postgres://"):
            if url.startswith(prefix):
                return "postgresql+psycopg://" + url[len(prefix) :]
        return url

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    def billing_enabled(self, email: str) -> bool:
        """Can this account buy Pro yet? Needs the Stripe key and the rollout switch."""
        if not self.stripe_secret_key:
            return False
        value = self.billing_enabled_for.strip().lower()
        return value == "all" or email.lower() in {e.strip() for e in value.split(",")}


@lru_cache
def get_settings() -> Settings:
    return Settings()
