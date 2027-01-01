"""A month's or a year's recap against the one before (app/recap.py). Free, like the day and week
summaries (Grant, 2026-12-31)."""

from datetime import date, timedelta
from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, status
from sqlalchemy import func, select
from sqlalchemy.exc import DataError

from app.auth import DB, CurrentUser
from app.models import Exercise, LogEntry
from app.recap import recap
from app.schemas import BODY_STATS_CONSENT_VERSION, ExerciseOut, RecapOut

router = APIRouter(prefix="/api", tags=["recap"])

MAX_DAYS = timedelta(days=366)


@router.get("/recap")
def get_recap(
    start: date,
    end: date,
    before_start: date,
    before_end: date,
    tz: Annotated[str, Query(min_length=1, max_length=64)],
    user: CurrentUser,
    db: DB,
) -> RecapOut:
    """Totals, records and exercises from `start` to `end` and for the period to compare with, as
    the person's own calendar days (both ends included) in time zone `tz`. The app picks the
    dates: an unfinished month compares with the same days of the month before."""
    if not (before_start <= before_end < start <= end):
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT, "The periods must be in order and not overlap"
        )
    if end - start >= MAX_DAYS or before_end - before_start >= MAX_DAYS:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Range is too long")
    try:
        found = recap(
            db,
            user.id,
            period=(start, end),
            before=(before_start, before_end),
            tz=tz,
            # As the app does: weigh-ins agreed to under older wording wait until it's agreed again.
            use_weigh_ins=user.body_stats_consent_at is not None
            and (user.body_stats_consent_version or 0) >= BODY_STATS_CONSENT_VERSION,
        )
        first = db.scalar(
            select(func.min(func.timezone(tz, LogEntry.performed_at))).where(
                LogEntry.user_id == user.id
            )
        )
    except DataError:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Unknown time zone") from None
    exercises = db.scalars(select(Exercise).where(Exercise.id.in_(found.exercises))).all()
    rows = [
        {"exercise": ExerciseOut.model_validate(e), **vars(found.exercises[e.id])}
        for e in exercises
    ]
    # Most used first: days, as Favorites counts them, then sets and time.
    rows.sort(
        key=lambda r: (
            -r["total"].days,
            -r["total"].sets,
            -r["total"].cardio_seconds,
            r["exercise"].name,
        )
    )
    return RecapOut(
        first_day=first.date() if first else None,
        total=found.total,
        before=found.before,
        exercises=rows,
    )
