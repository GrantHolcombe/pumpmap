"""Signing out on every device (app/sign_out.py, `tokens_valid_after`)."""

from datetime import UTC, datetime, timedelta

import jwt
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.config import get_settings
from app.db import get_engine
from app.models import PushSubscription, User, WebauthnCredential
from app.sign_out import main as sign_out_cli

EMAIL = "lifter@example.com"


def user_id(email=EMAIL) -> int:
    with Session(get_engine()) as db:
        return db.scalar(select(User.id).where(User.email == email))


def token(issued: datetime, email=EMAIL, **claims) -> dict:
    """Headers for a token issued at a chosen time."""
    payload = {"sub": str(user_id(email)), "iat": issued, "exp": issued + timedelta(days=30)}
    payload = {k: v for k, v in (payload | claims).items() if v is not None}
    signed = jwt.encode(payload, get_settings().jwt_secret, algorithm="HS256")
    return {"Authorization": f"Bearer {signed}"}


def status(client, headers) -> int:
    return client.get("/api/me", headers=headers).status_code


def test_only_tokens_from_before_it_are_refused(client, signed_in):
    signed_in()
    cutoff = datetime(2026, 12, 20, 12, 0, 0, tzinfo=UTC)
    before, same_second, after = (
        token(cutoff + timedelta(seconds=s), exp=datetime.now(UTC) + timedelta(days=1))
        for s in (-1, 0, 1)
    )
    # Nobody has signed this account out: all of them work.
    assert [status(client, h) for h in (before, same_second, after)] == [200, 200, 200]

    with Session(get_engine()) as db:
        db.execute(update(User).where(User.email == EMAIL).values(tokens_valid_after=cutoff))
        db.commit()
    assert [status(client, h) for h in (before, same_second, after)] == [401, 200, 200]
    assert client.get("/api/me", headers=before).json()["detail"] == "Sign in again"


def test_cli_signs_out_every_device_and_signing_in_again_works(client, signed_in, capsys):
    signed_in()
    signed_in("other@example.com")
    an_hour_ago = datetime.now(UTC) - timedelta(hours=1)
    phone, laptop = token(an_hour_ago), token(an_hour_ago - timedelta(days=3))
    other = token(an_hour_ago, "other@example.com")
    assert status(client, phone) == status(client, laptop) == 200

    assert sign_out_cli([" Lifter@Example.com "]) == 0
    out = capsys.readouterr().out
    assert f"{EMAIL}: signed out on every device." in out
    assert "passkey" not in out
    assert status(client, phone) == status(client, laptop) == 401
    assert status(client, other) == 200
    # Straight away, so usually in the same second.
    assert status(client, signed_in()) == 200


def test_the_time_is_kept_in_whole_seconds(signed_in):
    # A token's iat has no fraction, so 12:00:00.7 would refuse a sign-in at 12:00:00.9.
    signed_in()
    sign_out_cli([EMAIL])
    with Session(get_engine()) as db:
        at, now = db.execute(select(User.tokens_valid_after, func.now())).one()
    assert at.microsecond == 0
    assert timedelta(0) <= now - at < timedelta(seconds=30)


def test_rest_alerts_go_too(signed_in):
    signed_in()
    signed_in("other@example.com")
    with Session(get_engine()) as db:
        for email in (EMAIL, "other@example.com"):
            db.add(PushSubscription(user_id=user_id(email), endpoint=f"https://push.test/{email}"))
        db.commit()
    sign_out_cli([EMAIL])
    with Session(get_engine()) as db:
        assert db.scalars(select(PushSubscription.endpoint)).all() == [
            "https://push.test/other@example.com"
        ]


def test_cli_points_out_passkeys_that_still_work(signed_in, capsys):
    signed_in()
    with Session(get_engine()) as db:
        db.add(
            WebauthnCredential(
                user_id=user_id(), credential_id=b"id", public_key=b"key", name="iPhone"
            )
        )
        db.commit()
    assert sign_out_cli([EMAIL]) == 0
    assert "They still have 1 passkey." in capsys.readouterr().out
    with Session(get_engine()) as db:
        assert db.scalar(select(func.count()).select_from(WebauthnCredential)) == 1


def test_a_token_that_does_not_say_when_it_was_issued_is_refused(client, signed_in):
    signed_in()
    assert status(client, token(datetime.now(UTC), iat=None)) == 401


def test_cli_needs_one_known_address(capsys):
    assert sign_out_cli(["nobody@example.com"]) == 1
    assert sign_out_cli([]) == 2
    assert sign_out_cli(["--help"]) == 2
