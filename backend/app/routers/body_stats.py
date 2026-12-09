"""Body stats: weight, body fat % and height over time. Free for everyone.

Body measurements are consumer health data (Washington's My Health My Data Act and similar
laws), so they're opt-in. Nothing can be stored until the person agrees to the consent wording
(POST /consent, which records when and which version), and turning them off (DELETE) deletes
every measurement and the consent together. Values never go into logs or emails: log lines here
name the user id and counts only.
"""

import logging
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import delete, select

from app.auth import DB, CurrentUser
from app.models import BodyStat, User
from app.schemas import (
    BodyStatIn,
    BodyStatOut,
    BodyStatsConsent,
    BodyStatUpdate,
    UserOut,
    check_body_stat,
)

router = APIRouter(prefix="/api/body-stats", tags=["body stats"])
log = logging.getLogger("pumpmap.body_stats")


def consented(user: CurrentUser) -> User:
    if user.body_stats_consent_at is None:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Turn on body stats first.")
    return user


# A signed-in user who has body stats turned on.
Consented = Annotated[User, Depends(consented)]


def _own(db, user, stat_id: int) -> BodyStat:
    row = db.get(BodyStat, stat_id)
    if row is None or row.user_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Measurement not found")
    return row


@router.post("/consent")
def consent(body: BodyStatsConsent, user: CurrentUser, db: DB) -> UserOut:
    """Turns body stats on (or records agreement to newer wording)."""
    user.body_stats_consent_at = datetime.now(UTC)
    user.body_stats_consent_version = body.version
    db.commit()
    log.info("body stats on for user %s (consent v%s)", user.id, body.version)
    return UserOut.model_validate(user)


@router.delete("")
def turn_off(user: CurrentUser, db: DB) -> UserOut:
    """Withdraws consent: deletes every measurement, then forgets the consent."""
    deleted = db.execute(delete(BodyStat).where(BodyStat.user_id == user.id)).rowcount
    user.body_stats_consent_at = None
    user.body_stats_consent_version = None
    db.commit()
    log.info("body stats off for user %s (%s deleted)", user.id, deleted)
    return UserOut.model_validate(user)


@router.get("")
def list_stats(db: DB, user: Consented) -> list[BodyStatOut]:
    """Every measurement, oldest first."""
    rows = db.scalars(
        select(BodyStat)
        .where(BodyStat.user_id == user.id)
        .order_by(BodyStat.measured_at, BodyStat.id)
    )
    return [BodyStatOut.model_validate(r) for r in rows]


@router.post("", status_code=status.HTTP_201_CREATED)
def add(body: BodyStatIn, db: DB, user: Consented) -> BodyStatOut:
    row = BodyStat(
        user_id=user.id,
        kind=body.kind,
        value=body.value,
        unit=body.unit,
        measured_at=body.measured_at or datetime.now(UTC),
    )
    db.add(row)
    db.commit()
    return BodyStatOut.model_validate(row)


@router.patch("/{stat_id}")
def update(stat_id: int, body: BodyStatUpdate, db: DB, user: Consented) -> BodyStatOut:
    row = _own(db, user, stat_id)
    if body.value is not None and body.unit is not None:
        try:
            check_body_stat(row.kind, body.unit, body.value)
        except ValueError as err:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(err)) from None
        row.value, row.unit = body.value, body.unit
    if body.measured_at is not None:
        row.measured_at = body.measured_at
    db.commit()
    return BodyStatOut.model_validate(row)


@router.delete("/{stat_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove(stat_id: int, db: DB, user: Consented) -> None:
    db.delete(_own(db, user, stat_id))
    db.commit()
