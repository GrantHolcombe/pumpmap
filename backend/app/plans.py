"""What Free and Pro can do, enforced here rather than only in the app (docs/ROADMAP.md, "Pro
plan").

Pro is a paid or comped plan. Until billing is switched on for an account (Stripe set up and the
account in BILLING_ENABLED_FOR), it keeps today's behaviour: everything, no limits. So switching
billing on is what starts the limits, and nobody loses a feature they never had a way to buy.

Logging and your own data stay free. What the API limits is what it stores for Pro features:
- Custom exercises: Free keeps 5. Lapsed Pro keeps everything, but only the 5 oldest can be
  edited; the rest are read-only (still loggable, and deletable). Ones that came with an import
  from another app don't count and stay editable: the catalog not having them yet is our gap, not
  the person's choice (Grant, 2026-12-28).
- Routines: Pro only. Lapsed Pro can still see and delete theirs, not edit or start them.
  Sharing one by link is Pro; one received from a link is free to keep and start, but read-only
  like a lapsed Pro's (app/routers/shares.py).
Charts, day and week summaries and the heat map are drawn on the phone from logs the user already
owns, so they're gated in the app. Monthly and yearly recaps (app/recap.py) are free.
"""

from typing import Annotated, Protocol

from fastapi import Depends, HTTPException, status
from sqlalchemy import ColumnElement, and_

from app.auth import CurrentUser
from app.config import get_settings
from app.models import Exercise, User

FREE_CUSTOM_EXERCISES = 5

# 402 Payment Required, so the app can tell "needs Pro" apart from other refusals and offer Go Pro.
PRO_STATUS = status.HTTP_402_PAYMENT_REQUIRED


class HasPlan(Protocol):
    plan: str
    email: str


def has_pro(user: HasPlan) -> bool:
    return user.plan == "pro" or not get_settings().billing_enabled(user.email)


def custom_exercise_limit(user: HasPlan) -> int | None:
    """How many custom exercises this account can have and edit; None means no limit."""
    return None if has_pro(user) else FREE_CUSTOM_EXERCISES


def counted_customs(user: User) -> ColumnElement[bool]:
    """The custom exercises that count toward the limit: this person's own, minus imported ones."""
    return and_(Exercise.user_id == user.id, Exercise.from_app.is_(None))


def needs_pro(message: str) -> HTTPException:
    return HTTPException(PRO_STATUS, message)


def require_pro(user: CurrentUser) -> User:
    if not has_pro(user):
        raise needs_pro("Routines are part of Pro.")
    return user


ProUser = Annotated[User, Depends(require_pro)]
