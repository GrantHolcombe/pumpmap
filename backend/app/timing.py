"""Per-request timing, for the speed work's before/after numbers (docs/PERFORMANCE.md).

Each request writes one JSON line to the `pumpmap.timing` logger: the route *template*
(`/api/workouts/{workout_id}`, never the real path, so no ids), method, status, total time,
time spent in the database and how many queries ran, the response size, and whether this was
the copy's first real request (after a cold start). No user, query string or body is ever logged.
CloudWatch Logs Insights reads the lines as fields; the queries are in docs/PERFORMANCE.md.

The same numbers go back in a `Server-Timing` header (app and db), so a load test can split
server time from network time without reading the logs.

It's plain ASGI middleware rather than `@app.middleware`, so the time covers the whole request
and the route is known once the router has matched it.
"""

import json
import logging
import time
from contextvars import ContextVar
from dataclasses import dataclass

from sqlalchemy import Engine, event

log = logging.getLogger("pumpmap.timing")


@dataclass
class _Db:
    ms: float = 0.0
    queries: int = 0


# Sync endpoints run in a worker thread with a copy of this context. The copy still points at
# the same _Db object, so what the worker adds is seen here afterwards.
_current: ContextVar[_Db | None] = ContextVar("pumpmap_db_timing", default=None)
_warm = False


def track_queries(engine: Engine) -> None:
    """Adds each query's execution time on this engine to the current request's total."""

    @event.listens_for(engine, "before_cursor_execute")
    def _start(conn, cursor, statement, parameters, context, executemany):
        conn.info.setdefault("pumpmap_query_start", []).append(time.perf_counter())

    @event.listens_for(engine, "after_cursor_execute")
    def _end(conn, cursor, statement, parameters, context, executemany):
        started = conn.info["pumpmap_query_start"].pop()
        db = _current.get()
        if db is not None:
            db.ms += (time.perf_counter() - started) * 1000
            db.queries += 1


class TimingMiddleware:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        # On Lambda the adapter's readiness check (/api/health) always comes first, so the flag
        # goes to the first real request: the one that pays for Neon's first connection.
        global _warm
        cold = False
        if scope["path"] != "/api/health":
            cold = not _warm
            _warm = True
        db = _Db()
        token = _current.set(db)
        started = time.perf_counter()
        status = 500
        size = 0
        finished = None

        async def timed_send(message):
            nonlocal status, size, finished
            if message["type"] == "http.response.start":
                status = message["status"]
                app_ms = (time.perf_counter() - started) * 1000
                headers = list(message.get("headers", []))
                headers.append(
                    (b"server-timing", f"app;dur={app_ms:.1f}, db;dur={db.ms:.1f}".encode())
                )
                message = {**message, "headers": headers}
            elif message["type"] == "http.response.body":
                size += len(message.get("body", b""))
                if not message.get("more_body", False):
                    # Stop the clock as the last byte goes out, not when this call returns: on
                    # Lambda the copy is frozen once the response is out, so anything later can
                    # include the idle time until the next request (seconds).
                    finished = time.perf_counter()
            await send(message)

        try:
            await self.app(scope, receive, timed_send)
        finally:
            _current.reset(token)
            # The router puts the matched route into the same scope dict.
            route = scope.get("route")
            log.info(
                json.dumps(
                    {
                        "type": "request",
                        "method": scope["method"],
                        "route": getattr(route, "path", "unmatched"),
                        "status": status,
                        "ms": round(((finished or time.perf_counter()) - started) * 1000, 1),
                        "db_ms": round(db.ms, 1),
                        "db_queries": db.queries,
                        "bytes": size,
                        "cold": cold,
                    }
                )
            )


def log_to_stdout() -> None:
    """Production: one bare JSON line per request on stdout, which Lambda sends to CloudWatch.
    The demo reports (app/routers/demos.py) go the same way."""
    if log.handlers:
        return
    handler = logging.StreamHandler()
    handler.setFormatter(logging.Formatter("%(message)s"))
    for logger in (log, logging.getLogger("pumpmap.demos")):
        logger.addHandler(handler)
        logger.setLevel(logging.INFO)
        logger.propagate = False
