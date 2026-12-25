"""CORS (app/main.py): a frontend on another origin may use every method the API has."""

import json
import os
import subprocess
import sys
from pathlib import Path

CHECK = """
import json
from app.main import app
from fastapi.middleware.cors import CORSMiddleware

used = {m for ops in app.openapi()["paths"].values() for m in ops}
(cors,) = [m for m in app.user_middleware if m.cls is CORSMiddleware]
print(json.dumps([sorted(m.upper() for m in used), cors.kwargs["allow_methods"]]))
"""


def test_every_method_the_api_uses_is_allowed():
    # In its own process, since the settings are read when the app is imported.
    out = subprocess.run(
        [sys.executable, "-c", CHECK],
        cwd=Path(__file__).parent.parent,
        env={**os.environ, "CORS_ORIGINS": "https://app.example"},
        capture_output=True,
        text=True,
        check=True,
    ).stdout
    used, allowed = json.loads(out.splitlines()[-1])
    assert "PUT" in used
    assert set(used) <= set(allowed)
