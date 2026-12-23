"""Whether the exercise demo could be shown, so we know how often it can't and why.

One JSON line per report on the `pumpmap.demos` logger, next to the request timings; the queries
are in docs/PERFORMANCE.md. Nothing is stored in the database, and the line never says who or
which exercise: only the outcome and the kind of browser. Signing in is required just to keep
strangers from filling the log.
"""

import json
import logging

from fastapi import APIRouter, status

from app.auth import CurrentUser
from app.schemas import DemoReport

router = APIRouter(tags=["demos"])
log = logging.getLogger("pumpmap.demos")


@router.post("/api/demos/report", status_code=status.HTTP_204_NO_CONTENT)
def report(body: DemoReport, _user: CurrentUser) -> None:
    log.info(json.dumps({"type": "demo", **body.model_dump()}))
