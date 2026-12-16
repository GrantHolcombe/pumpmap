"""Per-request timing lines (app/timing.py): what they say, and what they must never say."""

import json
import logging

import pytest


@pytest.fixture
def timing_lines(caplog):
    caplog.set_level(logging.INFO, logger="pumpmap.timing")

    def lines():
        return [json.loads(r.getMessage()) for r in caplog.records if r.name == "pumpmap.timing"]

    return lines


def test_a_line_per_request_with_route_template_and_db_time(client, signed_in, timing_lines):
    h = signed_in("Private.Person@example.com")
    exercise = client.get("/api/exercises", headers=h).json()[0]["id"]
    res = client.get(f"/api/exercises/{exercise}/logs?limit=5", headers=h)
    assert res.status_code == 200

    line = timing_lines()[-1]
    assert line["type"] == "request"
    assert line["method"] == "GET"
    # The template, not the real path: no ids or query strings in the logs.
    assert line["route"] == "/api/exercises/{exercise_id}/logs"
    assert line["status"] == 200
    assert line["db_queries"] >= 1
    assert 0 <= line["db_ms"] <= line["ms"]
    assert line["bytes"] == len(res.content)
    assert line["cold"] is False


def test_logs_never_carry_who_or_what(client, signed_in, timing_lines):
    """No email, token, id or body in any line, even for sign-in."""
    h = signed_in("Private.Person@example.com")
    client.get("/api/me", headers=h)
    token = h["Authorization"].split()[1]
    client.get("/api/me", headers=h)
    lines = timing_lines()
    assert len(lines) >= 4  # request-code, verify and two /api/me
    for line in lines:
        text = json.dumps(line).lower()
        assert "private.person" not in text
        assert token.lower() not in text
        # Exactly these fields, so no user id or path can slip in.
        assert set(line) == {
            "type",
            "method",
            "route",
            "status",
            "ms",
            "db_ms",
            "db_queries",
            "bytes",
            "cold",
        }


def test_unmatched_and_failed_requests_are_counted(client, timing_lines):
    assert client.get("/api/no-such-thing").status_code == 404
    assert timing_lines()[-1]["route"] == "unmatched"
    assert timing_lines()[-1]["status"] == 404

    assert client.get("/api/me").status_code == 401
    assert timing_lines()[-1]["route"] == "/api/me"
    assert timing_lines()[-1]["status"] == 401


def test_server_timing_header(client, signed_in):
    h = signed_in()
    header = client.get("/api/exercises", headers=h).headers["server-timing"]
    app_part, db_part = header.split(", ")
    assert app_part.startswith("app;dur=")
    assert db_part.startswith("db;dur=")
    assert float(db_part.split("=")[1]) > 0


def test_health_does_no_database_work(client, timing_lines):
    client.get("/api/health")
    line = timing_lines()[-1]
    assert line["route"] == "/api/health"
    assert line["db_queries"] == 0


def test_time_stops_when_the_response_is_sent(caplog):
    """On Lambda the copy is frozen right after the response, and whatever runs after it resumes
    at the next request. Work after the last byte (here, a pause) must not count."""
    import asyncio

    from app.timing import TimingMiddleware

    async def slow_to_return(scope, receive, send):
        await send({"type": "http.response.start", "status": 200, "headers": []})
        await send({"type": "http.response.body", "body": b"ok"})
        await asyncio.sleep(0.3)

    caplog.set_level(logging.INFO, logger="pumpmap.timing")

    async def call():
        async def receive():
            return {"type": "http.request", "body": b""}

        async def send(message):
            pass

        scope = {"type": "http", "method": "GET", "path": "/x", "headers": []}
        await TimingMiddleware(slow_to_return)(scope, receive, send)

    asyncio.run(call())
    line = json.loads(caplog.records[-1].getMessage())
    assert line["bytes"] == 2
    assert line["ms"] < 300
