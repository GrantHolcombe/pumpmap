"""The alert emails (infra/alerts.yaml) find errors by matching text in the logs. This runs the
real server and checks each pattern matches what it writes, so a change to the logging can't
quietly turn an alert off."""

import json
import re
import subprocess
import sys
from pathlib import Path

import pytest

BACKEND = Path(__file__).parent.parent
TEMPLATE = (BACKEND.parent / "infra" / "alerts.yaml").read_text(encoding="utf-8")

# Production's logging setup (app/main.py) and server (the Dockerfile), with routes that fail.
SERVER = """
import logging, sys, threading, time
import httpx, uvicorn
from fastapi import FastAPI, HTTPException
from app.timing import TimingMiddleware, log_to_stdout

app = FastAPI()
app.add_middleware(TimingMiddleware)
log_to_stdout()

@app.get("/crash")
def crash():
    raise RuntimeError("boom")

@app.get("/caught")
def caught():
    try:
        raise RuntimeError("boom")
    except RuntimeError:
        logging.getLogger("pumpmap.push").exception("couldn't deliver a rest alert")

@app.get("/refused")
def refused():
    raise HTTPException(502)

@app.get("/fine")
def fine():
    return {}

server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=0))
thread = threading.Thread(target=server.run, daemon=True)
thread.start()
deadline = time.time() + 20
while not server.started and time.time() < deadline:
    time.sleep(0.05)
port = server.servers[0].sockets[0].getsockname()[1]
httpx.get(f"http://127.0.0.1:{port}/{sys.argv[1]}")
server.should_exit = True
thread.join(10)
"""


def log_lines(path: str) -> list[str]:
    run = subprocess.run(
        [sys.executable, "-c", SERVER, path],
        cwd=BACKEND,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        timeout=60,
        check=True,
    )
    return run.stdout.splitlines()


def patterns() -> tuple[str, str]:
    """The crash phrase and the 5xx pattern, as CloudWatch gets them."""
    crash, server_error = re.findall(r"FilterPattern: '(.+)'", TEMPLATE)
    return crash.strip('"'), server_error


def is_server_error(line: str) -> bool:
    """What `{ $.type = "request" && $.status >= 500 }` means."""
    try:
        fields = json.loads(line)
    except ValueError:
        return False
    return fields.get("type") == "request" and fields.get("status", 0) >= 500


def test_the_5xx_pattern_is_the_one_checked_here():
    assert patterns()[1] == '{ $.type = "request" && $.status >= 500 }'


@pytest.mark.parametrize(
    ("path", "crash_alarm", "server_error_alarm"),
    [
        ("crash", True, True),
        ("caught", True, False),  # answered 200, but something went wrong
        ("refused", False, True),
        ("fine", False, False),
        ("missing", False, False),  # a 404 is not our error
    ],
)
def test_which_alarms_a_request_sets_off(path, crash_alarm, server_error_alarm):
    lines = log_lines(path)
    phrase = patterns()[0]
    assert any('"type": "request"' in line for line in lines)
    assert any(phrase in line for line in lines) is crash_alarm
    assert any(is_server_error(line) for line in lines) is server_error_alarm


def test_no_email_address_in_the_template():
    assert not re.search(r"[\w.+-]+@[\w-]+\.\w+", TEMPLATE)
