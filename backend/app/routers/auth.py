import logging
import time
import uuid

from fastapi import APIRouter, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import auth, jobs
from app.auth import DB, CurrentUser
from app.email import EmailError, EmailInProgress, send_code
from app.models import User
from app.schemas import CodeRequest, CodeVerify, TokenOut, UserOut, UserUpdate

router = APIRouter(prefix="/api", tags=["auth"])
log = logging.getLogger("pumpmap.auth")


@router.post("/auth/request-code")
def request_code(body: CodeRequest, request: Request, db: DB) -> dict:
    """Emails a sign-in code. Same answer whether or not the address has an account.

    The email goes out through the job queue, so the reply doesn't wait for it and a hiccup at the
    email service is retried while the code still works."""
    email = auth.normalize(body.email)
    ip = auth.client_ip(request)
    if refused := auth.rate_limited(db, email, ip):
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, refused)
    code = auth.create_code(db, email, ip)
    message = {"email": email, "code": code, "key": f"signin-{uuid.uuid4()}"}
    if jobs.enqueue("code_email", message, time.time() + auth.CODE_MINUTES * 60):
        return {"sent": True}
    try:
        send_code(email, code, auth.CODE_MINUTES, key=message["key"])
    except EmailInProgress:
        pass  # SQS timed out but took the job after all, and it's sending this same email
    except EmailError as err:
        log.error("sign-in code email failed: %s", err)
        raise HTTPException(
            status.HTTP_502_BAD_GATEWAY, "We couldn't send the email. Try again in a minute."
        ) from None
    return {"sent": True}


@jobs.handler("code_email")
def code_email_job(db: Session, data: dict) -> None:
    # A late retry mustn't arrive after the newer code that replaced it.
    if auth.code_is_live(db, data["email"], data["code"]):
        db.rollback()  # don't hold a connection while the email service answers
        send_code(data["email"], data["code"], auth.CODE_MINUTES, key=data["key"])


@router.post("/auth/verify")
def verify(body: CodeVerify, db: DB) -> TokenOut:
    """Checks the code; the email address is the identity, so first sign-in creates the user."""
    email = auth.normalize(body.email)
    if not auth.check_code(db, email, body.code):
        raise HTTPException(
            status.HTTP_401_UNAUTHORIZED, "That code didn't work. Check it or send a new one."
        )
    user = db.scalar(select(User).where(User.email == email))
    if user is None:
        user = User(email=email)
        db.add(user)
        db.commit()
        db.refresh(user)
    return TokenOut(token=auth.issue_token(user), user=UserOut.model_validate(user))


@router.get("/me")
def me(user: CurrentUser) -> UserOut:
    return UserOut.model_validate(user)


@router.patch("/me")
def update_me(body: UserUpdate, user: CurrentUser, db: DB) -> UserOut:
    if body.experiments is not None and not user.beta:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Experiments are for beta testers")
    for field, value in body.model_dump(exclude_none=True).items():
        setattr(user, field, value)
    db.commit()
    return UserOut.model_validate(user)
