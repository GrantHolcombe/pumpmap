from sqlalchemy import select

from app import auth
from app.db import get_engine
from app.models import EmailLoginCode


def test_sign_in_creates_user_once(client, outbox, signed_in):
    headers = signed_in("Lifter@Example.com ")
    me = client.get("/api/me", headers=headers).json()
    assert me["email"] == "lifter@example.com"
    assert me["unit"] == "lb"

    again = signed_in("lifter@example.com")
    assert client.get("/api/me", headers=again).json()["id"] == me["id"]


def test_code_is_stored_hashed(client, outbox):
    client.post("/api/auth/request-code", json={"email": "a@example.com"})
    with get_engine().connect() as conn:
        stored = conn.execute(select(EmailLoginCode.code_hash)).scalar_one()
    assert outbox["a@example.com"] not in stored


def test_code_works_once(client, outbox):
    client.post("/api/auth/request-code", json={"email": "a@example.com"})
    body = {"email": "a@example.com", "code": outbox["a@example.com"]}
    assert client.post("/api/auth/verify", json=body).status_code == 200
    assert client.post("/api/auth/verify", json=body).status_code == 401


def test_wrong_code_and_guess_limit(client, outbox):
    client.post("/api/auth/request-code", json={"email": "a@example.com"})
    real = outbox["a@example.com"]
    wrong = "000000" if real != "000000" else "111111"
    for _ in range(5):
        res = client.post("/api/auth/verify", json={"email": "a@example.com", "code": wrong})
        assert res.status_code == 401
    # Out of guesses: even the right code fails now.
    res = client.post("/api/auth/verify", json={"email": "a@example.com", "code": real})
    assert res.status_code == 401


def test_new_code_expires_old_one(client, outbox):
    client.post("/api/auth/request-code", json={"email": "a@example.com"})
    first = outbox["a@example.com"]
    client.post("/api/auth/request-code", json={"email": "a@example.com"})
    if outbox["a@example.com"] != first:
        res = client.post("/api/auth/verify", json={"email": "a@example.com", "code": first})
        assert res.status_code == 401


def test_rate_limit_per_email(client, outbox):
    for _ in range(3):
        assert (
            client.post("/api/auth/request-code", json={"email": "a@example.com"}).status_code
            == 200
        )
    assert client.post("/api/auth/request-code", json={"email": "a@example.com"}).status_code == 429


def test_signing_in_starts_the_address_count_over(client, outbox):
    # Debugging sign-in on 2026-12-03 locked Grant out for a day: successful sign-ins counted
    # against the limit too.
    for _ in range(3):
        client.post("/api/auth/request-code", json={"email": "a@example.com"})
    body = {"email": "a@example.com", "code": outbox["a@example.com"]}
    assert client.post("/api/auth/verify", json=body).status_code == 200
    assert client.post("/api/auth/request-code", json={"email": "a@example.com"}).status_code == 200


def test_unused_codes_still_count_after_a_sign_in(client, outbox):
    client.post("/api/auth/request-code", json={"email": "a@example.com"})
    body = {"email": "a@example.com", "code": outbox["a@example.com"]}
    assert client.post("/api/auth/verify", json=body).status_code == 200
    for _ in range(3):
        client.post("/api/auth/request-code", json={"email": "a@example.com"})
    res = client.post("/api/auth/request-code", json={"email": "a@example.com"})
    assert res.status_code == 429
    assert res.json()["detail"] == "Too many codes requested. Wait 15 minutes and try again."


def test_daily_limit_says_tomorrow(client, outbox, monkeypatch):
    monkeypatch.setattr(auth, "LIMIT_EMAIL_15_MIN", 100)
    for _ in range(auth.LIMIT_EMAIL_DAY):
        client.post("/api/auth/request-code", json={"email": "a@example.com"})
    res = client.post("/api/auth/request-code", json={"email": "a@example.com"})
    assert res.status_code == 429
    assert "tomorrow" in res.json()["detail"]


def test_bad_email_rejected(client):
    assert client.post("/api/auth/request-code", json={"email": "nope"}).status_code == 422


def test_requires_token(client):
    assert client.get("/api/me").status_code == 401
    assert client.get("/api/me", headers={"Authorization": "Bearer junk"}).status_code == 401


def test_change_unit(client, signed_in):
    headers = signed_in()
    assert client.patch("/api/me", json={"unit": "kg"}, headers=headers).json()["unit"] == "kg"
    assert client.patch("/api/me", json={"unit": "stone"}, headers=headers).status_code == 422


def test_default_log_mode(client, signed_in):
    headers = signed_in()
    assert client.get("/api/me", headers=headers).json()["log_mode"] == "quick"

    me = client.patch("/api/me", json={"log_mode": "sets"}, headers=headers).json()
    assert (me["log_mode"], me["unit"]) == ("sets", "lb")  # unit untouched

    me = client.patch("/api/me", json={"unit": "kg"}, headers=headers).json()
    assert (me["log_mode"], me["unit"]) == ("sets", "kg")  # mode untouched
    assert client.patch("/api/me", json={"log_mode": "fast"}, headers=headers).status_code == 422


def test_body_shape(client, signed_in):
    """The body map's figure: broader shoulders by default, wider hips on request, nothing else."""
    headers = signed_in()
    assert client.get("/api/me", headers=headers).json()["body_shape"] == "shoulders"

    me = client.patch("/api/me", json={"body_shape": "hips"}, headers=headers).json()
    assert (me["body_shape"], me["log_mode"], me["unit"]) == ("hips", "quick", "lb")
    assert client.get("/api/me", headers=headers).json()["body_shape"] == "hips"

    me = client.patch("/api/me", json={"unit": "kg"}, headers=headers).json()
    assert me["body_shape"] == "hips"  # other settings leave it alone
    for bad in ("other", "", "Hips", "male"):
        res = client.patch("/api/me", json={"body_shape": bad}, headers=headers)
        assert res.status_code == 422, bad


def test_bar(client, signed_in):
    """The plate calculator's barbell: standard by default, kept when the unit changes."""
    headers = signed_in()
    assert client.get("/api/me", headers=headers).json()["bar"] == "standard"

    me = client.patch("/api/me", json={"bar": "light"}, headers=headers).json()
    assert (me["bar"], me["unit"]) == ("light", "lb")
    me = client.patch("/api/me", json={"unit": "kg"}, headers=headers).json()
    assert me["bar"] == "light"  # a name, not a weight, so it survives the unit switch
    assert client.get("/api/me", headers=headers).json()["bar"] == "light"
    for bad in ("olympic", "", "Light", "45", 45):
        res = client.patch("/api/me", json={"bar": bad}, headers=headers)
        assert res.status_code == 422, bad


def test_rest_interval(client, signed_in):
    """The rest timer's interval: 2:00 by default, saved on the account, 15 s to 15 min."""
    headers = signed_in()
    assert client.get("/api/me", headers=headers).json()["rest_seconds"] == 120

    me = client.patch("/api/me", json={"rest_seconds": 90}, headers=headers).json()
    assert (me["rest_seconds"], me["log_mode"]) == (90, "quick")  # other settings untouched
    assert client.get("/api/me", headers=headers).json()["rest_seconds"] == 90

    for bad in (0, 14, 901, "two minutes"):
        res = client.patch("/api/me", json={"rest_seconds": bad}, headers=headers)
        assert res.status_code == 422, bad
    assert client.get("/api/me", headers=headers).json()["rest_seconds"] == 90


def test_code_email_has_no_reply_to_but_names_support():
    """No Reply-To on code emails (it looked like the trigger for Gmail's Updates tab, which
    doesn't notify); the support address is still in the text."""
    from app.email import code_email

    msg = code_email("lifter@example.com", "123456", 10)
    assert "reply_to" not in msg
    assert msg["to"] == ["lifter@example.com"]
    assert "123456" in msg["subject"] and "support@pumpmap.app" in msg["text"]
    assert "Reply to this email" not in msg["text"]


def test_dev_code_file_only_in_dev(tmp_path, monkeypatch):
    """The Playwright tests read codes from DEV_CODE_DIR; any other ENV never writes one."""
    from app.config import get_settings
    from app.email import EmailError, send_code

    monkeypatch.setenv("DEV_CODE_DIR", str(tmp_path))
    monkeypatch.setenv("ENV", "dev")
    get_settings.cache_clear()
    send_code("e2e@example.com", "123456", 10, key="k")
    assert (tmp_path / "e2e@example.com.txt").read_text() == "123456"

    monkeypatch.setenv("ENV", "production")
    get_settings.cache_clear()
    (tmp_path / "e2e@example.com.txt").unlink()
    try:
        send_code("e2e@example.com", "654321", 10, key="k")
    except EmailError:
        pass
    assert not (tmp_path / "e2e@example.com.txt").exists()
    monkeypatch.undo()
    get_settings.cache_clear()
