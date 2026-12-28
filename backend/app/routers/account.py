"""Your data: a copy of everything (Settings > Download my log) and deleting the account.

Both are free for everyone, Free or Pro (the Privacy Policy promises them).

- The export is JSON; the app turns the log into a CSV on the phone, so dates come out in the
  person's own time zone (daylight saving included) without the API needing one.
- Deleting asks for the account's email again, so a stray request can't do it. A Stripe customer
  is deleted first, which cancels any subscription at once (Stripe keeps its payment records);
  if that fails, nothing is deleted, so nobody is left paying for an account that's gone.
  Then the account goes, and the database cascades to everything in it.
"""

import logging
from datetime import UTC, datetime

from fastapi import APIRouter, HTTPException, status
from pydantic import BaseModel
from sqlalchemy import delete, select
from sqlalchemy.orm import selectinload

from app import auth
from app.auth import DB, CurrentUser
from app.config import get_settings
from app.models import (
    BodyStat,
    DemoFlag,
    DemoRequest,
    EmailLoginCode,
    Exercise,
    LogEntry,
    LogImport,
    PushSubscription,
    Routine,
    RoutineShare,
    User,
    WebauthnCredential,
    Workout,
)
from app.stripe_api import get_stripe

router = APIRouter(prefix="/api/me", tags=["account"])
log = logging.getLogger("pumpmap.account")


def _number(value) -> float | None:
    return None if value is None else float(value)


def _supersets(routine: Routine) -> list[dict]:
    groups: dict[int, dict] = {}
    for i in routine.items:
        if i.superset is not None:
            group = groups.setdefault(i.superset, {"exercises": [], "rounds": i.rounds})
            group["exercises"].append(i.exercise.name)
    return list(groups.values())


@router.get("/export")
def export(user: CurrentUser, db: DB) -> dict:
    custom = db.scalars(
        select(Exercise).where(Exercise.user_id == user.id).order_by(Exercise.name)
    ).all()
    routines = db.scalars(
        select(Routine).where(Routine.user_id == user.id).order_by(Routine.created_at)
    ).all()
    workouts = dict(
        db.execute(select(Workout.id, Workout.name).where(Workout.user_id == user.id)).all()
    )
    links: dict[int, list[dict]] = {}
    for s in db.scalars(
        select(RoutineShare)
        .join(Routine, Routine.id == RoutineShare.routine_id)
        .where(Routine.user_id == user.id)
        .order_by(RoutineShare.id)
    ):
        links.setdefault(s.routine_id, []).append(
            {
                "created_at": s.created_at.isoformat(),
                "turned_off_at": s.revoked_at.isoformat() if s.revoked_at else None,
                "times_added": s.copies,
            }
        )
    passkeys = db.scalars(
        select(WebauthnCredential)
        .where(WebauthnCredential.user_id == user.id)
        .order_by(WebauthnCredential.created_at)
    ).all()
    alert_devices = db.scalars(
        select(PushSubscription.created_at)
        .where(PushSubscription.user_id == user.id)
        .order_by(PushSubscription.id)
    ).all()
    demo_flags = db.execute(
        select(DemoFlag, Exercise.name)
        .join(Exercise, Exercise.id == DemoFlag.exercise_id)
        .where(DemoFlag.user_id == user.id)
        .order_by(DemoFlag.flagged_at, Exercise.name)
    ).all()
    demo_requests = db.execute(
        select(Exercise.name, DemoRequest.requested_at)
        .join(Exercise, Exercise.id == DemoRequest.exercise_id)
        .where(DemoRequest.user_id == user.id)
        .order_by(DemoRequest.requested_at, Exercise.name)
    ).all()
    body_stats = db.scalars(
        select(BodyStat)
        .where(BodyStat.user_id == user.id)
        .order_by(BodyStat.measured_at, BodyStat.id)
    ).all()
    imports = db.scalars(
        select(LogImport)
        .where(LogImport.user_id == user.id, LogImport.status != "uploading")
        .order_by(LogImport.id)
    ).all()
    entries = db.scalars(
        select(LogEntry)
        .where(LogEntry.user_id == user.id)
        .options(selectinload(LogEntry.exercise))
        .order_by(LogEntry.performed_at, LogEntry.id)
    ).all()
    return {
        "exported_at": datetime.now(UTC).isoformat(),
        "account": {
            "email": user.email,
            "created_at": user.created_at.isoformat(),
            "unit": user.unit,
            "body_shape": user.body_shape,
            "bar": user.bar,
            "plan": user.plan,
        },
        # What we keep about each passkey (its key and id are for checking sign-ins only).
        "passkeys": [
            {
                "name": p.name,
                "created_at": p.created_at.isoformat(),
                "last_used_at": p.last_used_at.isoformat() if p.last_used_at else None,
            }
            for p in passkeys
        ],
        # Devices with the locked-phone rest alert on (the address itself is only for sending).
        "rest_alert_devices": [{"turned_on_at": at.isoformat()} for at in alert_devices],
        # Beta testers' "This animation needs review".
        "demo_flags": [
            {
                "exercise": name,
                "note": f.note,
                "view": f.view,
                "app_version": f.build,
                "flagged_at": f.flagged_at.isoformat(),
                "resolved_at": f.resolved_at.isoformat() if f.resolved_at else None,
            }
            for f, name in demo_flags
        ],
        # "Request a demo" on exercises without one.
        "demo_requests": [
            {"exercise": name, "requested_at": at.isoformat()} for name, at in demo_requests
        ],
        # Health data, only kept while body stats are on: when they were turned on (and to
        # which consent wording) and every measurement. Null when they're off.
        "body_stats": None
        if user.body_stats_consent_at is None
        else {
            "consented_at": user.body_stats_consent_at.isoformat(),
            "consent_version": user.body_stats_consent_version,
            "measurements": [
                {
                    "measured_at": b.measured_at.isoformat(),
                    "kind": b.kind,
                    "value": _number(b.value),
                    "unit": b.unit,
                }
                for b in body_stats
            ],
        },
        "custom_exercises": [
            {
                "name": e.name,
                "equipment": e.equipment,
                "muscle_group": e.muscle_group,
                "primary_muscles": e.primary_muscles,
                "secondary_muscles": e.secondary_muscles,
                "measure": e.measure,
                "imported_from": e.from_app,
            }
            for e in custom
        ],
        "routines": [
            {
                "name": r.name,
                "exercises": [item.exercise.name for item in r.items],
                "supersets": _supersets(r),
                "from_shared_link": r.received,
                "shared_links": links.get(r.id, []),
            }
            for r in routines
        ],
        # Logs brought over from another app.
        "imports": [
            {
                "app": i.source,
                "entries_added": i.added,
                "started_at": i.created_at.isoformat(),
                "finished_at": i.finished_at.isoformat() if i.finished_at else None,
            }
            for i in imports
        ],
        "entries": [
            {
                "performed_at": e.performed_at.isoformat(),
                "exercise": e.exercise.name,
                "equipment": e.exercise.equipment,
                "muscle_group": e.exercise.muscle_group,
                "primary_muscles": e.exercise.primary_muscles,
                "secondary_muscles": e.exercise.secondary_muscles,
                "workout": workouts.get(e.workout_id),
                "unit": e.unit,
                "weight": _number(e.weight),
                "reps": e.reps,
                "seconds": e.seconds,
                # A carry's per set (m or yd), or a cardio entry's total (km or mi).
                "distance": _number(e.distance if e.distance is not None else e.cardio_distance),
                "distance_unit": _distance_unit(e),
                "sets": e.sets,
                "duration_seconds": e.duration_seconds,
                "set_details": [
                    {
                        "weight": _number(s.weight),
                        "reps": s.reps,
                        "seconds": s.seconds,
                        "distance": _number(s.distance),
                        "kind": s.kind,
                        "rpe": _number(s.rpe),
                        "note": s.note,
                    }
                    for s in e.set_details
                ],
            }
            for e in entries
        ],
    }


def _distance_unit(entry: LogEntry) -> str | None:
    """Carries are logged in meters alongside kg and in yards alongside lb; cardio in km or mi."""
    if entry.cardio_distance is not None:
        return "km" if entry.unit == "kg" else "mi"
    if entry.distance is not None:
        return "m" if entry.unit == "kg" else "yd"
    return None


class DeleteAccount(BaseModel):
    """The account's email, typed again to confirm."""

    email: str


@router.delete("", status_code=status.HTTP_204_NO_CONTENT)
def delete_account(body: DeleteAccount, user: CurrentUser, db: DB) -> None:
    if auth.normalize(body.email) != user.email:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST, "Type the email you sign in with to confirm."
        )
    # Locked, and read again: a webhook may just have stored a new subscription's customer
    # (billing.sync_subscription locks the same row). If the webhook comes after this instead, it
    # finds nobody and cancels the subscription itself.
    user = db.scalar(
        select(User)
        .where(User.id == user.id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if user is None:
        return  # deleted by another request a moment ago
    if user.stripe_customer_id:
        if not get_settings().stripe_secret_key:
            raise HTTPException(
                status.HTTP_503_SERVICE_UNAVAILABLE,
                "Can't cancel your subscription right now, so nothing was deleted. "
                "Try again later.",
            )
        try:
            get_stripe().delete_customer(user.stripe_customer_id)
        except Exception:
            log.exception("couldn't delete Stripe customer for user %s", user.id)
            raise HTTPException(
                status.HTTP_502_BAD_GATEWAY,
                "Can't reach payments to cancel your subscription, so nothing was deleted. "
                "Try again in a moment.",
            ) from None
    user_id = user.id
    db.execute(delete(EmailLoginCode).where(EmailLoginCode.email == user.email))
    db.delete(user)
    db.commit()
    log.info("deleted account %s", user_id)
