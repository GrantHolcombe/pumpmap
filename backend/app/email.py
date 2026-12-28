"""Emails through Resend: sign-in codes, the Pro welcome, and a note to ourselves about exercises an
import brought that the catalog doesn't have. In dev without a key, they're printed instead (codes
are also written for the Playwright tests)."""

import logging
import re
from datetime import datetime
from pathlib import Path

import httpx

from app.config import get_settings

log = logging.getLogger("pumpmap.email")


class EmailError(Exception):
    """Its text is logged, so it never holds Resend's own message, which can quote the address."""


class EmailInProgress(EmailError):
    """Resend is still working on an earlier request with the same key."""


def code_email(email: str, code: str, minutes: int) -> dict:
    """The Resend payload for a sign-in code. No Reply-To (Grant, 2026-12-03): after it was added,
    Gmail started filing codes under Updates, which doesn't notify, so iOS couldn't offer the code
    above the keyboard. Testing whether it's the cause; the support address stays in the text."""
    settings = get_settings()
    return {
        "from": settings.signin_email_from,
        "to": [email],
        "subject": f"{code} is your PumpMap sign-in code",
        "text": (
            f"Your PumpMap sign-in code is {code}\n\n"
            f"Enter it on the sign-in screen within {minutes} minutes. It works once.\n\n"
            "If you didn't ask to sign in, you can ignore this email; "
            "nobody can get in without the code.\n\n"
            f"Questions or problems? Write to {settings.support_email}.\n"
        ),
    }


def money(cents: int, currency: str) -> str:
    """$24, $2.99, or 24.00 CAD for anything but US dollars."""
    whole = cents % 100 == 0
    if currency.lower() == "usd":
        return f"${cents // 100}" if whole else f"${cents / 100:.2f}"
    return f"{cents / 100:.2f} {currency.upper()}"


def pro_welcome_email(
    email: str,
    interval: str,
    cents: int | None,
    currency: str | None,
    renews_at: datetime | None,
) -> dict:
    """The acknowledgment after someone subscribes: what they bought, that it renews
    automatically, and how to cancel (California's automatic renewal law asks for one the buyer
    can keep). Sent once, for checkout.session.completed. The amount is Stripe's, so it's what
    will actually be charged."""
    settings = get_settings()
    app_url = settings.app_url.rstrip("/")
    period = "year" if interval == "year" else "month"
    charge = f" at {money(cents, currency or 'usd')}" if cents is not None else ""
    renew = ""
    if renews_at:
        renew = f" Your next renewal is on {renews_at:%B} {renews_at.day}, {renews_at:%Y}."
    return {
        "from": settings.billing_email_from,
        "to": [email],
        "subject": "You're on PumpMap Pro",
        "text": (
            "Thanks for going Pro. It's on now, on every device you sign in on.\n\n"
            f"Your plan: PumpMap Pro, billed every {period}. It renews automatically every "
            f"{period}{charge} until you cancel. There's no minimum term.{renew}\n\n"
            "To cancel: in PumpMap, open Settings > Manage subscription and cancel. You keep "
            "Pro until the end of the period you've paid for, and you won't be charged again. "
            f"Settings: {app_url}/settings\n\n"
            f"Refunds and cancellation: {app_url}/legal/refunds/\n"
            "Receipts for each payment come from Stripe.\n\n"
            f"Questions? Write to {settings.support_email}.\n"
        ),
    }


def _deliver(payload: dict, dev_note: str, key: str) -> None:
    """Sends through Resend; in dev without a key, prints `dev_note` instead. Resend sends one email
    per idempotency `key` (for 24 hours), so trying again can't send it twice."""
    settings = get_settings()
    if not settings.resend_api_key:
        if settings.env == "dev":
            print(f"\n  DEV email: {dev_note}\n", flush=True)
            return
        raise EmailError("RESEND_API_KEY is not set")
    try:
        res = httpx.post(
            "https://api.resend.com/emails",
            headers={
                "Authorization": f"Bearer {settings.resend_api_key}",
                "User-Agent": "pumpmap/0.1",
                "Idempotency-Key": key,
            },
            json=payload,
            timeout=10,
        )
    except httpx.HTTPError as err:
        raise EmailError(f"Resend unreachable: {type(err).__name__}") from err
    if res.status_code >= 300:
        name = _error_name(res)
        if name == "concurrent_idempotent_requests":
            raise EmailInProgress(f"Resend {res.status_code} {name}")
        raise EmailError(f"Resend {res.status_code} {name}")


def _error_name(res: httpx.Response) -> str:
    """Resend's name for the error, such as validation_error."""
    try:
        name = res.json()["name"]
    except (ValueError, KeyError, TypeError):
        return "(no error name)"
    return name if isinstance(name, str) and re.fullmatch(r"\w{1,60}", name) else "(odd name)"


def send_pro_welcome(
    email: str,
    interval: str,
    cents: int | None,
    currency: str | None,
    renews_at: datetime | None,
    *,
    key: str,
) -> None:
    _deliver(
        pro_welcome_email(email, interval, cents, currency, renews_at),
        f"Pro welcome to {email} ({interval})",
        key,
    )


def send_import_review(lines: list[str], count: int, *, key: str) -> None:
    """To us, not to a person using the app: exercises an import brought that the catalog doesn't
    have (app/import_review.py). Names and counts only, never whose."""
    settings = get_settings()
    what = "1 exercise" if count == 1 else f"{count} exercises"
    payload = {
        "from": settings.signin_email_from,
        "to": [settings.support_email],
        "subject": f"PumpMap: {what} to review from an import",
        "text": (
            "An import brought exercises the catalog doesn't have. They're custom for now.\n\n"
            + "\n".join(f"- {line}" for line in lines)
            + "\n\nAdd the good ones to backend/catalog/exercises.csv. The whole list: "
            "python -m app.import_review\n"
        ),
    }
    _deliver(payload, f"{what} to review from an import:\n  " + "\n  ".join(lines), key)


def send_code(email: str, code: str, minutes: int, *, key: str) -> None:
    settings = get_settings()
    if not settings.resend_api_key and settings.env == "dev":
        # Dev only: the code is a credential, so production never logs it.
        print(f"\n  DEV sign-in code for {email}: {code}\n", flush=True)
        if settings.dev_code_dir:
            # For the Playwright tests (see config.dev_code_dir).
            folder = Path(settings.dev_code_dir)
            folder.mkdir(parents=True, exist_ok=True)
            (folder / f"{email}.txt").write_text(code)
        return
    _deliver(code_email(email, code, minutes), "sign-in code", key)
