"""Rest alerts: turning them on for a device, and telling the API about each rest.

The work is in app/push.py; this file maps it to HTTP. `/events` is where finished waits come
back: the queue's messages, in the shape SQS delivers them.
"""

import logging
from typing import Annotated

from fastapi import APIRouter, Body, HTTPException, status

from app import push
from app.auth import DB, CurrentUser
from app.schemas import PushDevice, PushRest

router = APIRouter(tags=["push"])
log = logging.getLogger("pumpmap.push")


@router.post("/api/push/subscription", status_code=status.HTTP_204_NO_CONTENT)
def subscribe(body: PushDevice, user: CurrentUser, db: DB) -> None:
    if push.public_key() is None:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Rest alerts aren't available.")
    if not push.allowed_endpoint(body.endpoint):
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST, "This browser's notifications aren't supported."
        )
    push.subscribe(db, user.id, body.endpoint)


@router.delete("/api/push/subscription", status_code=status.HTTP_204_NO_CONTENT)
def unsubscribe(body: PushDevice, user: CurrentUser, db: DB) -> None:
    push.unsubscribe(db, user.id, body.endpoint)


@router.post("/api/push/rest", status_code=status.HTTP_204_NO_CONTENT)
def rest(body: PushRest, user: CurrentUser, db: DB) -> None:
    """The rest this device is counting down: seconds left, or null once it's cleared."""
    if push.public_key() is None:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Rest alerts aren't available.")
    if not push.set_rest(db, user.id, body.endpoint, body.seconds):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Rest alerts are off on this device.")


@router.post("/events", include_in_schema=False)
def events(body: Annotated[dict, Body()], db: DB) -> dict:
    """Queue messages. Each is signed, so a request that didn't come from the queue does
    nothing. Always succeeds: an alert that failed is too late by the time it would be retried."""
    records = body.get("Records")
    for record in records if isinstance(records, list) else []:
        message = record.get("body") if isinstance(record, dict) else None
        rest_id = push.read_token(message) if isinstance(message, str) else None
        if rest_id is None:
            continue
        try:
            push.deliver(db, rest_id)
        except Exception:
            db.rollback()
            log.exception("couldn't deliver a rest alert")
    return {"batchItemFailures": []}
