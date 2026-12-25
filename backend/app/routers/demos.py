"""Exercise demos: whether they could be shown, and beta testers' "needs review" flags.

Reports: one JSON line each on the `pumpmap.demos` logger, next to the request timings; the
queries are in docs/PERFORMANCE.md. Nothing is stored in the database, and the line never says
who or which exercise: only the outcome and the kind of browser. Signing in is required just to
keep strangers from filling the log.

Flags: stored (demo_flag), one per beta tester per catalog exercise, for Grant to go through
with `python -m app.demo_flags`. Flags and their notes never go in the logs.

Requests: stored (demo_request), one per person per catalog exercise that has no demo, for Grant
to read with `python -m app.demo_requests`. The API doesn't know which exercises have a demo (the
app does, lib/demos.ts), so it takes a request for any of them.
"""

import json
import logging
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import case, delete, func
from sqlalchemy.dialects.postgresql import insert

from app.auth import DB, CurrentUser
from app.models import DemoFlag, DemoRequest, Exercise, User
from app.schemas import DemoFlagIn, DemoFlagOut, DemoReport

router = APIRouter(tags=["demos"])
log = logging.getLogger("pumpmap.demos")


@router.post("/api/demos/report", status_code=status.HTTP_204_NO_CONTENT)
def report(body: DemoReport, _user: CurrentUser) -> None:
    log.info(json.dumps({"type": "demo", **body.model_dump()}))


def _beta(user: CurrentUser) -> User:
    if not user.beta:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Flagging demos is for beta testers")
    return user


BetaUser = Annotated[User, Depends(_beta)]


def flag_for(db: DB, user: User, exercise_id: int) -> DemoFlagOut:
    """This tester's flag, as GET /api/exercises/{id} sends it (`demo_flag`)."""
    flag = db.get(DemoFlag, (user.id, exercise_id))
    if flag is None or flag.resolved_at is not None:
        return DemoFlagOut(flagged=False, note=None)
    return DemoFlagOut(flagged=True, note=flag.note)


@router.put("/api/exercises/{exercise_id}/demo-flag")
def set_flag(exercise_id: int, body: DemoFlagIn, user: BetaUser, db: DB) -> DemoFlagOut:
    """Flags the demo, or updates the flag that's there (view, build and day move along with it).
    A note left out is kept, unless the flag was resolved: flagging again starts afresh."""
    exercise = db.get(Exercise, exercise_id)
    if exercise is None or exercise.user_id is not None:  # custom exercises have no demo
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No such exercise")
    new = insert(DemoFlag).values(
        user_id=user.id,
        exercise_id=exercise_id,
        note=body.note,
        view=body.view,
        build=body.build,
    )
    kept = case((DemoFlag.resolved_at.is_(None), DemoFlag.note), else_=None)
    db.execute(
        new.on_conflict_do_update(
            index_elements=[DemoFlag.user_id, DemoFlag.exercise_id],
            set_={
                "note": new.excluded.note if "note" in body.model_fields_set else kept,
                "view": new.excluded.view,
                "build": new.excluded.build,
                "flagged_at": func.now(),
                "resolved_at": None,
            },
        )
    )
    db.commit()
    return flag_for(db, user, exercise_id)


@router.delete("/api/exercises/{exercise_id}/demo-flag", status_code=status.HTTP_204_NO_CONTENT)
def remove_flag(exercise_id: int, user: BetaUser, db: DB) -> None:
    db.execute(
        delete(DemoFlag).where(DemoFlag.user_id == user.id, DemoFlag.exercise_id == exercise_id)
    )
    db.commit()


@router.put("/api/exercises/{exercise_id}/demo-request", status_code=status.HTTP_204_NO_CONTENT)
def request_demo(exercise_id: int, user: CurrentUser, db: DB) -> None:
    exercise = db.get(Exercise, exercise_id)
    if exercise is None or exercise.user_id is not None:  # custom exercises never get a demo
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No such exercise")
    db.execute(
        insert(DemoRequest)
        .values(user_id=user.id, exercise_id=exercise_id)
        .on_conflict_do_nothing()  # asking twice is one request
    )
    db.commit()
