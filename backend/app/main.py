import hmac

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.config import get_settings
from app.routers import (
    account,
    auth,
    billing,
    body_stats,
    demos,
    events,
    exercises,
    imports,
    passkeys,
    push,
    recap,
    shares,
    workouts,
)
from app.timing import TimingMiddleware, log_to_stdout

settings = get_settings()
if settings.env != "dev" and settings.jwt_secret == "dev-only-change-me":
    raise RuntimeError("Set JWT_SECRET outside dev")

app = FastAPI(title="PumpMap API", version="0.1.0")


@app.middleware("http")
async def require_origin_secret(request: Request, call_next):
    """With ORIGIN_SECRET set, only requests that came through Cloudflare (which adds the
    X-Origin-Verify header) get in. /api/health stays open for the Lambda Web Adapter's
    readiness check, which comes from inside the container, and /events for queue messages, which
    the adapter hands over without headers (each is signed or encrypted instead:
    app/routers/events.py)."""
    secret = get_settings().origin_secret
    if secret and request.url.path not in ("/api/health", "/events"):
        given = request.headers.get("x-origin-verify", "")
        if not hmac.compare_digest(given.encode(), secret.encode()):
            return JSONResponse({"detail": "Forbidden"}, status_code=403)
    return await call_next(request)


if settings.cors_origin_list:
    # Added after the origin check, so it wraps it: browsers still see CORS headers on a 403.
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
        allow_headers=["Authorization", "Content-Type"],
    )

# Added last, so it's outermost: its time covers the origin check and CORS too.
app.add_middleware(TimingMiddleware)
if settings.env == "production":
    log_to_stdout()

app.include_router(auth.router)
app.include_router(account.router)
app.include_router(billing.router)
app.include_router(passkeys.router)
app.include_router(body_stats.router)
app.include_router(exercises.router)
app.include_router(imports.router)
app.include_router(recap.router)
app.include_router(workouts.router)
app.include_router(shares.router)
app.include_router(push.router)
app.include_router(events.router)
app.include_router(demos.router)


@app.get("/api/health")
def health() -> dict:
    return {"ok": True}
