"""The database session has to be finished before the response goes out (app/auth.py, DB)."""

from fastapi.testclient import TestClient
from sqlalchemy import text

from app.db import get_engine
from app.main import app


def test_a_lost_connection_after_the_response_cannot_crash_the_request(signed_in):
    """Lambda freezes the copy once the response is out, and Neon drops a connection left in a
    transaction for five minutes. So drop any such connection the moment the response starts:
    there should be none, and the request should end cleanly."""
    h = signed_in()
    engine = get_engine()
    in_use, dropped = [], []

    async def freeze_after_response(scope, receive, send):
        async def send_then_drop(message):
            await send(message)
            if message["type"] == "http.response.start":
                in_use.append(engine.pool.checkedout())
                with engine.connect() as conn:
                    dropped.extend(
                        conn.scalars(
                            text(
                                "SELECT pg_terminate_backend(pid) FROM pg_stat_activity"
                                " WHERE datname = current_database()"
                                " AND state = 'idle in transaction'"
                                " AND pid <> pg_backend_pid()"
                            )
                        )
                    )

        await app(scope, receive, send_then_drop)

    # TestClient raises whatever the app raises, even after a complete response.
    res = TestClient(freeze_after_response).get("/api/exercises/mine", headers=h)
    assert res.status_code == 200
    assert in_use == [0]
    assert dropped == []
