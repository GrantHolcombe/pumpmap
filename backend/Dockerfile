# The PumpMap API as one image that runs the same everywhere: on a laptop, in CI, and on
# AWS Lambda (through the Lambda Web Adapter, which turns Lambda events into plain HTTP
# requests to uvicorn). Off Lambda the adapter does nothing, so the image also runs unchanged on
# Fargate or Fly.io.
#
#   docker build -t pumpmap-api backend
#   docker run -p 8080:8080 -e DATABASE_URL=... -e JWT_SECRET=... pumpmap-api
#
# Built for ARM64 (Graviton) in CI. The same image runs the database migrations and the
# catalog sync during a deploy:
#   docker run ... pumpmap-api alembic upgrade head
#   docker run ... pumpmap-api python -m app.catalog --apply

# From Docker Hub, which GitHub's docs say doesn't limit public pulls on its runners. Amazon's mirror
# has the same image but limits data per address, which GitHub's runners share: it stopped two builds
# on 2026-12-28.
ARG PYTHON_IMAGE=python:3.14-slim

# --- build: install the dependencies into a virtualenv -------------------------------------
FROM ${PYTHON_IMAGE} AS build
# uv, pinned, installs exactly what uv.lock says: a new release on PyPI can't reach the image
# until a lock update (its own PR, tested by CI) brings it in.
COPY --from=ghcr.io/astral-sh/uv:0.13.13 /uv /bin/uv
ENV UV_PROJECT_ENVIRONMENT=/venv UV_PYTHON_DOWNLOADS=never UV_LINK_MODE=copy UV_NO_CACHE=1
# Unlike pip, uv doesn't compile packages unless told to, and then every new Lambda copy compiles them
# all before it can answer (docs/PERFORMANCE.md, "Cold starts"). checks.yml fails if any are missed.
ENV UV_COMPILE_BYTECODE=1
WORKDIR /build
COPY pyproject.toml uv.lock ./
# Only the runtime dependencies (not the dev extra, and not the app itself: the source is
# copied as plain files below so app/, migrations/ and catalog/ sit side by side). --frozen
# installs from uv.lock without resolving again.
RUN uv sync --frozen --no-install-project \
 && uv pip freeze --python /venv/bin/python > /venv/installed.txt

# --- runtime --------------------------------------------------------------------------------
FROM ${PYTHON_IMAGE}

# Lambda Web Adapter, pinned. Lambda runs anything in /opt/extensions as an extension.
COPY --from=public.ecr.aws/awsguru/aws-lambda-adapter:1.1.0 /lambda-adapter /opt/extensions/lambda-adapter

COPY --from=build /venv /venv
# The base image leaves out Python's own compiled files too.
RUN python -m compileall -q -j 0 /usr/local/lib/python3.*
WORKDIR /srv
COPY alembic.ini ./
COPY app ./app
COPY migrations ./migrations
COPY catalog ./catalog
RUN python -m compileall -q app migrations

RUN useradd --system --uid 10001 --no-create-home pumpmap
USER pumpmap

# ENV=production: the app refuses to start without a real JWT_SECRET (see app/main.py) and
# never prints sign-in codes. Local runs can pass -e ENV=dev.
# /events is where the adapter posts anything that isn't a web request (app/routers/events.py).
ENV PATH=/venv/bin:$PATH \
    PYTHONPATH=/srv \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    ENV=production \
    PORT=8080 \
    AWS_LWA_READINESS_CHECK_PATH=/api/health \
    AWS_LWA_READINESS_CHECK_HEALTHY_STATUS=200-299 \
    AWS_LWA_PASS_THROUGH_PATH=/events

EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8080/api/health')"

# --proxy-headers: behind Lambda/Cloudflare the TCP peer is the adapter, so the client address
# comes from the forwarding headers.
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8080", "--proxy-headers", "--forwarded-allow-ips", "*"]
