"""Where queue messages arrive, in the shape SQS delivers them through Lambda.

Two queues end here: finished waits for rest alerts (app/push.py) and jobs (app/jobs.py). The
address is open to anyone who finds the Function URL, so each message proves it's ours: a rest is
signed, a job is encrypted."""

import logging
from typing import Annotated

from fastapi import APIRouter, Body

from app import jobs, push
from app.auth import DB

router = APIRouter(tags=["events"])
log = logging.getLogger("pumpmap.push")


@router.post("/events", include_in_schema=False)
def events(body: Annotated[dict, Body()], db: DB) -> dict:
    """Always answers 200; the messages to deliver again are listed in the reply. A rest alert
    never is: one that failed is too late by the time it would be retried."""
    failed = []
    records = body.get("Records")
    for record in records if isinstance(records, list) else []:
        if not isinstance(record, dict):
            continue
        if jobs.is_job(record):
            if not jobs.receive(db, record):
                failed.append({"itemIdentifier": record.get("messageId")})
            continue
        message = record.get("body")
        rest_id = push.read_token(message) if isinstance(message, str) else None
        if rest_id is None:
            continue
        try:
            push.deliver(db, rest_id)
        except Exception:
            db.rollback()
            log.exception("couldn't deliver a rest alert")
    return {"batchItemFailures": failed}
