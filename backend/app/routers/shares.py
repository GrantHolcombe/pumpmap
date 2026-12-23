"""Sharing a routine by link (pumpmap.app/r/<token>).

Sending is Pro, receiving is free (Grant, 2026-12-10): anyone signed in can add a shared routine
and log with it, so a link is also a taste of Pro. The public page and its link preview show only
the routine: its name and exercises, never who shared it. The link shows the routine as it is
now, give or take a minute at the edge (EDGE_CACHE); adding it makes an independent copy.
"""

import secrets
import time
from collections import OrderedDict
from datetime import UTC, datetime, timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import func, select, update

from app.auth import DB, CurrentUser, client_ip
from app.models import Exercise, Routine, RoutineExercise, RoutineShare, User
from app.plans import ProUser
from app.routers.workouts import own_routine_or_404, routine_out
from app.schemas import AddedRoutineOut, RoutineShareOut, SharedExerciseOut, SharedRoutineOut

MAX_ACTIVE_LINKS = 20  # per person
MAX_LINKS_PER_HOUR = 10
VIEWS_PER_MINUTE = 60  # per IP address

# A link dropped in a group chat brings a burst of preview bots, so the pumpmap-edge Worker answers
# the public page from Cloudflare's cache. A minute is enough to absorb that, and it's the longest
# a turned-off, edited or deleted routine can still be seen: a purge only reaches one data center,
# so the time limit is what makes this safe. Browsers keep nothing (max-age=0).
EDGE_CACHE = {"Cache-Control": "public, max-age=0, s-maxage=60"}
# Names a path whose copy the Worker drops from the data center it's in, usually the sharer's own,
# so someone who turns a link off and checks it finds it gone. The Worker removes the header.
EDGE_PURGE = "X-Edge-Purge"

# The last minute's requests per address. Kept in memory, so it's per API instance: enough to
# slow a scraper down. What protects a link is its 128-bit token.
_views: OrderedDict[str, tuple[float, int]] = OrderedDict()


def _limit_views(request: Request) -> None:
    ip, now = client_ip(request) or "", time.monotonic()
    since, seen = _views.get(ip, (now, 0))
    if now - since >= 60:
        since, seen = now, 0
    if seen >= VIEWS_PER_MINUTE:
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS, "Too many requests. Wait a minute and try again."
        )
    _views[ip] = (since, seen + 1)
    _views.move_to_end(ip)
    while len(_views) > 10_000:
        _views.popitem(last=False)


router = APIRouter(prefix="/api", tags=["shares"])
public_limit = Annotated[None, Depends(_limit_views)]


# The sharer's links ---------------------------------------------------------------------------


@router.get("/routines/{routine_id}/shares")
def list_shares(routine_id: int, user: CurrentUser, db: DB) -> list[RoutineShareOut]:
    """This routine's working links, newest first."""
    routine = own_routine_or_404(db, user, routine_id)
    rows = db.scalars(
        select(RoutineShare)
        .where(RoutineShare.routine_id == routine.id, RoutineShare.revoked_at.is_(None))
        .order_by(RoutineShare.id.desc())
    )
    return [RoutineShareOut.model_validate(s) for s in rows]


@router.post("/routines/{routine_id}/shares", status_code=status.HTTP_201_CREATED)
def create_share(routine_id: int, user: ProUser, db: DB) -> RoutineShareOut:
    _lock(db, user)  # so two requests at once can't both slip under the limits
    routine = own_routine_or_404(db, user, routine_id)
    hour_ago = datetime.now(UTC) - timedelta(hours=1)
    active, recent = db.execute(
        select(
            func.count().filter(RoutineShare.revoked_at.is_(None)),
            func.count().filter(RoutineShare.created_at > hour_ago),
        )
        .select_from(RoutineShare)
        .join(Routine, Routine.id == RoutineShare.routine_id)
        .where(Routine.user_id == user.id)
    ).one()
    if active >= MAX_ACTIVE_LINKS:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            f"You have {MAX_ACTIVE_LINKS} links on. Turn one off to make another.",
        )
    if recent >= MAX_LINKS_PER_HOUR:
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS, "That's a lot of links. Try again in an hour."
        )
    share = RoutineShare(routine_id=routine.id, token=secrets.token_urlsafe(16))
    db.add(share)
    db.commit()
    db.refresh(share)
    return RoutineShareOut.model_validate(share)


@router.delete("/routine-shares/{share_id}", status_code=status.HTTP_204_NO_CONTENT)
def revoke_share(share_id: int, user: CurrentUser, db: DB, response: Response) -> None:
    """Turns a link off for good. Free to do, so a lapsed Pro can always stop sharing."""
    share = db.get(RoutineShare, share_id)
    routine = db.get(Routine, share.routine_id) if share else None
    if routine is None or routine.user_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No such link")
    if share.revoked_at is None:
        share.revoked_at = datetime.now(UTC)
        db.commit()
    response.headers[EDGE_PURGE] = f"/api/shared-routines/{share.token}"


# Opening a link -------------------------------------------------------------------------------


def _shared_or_404(db: DB, token: str) -> tuple[RoutineShare, Routine]:
    """Unknown and turned-off links look the same, and neither ever starts working, so the edge can
    keep the 404 too."""
    row = db.execute(
        select(RoutineShare, Routine)
        .join(Routine, Routine.id == RoutineShare.routine_id)
        .where(RoutineShare.token == token, RoutineShare.revoked_at.is_(None))
    ).one_or_none()
    if row is None:
        raise HTTPException(
            status.HTTP_404_NOT_FOUND, "This link isn't active.", headers=EDGE_CACHE
        )
    return row[0], row[1]


@router.get("/shared-routines/{token}")
def shared_routine(token: str, _: public_limit, db: DB, response: Response) -> SharedRoutineOut:
    """The public page: no sign-in, and nothing about whose routine it is."""
    _share, routine = _shared_or_404(db, token)
    response.headers.update(EDGE_CACHE)
    exercises = []
    for i in routine.items:
        out = SharedExerciseOut.model_validate(i.exercise)
        out.superset, out.rounds = i.superset, i.rounds
        exercises.append(out)
    return SharedRoutineOut(name=routine.name, exercises=exercises)


@router.post("/shared-routines/{token}/add", status_code=status.HTTP_201_CREATED)
def add_shared_routine(
    token: str, _: public_limit, user: CurrentUser, db: DB, response: Response
) -> AddedRoutineOut:
    """Copies the routine into this account, Free or Pro. Already have it (or it's your own):
    200 with the one you have."""
    _lock(db, user)  # a double tap waits here, then finds the first one's copy
    share, source = _shared_or_404(db, token)
    if source.user_id == user.id:
        mine = source
    else:
        mine = db.scalar(
            select(Routine).where(Routine.user_id == user.id, Routine.from_share_id == share.id)
        )
    if mine is not None:
        response.status_code = status.HTTP_200_OK
        return AddedRoutineOut(routine=routine_out(mine), already=True)

    copy = Routine(user_id=user.id, name=source.name, from_share_id=share.id, received=True)
    copy.items = [
        RoutineExercise(
            position=i.position,
            exercise_id=_own_exercise_id(db, user, i.exercise),
            superset=i.superset,
            rounds=i.rounds,
        )
        for i in source.items
    ]
    db.add(copy)
    db.execute(
        update(RoutineShare)
        .where(RoutineShare.id == share.id)
        .values(copies=RoutineShare.copies + 1)
    )
    db.commit()
    db.refresh(copy)
    return AddedRoutineOut(routine=routine_out(copy), already=False)


def _own_exercise_id(db: DB, user: User, exercise: Exercise) -> int:
    """The exercise to use in this person's copy: catalog ones as they are; for the sharer's
    custom ones, theirs of the same name, or a new copy. These may take a Free account past its
    custom exercise limit; like a lapsed Pro's, the extra ones are read-only but loggable."""
    if exercise.user_id is None:
        return exercise.id
    same = db.scalar(
        select(Exercise.id).where(
            Exercise.user_id == user.id, func.lower(Exercise.name) == func.lower(exercise.name)
        )
    )
    if same is not None:
        return same
    copy = Exercise(
        user_id=user.id,
        name=exercise.name,
        equipment=exercise.equipment,
        muscle_group=exercise.muscle_group,
        body_weight_pct=exercise.body_weight_pct,
        assisted=exercise.assisted,
    )
    db.add(copy)
    db.flush()
    return copy.id


def _lock(db: DB, user: User) -> None:
    db.execute(select(User.id).where(User.id == user.id).with_for_update())
