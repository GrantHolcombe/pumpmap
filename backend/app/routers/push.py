"""Rest alerts: turning them on for a device, and telling the API about each rest.

The work is in app/push.py; this file maps it to HTTP. Finished waits come back through
app/routers/events.py.
"""

from fastapi import APIRouter, HTTPException, status

from app import push
from app.auth import DB, CurrentUser
from app.schemas import PushDevice, PushRest

router = APIRouter(tags=["push"])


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
