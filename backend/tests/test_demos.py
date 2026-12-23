"""Demo reports (app/routers/demos.py): what the log line says, and what it must never say."""

import json
import logging

import pytest

REPORT = {
    "outcome": "no-3d",
    "webgl2": False,
    "os": "iOS",
    "os_version": "18.6",
    "browser": "Safari",
    "browser_version": "26.1",
    "build": "8797b14",
}


@pytest.fixture
def lines(caplog):
    caplog.set_level(logging.INFO, logger="pumpmap.demos")
    return lambda: [json.loads(r.getMessage()) for r in caplog.records if r.name == "pumpmap.demos"]


def test_a_report_is_one_line_without_who(client, signed_in, lines):
    h = signed_in("Private.Person@example.com")
    assert client.post("/api/demos/report", headers=h, json=REPORT).status_code == 204
    # Exactly these fields: no user, exercise, address or full browser string can slip in.
    assert lines() == [{"type": "demo", **REPORT}]


def test_unknown_versions_are_fine(client, signed_in, lines):
    h = signed_in("a@example.com")
    body = {**REPORT, "os": "Other", "os_version": None, "browser_version": None}
    assert client.post("/api/demos/report", headers=h, json=body).status_code == 204
    assert lines()[0]["os_version"] is None


@pytest.mark.parametrize(
    "bad",
    [
        {"outcome": "anything"},
        {"os": "Mozilla/5.0 (iPhone)"},
        {"os_version": "18.6; me@example.com"},
        {"build": 'x"}\n{"type": "request"'},
    ],
)
def test_free_text_is_refused(client, signed_in, lines, bad):
    h = signed_in("a@example.com")
    assert client.post("/api/demos/report", headers=h, json={**REPORT, **bad}).status_code == 422
    assert lines() == []


def test_signed_out_is_refused(client, lines):
    assert client.post("/api/demos/report", json=REPORT).status_code == 401
    assert lines() == []
