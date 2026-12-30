import hashlib
import json
from datetime import UTC, datetime, timedelta
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, HTTPException, Query, Request, Response, status
from pydantic import AwareDatetime
from sqlalchemy import and_, delete, func, literal, or_, select
from sqlalchemy.dialects.postgresql import aggregate_order_by, distinct_on
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import selectinload

from app import plans
from app.auth import DB, CurrentUser
from app.models import DemoRequest, Exercise, LogEntry, LogSet, User, Workout
from app.routers.demos import flag_for
from app.schemas import (
    AMOUNT_FIELD,
    CARDIO,
    MAX_SETS,
    ExerciseDetailOut,
    ExerciseIn,
    ExerciseListOut,
    ExerciseOut,
    ExerciseUpdate,
    LogIn,
    LogNeighbors,
    LogOut,
    LogUpdate,
    LogWithExercise,
    MyExercisesOut,
    RecentExercise,
    SetIn,
    check_load,
)
from app.steps import steps_for

router = APIRouter(prefix="/api", tags=["exercises"])


@router.get("/exercises", response_model=list[ExerciseListOut])
def list_exercises(user: CurrentUser, db: DB) -> Response:
    """Kept for app builds from before the catalog split (the update prompt lets an old build
    run for a while); the app now asks GET /api/exercises/mine and GET /api/catalog/{version}.

    The catalog (minus retired exercises) plus this user's own custom ones, each with how many
    times this user logged it (Your exercises and search ranking). The app searches and groups
    them on the device. One query.

    Built in one pass: plain rows from the selected columns, serialized once, with no Pydantic
    model per row (validating ~730 rows twice was most of this route's time, docs/PERFORMANCE.md).
    The columns are already constrained by the table's checks; ExerciseListOut stays the
    documented shape and tests/test_exercise_list.py pins the two together."""
    counts = (
        select(LogEntry.exercise_id, func.count().label("n"))
        .where(LogEntry.user_id == user.id)
        .group_by(LogEntry.exercise_id)
        .subquery()
    )
    rows = db.execute(
        select(
            Exercise.id,
            Exercise.name,
            Exercise.equipment,
            Exercise.muscle_group,
            Exercise.user_id.is_not(None),
            Exercise.retired_at.is_not(None),
            Exercise.body_weight_pct,
            Exercise.assisted,
            Exercise.measure,
            Exercise.primary_muscles,
            Exercise.secondary_muscles,
            Exercise.imported,
            func.coalesce(counts.c.n, 0),
        )
        .outerjoin(counts, counts.c.exercise_id == Exercise.id)
        .where(
            or_(
                and_(Exercise.user_id.is_(None), Exercise.retired_at.is_(None)),
                Exercise.user_id == user.id,
            )
        )
        .order_by(func.lower(Exercise.name), Exercise.id)
    )
    body = [dict(zip(LIST_FIELDS, row, strict=True)) for row in rows]
    return Response(_json(body), media_type="application/json")


# The order of the columns list_exercises selects: ExerciseListOut's fields.
LIST_FIELDS = tuple(ExerciseListOut.model_fields)
# The same without `logged`: a catalog row, the same for everyone.
CATALOG_FIELDS = tuple(ExerciseOut.model_fields)

# The catalog's columns, in CATALOG_FIELDS order.
_CATALOG_COLUMNS = (
    Exercise.id,
    Exercise.name,
    Exercise.equipment,
    Exercise.muscle_group,
    Exercise.user_id.is_not(None),
    Exercise.retired_at.is_not(None),
    Exercise.body_weight_pct,
    Exercise.assisted,
    Exercise.measure,
    Exercise.primary_muscles,
    Exercise.secondary_muscles,
    Exercise.imported,
)
_IN_CATALOG = and_(Exercise.user_id.is_(None), Exercise.retired_at.is_(None))


def catalog_version(db: DB) -> str:
    """A fingerprint of what GET /api/catalog/{version} would send: the rows and the fields they
    have. Any change to the catalog (a sync, a rename, a retired exercise, a new field) gives a
    new version, so a new URL; nothing at the edge ever needs purging. Computed in Postgres from
    the rows themselves (~1 ms for 727), so no script that edits the catalog has to remember to
    bump it."""
    row_text = func.concat_ws("|", *_CATALOG_COLUMNS)
    digest = db.scalar(
        select(
            func.md5(func.string_agg(row_text, aggregate_order_by(literal("\n"), Exercise.id)))
        ).where(_IN_CATALOG)
    )
    shape = ",".join(CATALOG_FIELDS)
    return hashlib.sha256(f"{shape}\n{digest}".encode()).hexdigest()[:16]


def _json(body) -> bytes:
    return json.dumps(body, ensure_ascii=False, separators=(",", ":")).encode()


# How far back Favorites looks (Grant, 2026-12-30), so an old routine or a big import doesn't
# outrank what someone does now.
FAVORITE_DAYS = 90


@router.get("/exercises/mine", response_model=MyExercisesOut)
def my_exercises(
    user: CurrentUser,
    db: DB,
    utc_offset: Annotated[int, Query(ge=-14 * 60, le=14 * 60)] = 0,
) -> Response:
    """What the exercise list needs that's this user's own: the catalog version to fetch from
    GET /api/catalog/{version} (the same for everyone, cached at the edge), this user's custom
    exercises (with `logged`) and how many entries they logged per catalog exercise. Small and
    never cached at the edge.

    `days` ranks Favorites: on how many of the last 90 days each exercise was logged, today
    included. Days are the phone's (`utc_offset`, minutes ahead of UTC), or an evening workout in
    California would count as two."""
    offset = timedelta(minutes=utc_offset)
    local_today = (datetime.now(UTC) + offset).replace(hour=0, minute=0, second=0, microsecond=0)
    since = local_today - timedelta(days=FAVORITE_DAYS - 1) - offset
    local_day = func.date(func.timezone("UTC", LogEntry.performed_at) + offset)
    counts: dict[int, int] = {}
    days: dict[str, int] = {}
    for exercise_id, entries, recent_days in db.execute(
        select(
            LogEntry.exercise_id,
            func.count(),
            func.count(local_day.distinct()).filter(LogEntry.performed_at >= since),
        )
        .where(LogEntry.user_id == user.id)
        .group_by(LogEntry.exercise_id)
    ):
        counts[exercise_id] = entries
        if recent_days:
            days[str(exercise_id)] = recent_days
    custom = [
        {**dict(zip(CATALOG_FIELDS, row, strict=True)), "logged": counts.pop(row[0], 0)}
        for row in db.execute(
            select(*_CATALOG_COLUMNS)
            .where(Exercise.user_id == user.id)
            .order_by(func.lower(Exercise.name), Exercise.id)
        )
    ]
    # Left in counts: catalog exercises (retired ones too; the app only shows what's listed).
    logged = {str(exercise_id): n for exercise_id, n in counts.items()}
    return Response(
        _json({"catalog": catalog_version(db), "custom": custom, "logged": logged, "days": days}),
        media_type="application/json",
    )


# A year: the URL changes whenever the content does, so a copy never goes stale.
CATALOG_CACHE = "public, max-age=31536000, s-maxage=31536000, immutable"


@router.get("/catalog/{version}", response_model=list[ExerciseOut])
def catalog(version: str, request: Request, db: DB) -> Response:
    """The shared exercise catalog (minus retired exercises), the same for everyone, so no
    sign-in: Cloudflare keeps a copy per version (cloudflare/edge/worker.js) and the app's
    service worker keeps it offline. ETag is the version, so a conditional request gets a 304.

    An old version (an app that asked just before a sync) redirects to the current one, uncached,
    rather than send the new rows under the old URL."""
    current = catalog_version(db)
    if version != current:
        return Response(
            status_code=status.HTTP_307_TEMPORARY_REDIRECT,
            headers={"Location": f"/api/catalog/{current}", "Cache-Control": "no-store"},
        )
    headers = {"ETag": f'"{current}"', "Cache-Control": CATALOG_CACHE}
    if current in request.headers.get("if-none-match", ""):
        return Response(status_code=status.HTTP_304_NOT_MODIFIED, headers=headers)
    rows = db.execute(
        select(*_CATALOG_COLUMNS)
        .where(_IN_CATALOG)
        .order_by(func.lower(Exercise.name), Exercise.id)
    )
    body = [dict(zip(CATALOG_FIELDS, row, strict=True)) for row in rows]
    return Response(_json(body), media_type="application/json", headers=headers)


def _name_taken(db: DB, user: User, name: str, except_id: int | None = None) -> bool:
    query = select(Exercise.id).where(
        Exercise.user_id == user.id, func.lower(Exercise.name) == name.lower()
    )
    if except_id is not None:
        query = query.where(Exercise.id != except_id)
    return db.scalar(query) is not None


@router.post("/exercises", status_code=status.HTTP_201_CREATED)
def create_exercise(body: ExerciseIn, user: CurrentUser, db: DB) -> ExerciseOut:
    """A custom exercise only this user sees. It may share a name with a catalog exercise."""
    limit = plans.custom_exercise_limit(user)
    if limit is not None:
        count = db.scalar(select(func.count()).where(plans.counted_customs(user)))
        if count >= limit:
            raise plans.needs_pro(f"Free includes {limit} custom exercises. Go Pro for unlimited.")
    if _name_taken(db, user, body.name):
        raise HTTPException(
            status.HTTP_409_CONFLICT, f"You already have an exercise called {body.name}."
        )
    exercise = Exercise(user_id=user.id, **body.model_dump())
    db.add(exercise)
    db.commit()
    db.refresh(exercise)
    return ExerciseOut.model_validate(exercise)


def _own_custom_or_404(db: DB, user: User, exercise_id: int) -> Exercise:
    exercise = db.get(Exercise, exercise_id)
    if exercise is None or exercise.user_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No such custom exercise")
    return exercise


@router.patch("/exercises/{exercise_id}")
def update_exercise(
    exercise_id: int, body: ExerciseUpdate, user: CurrentUser, db: DB
) -> ExerciseOut:
    exercise = _own_custom_or_404(db, user, exercise_id)
    limit = plans.custom_exercise_limit(user)
    if limit is not None and exercise.from_app is None:
        # Over the limit (Pro lapsed): the oldest ones stay editable, the rest are read-only.
        editable = db.scalars(
            select(Exercise.id)
            .where(plans.counted_customs(user))
            .order_by(Exercise.id)
            .limit(limit)
        ).all()
        if exercise.id not in editable:
            raise plans.needs_pro(
                f"Free can edit {limit} custom exercises. Go Pro to edit this one, or delete it."
            )
    changes = body.model_dump(exclude_unset=True)
    # body_weight_pct may be null (back to weights); nothing else may.
    if any(v is None for k, v in changes.items() if k != "body_weight_pct"):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Fields can't be empty")
    if "body_weight_pct" in changes and changes["body_weight_pct"] is None:
        changes.setdefault("assisted", False)
    muscle = changes.get("muscle_group", exercise.muscle_group)
    if muscle == CARDIO:
        changes.setdefault("measure", "time")
    elif exercise.muscle_group == CARDIO:
        changes.setdefault("measure", "reps")  # leaving cardio: back to reps unless sent
    problem = check_load(
        muscle,
        changes.get("body_weight_pct", exercise.body_weight_pct),
        changes.get("assisted", exercise.assisted),
        changes.get("measure", exercise.measure),
    )
    if problem:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, problem)
    if "name" in changes and _name_taken(db, user, changes["name"], except_id=exercise.id):
        raise HTTPException(
            status.HTTP_409_CONFLICT, f"You already have an exercise called {changes['name']}."
        )
    if entry_kind(muscle, changes.get("measure", exercise.measure)) != entry_kind(
        exercise.muscle_group, exercise.measure
    ):
        # Its entries are all one kind (time, reps, a hold or a carry); switching would strand them.
        if db.scalar(select(LogEntry.id).where(LogEntry.exercise_id == exercise.id).limit(1)):
            raise HTTPException(
                status.HTTP_409_CONFLICT,
                "This exercise has logs, so it can't change what it logs"
                " (cardio time, reps, a hold or a distance).",
            )
    for key, value in changes.items():
        setattr(exercise, key, value)
    db.commit()
    return ExerciseOut.model_validate(exercise)


@router.delete("/exercises/{exercise_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_exercise(exercise_id: int, user: CurrentUser, db: DB) -> None:
    """Deletes a custom exercise and every entry logged against it."""
    exercise = _own_custom_or_404(db, user, exercise_id)
    db.execute(delete(LogEntry).where(LogEntry.exercise_id == exercise.id))
    db.delete(exercise)
    db.commit()


@router.get("/exercises/recent")
def recent_exercises(user: CurrentUser, db: DB, limit: int = 8) -> list[RecentExercise]:
    """Exercises this user logged most recently, each with its latest entry.

    Home asks for a handful, its "View all" screen for everything: one row per exercise, so the
    list is only ever as long as the number of exercises someone has tried."""
    latest = (
        select(LogEntry.id)
        .ext(distinct_on(LogEntry.exercise_id))
        .where(LogEntry.user_id == user.id)
        .order_by(LogEntry.exercise_id, LogEntry.performed_at.desc(), LogEntry.id.desc())
        .subquery()
    )
    entries = db.scalars(
        select(LogEntry)
        .where(LogEntry.id.in_(select(latest.c.id)))
        .options(selectinload(LogEntry.exercise))
        .order_by(LogEntry.performed_at.desc())
        .limit(min(max(limit, 1), 1000))
    )
    return [
        RecentExercise(
            exercise=ExerciseOut.model_validate(e.exercise), last=LogOut.model_validate(e)
        )
        for e in entries
    ]


def _exercise_or_404(db: DB, user: User, exercise_id: int) -> Exercise:
    """A catalog exercise (retired ones too, so old history still opens) or the user's own
    custom one. Someone else's custom exercise is a 404, the same as one that doesn't exist."""
    exercise = db.get(Exercise, exercise_id)
    if exercise is None or (exercise.user_id is not None and exercise.user_id != user.id):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No such exercise")
    return exercise


@router.get("/exercises/{exercise_id}")
def get_exercise(exercise_id: int, user: CurrentUser, db: DB) -> ExerciseDetailOut:
    exercise = _exercise_or_404(db, user, exercise_id)
    out = ExerciseDetailOut.model_validate(exercise)
    out.steps = steps_for(exercise.name, custom=exercise.user_id is not None)
    if user.beta and exercise.user_id is None:
        out.demo_flag = flag_for(db, user, exercise.id)
    if exercise.user_id is None:
        out.demo_requested = db.get(DemoRequest, (user.id, exercise.id)) is not None
    return out


@router.get("/exercises/{exercise_id}/logs")
def list_logs(exercise_id: int, user: CurrentUser, db: DB) -> list[LogOut]:
    """Every entry for this exercise, newest first (history list and progress chart)."""
    _exercise_or_404(db, user, exercise_id)
    rows = db.scalars(
        select(LogEntry)
        .where(LogEntry.user_id == user.id, LogEntry.exercise_id == exercise_id)
        .order_by(LogEntry.performed_at.desc(), LogEntry.id.desc())
    )
    return [LogOut.model_validate(r) for r in rows]


def _set_details(db: DB, entry: LogEntry, sets: list[SetIn]) -> None:
    """Makes `entry` a per-set entry: replaces its sets and refreshes the summary columns
    (the heaviest working set's weight and amount, and the number of sets, warm-ups included).
    For reps, the first of equally heavy sets; for a hold or carry, the longest of them. Warm-ups
    only count for the summary if every set is one."""
    if entry.set_details:
        entry.set_details.clear()
        db.flush()  # delete the old sets first, so positions can be reused
    entry.set_details = log_sets(sets)
    summarize(entry)


def log_sets(sets: list[SetIn], after: int = 0, client_id: UUID | None = None) -> list[LogSet]:
    """Rows for these sets, numbered on from set `after`."""
    return [
        LogSet(
            position=i,
            weight=s.weight,
            reps=s.reps,
            seconds=s.seconds,
            distance=s.distance,
            kind=s.kind,
            rpe=s.rpe,
            note=s.note,
            client_id=client_id,
        )
        for i, s in enumerate(sets, start=after + 1)
    ]


def summarize(entry: LogEntry) -> None:
    sets = entry.set_details
    working = [s for s in sets if s.kind != "warmup"] or sets
    if sets[0].reps is not None:
        top = max(working, key=lambda s: s.weight)  # max() keeps the first of equal weights
    else:
        top = max(working, key=lambda s: (s.weight, s.seconds or 0, s.distance or 0))
    entry.weight, entry.sets = top.weight, len(sets)
    entry.reps, entry.seconds, entry.distance = top.reps, top.seconds, top.distance


def _quick(entry: LogEntry, fields: dict) -> None:
    """Sets a quick entry's columns. The amount sent (reps, seconds or distance) replaces
    whichever one the entry had."""
    if any(f in fields for f in AMOUNT_FIELD.values()):
        entry.reps = entry.seconds = entry.distance = None
    for field in ("weight", "sets", *AMOUNT_FIELD.values()):
        if field in fields:
            setattr(entry, field, fields[field])


def _superset_round(
    db: DB, user: User, exercise_id: int, body: LogIn
) -> tuple[LogEntry, bool] | None:
    """Adds a round's sets to this exercise's entry for the superset, or starts that entry, and
    says whether anything was added (not for a retry). One entry per exercise, rather than one
    per round, keeps history, "last time" and records comparing whole exercises (Grant,
    2026-12-22). None when the run was deleted: it's logged as an ordinary entry then.

    A round in another unit, or past the most sets an entry holds, starts another entry."""
    # Locked, so rounds and retries arriving together take turns.
    workout = db.scalar(select(Workout).where(Workout.id == body.workout_id).with_for_update())
    saved = db.scalar(
        select(LogEntry)
        .join(LogSet, LogSet.log_entry_id == LogEntry.id)
        .where(LogEntry.user_id == user.id, LogSet.client_id == body.client_id)
        .limit(1)
    )
    if saved is not None:
        return saved, False
    if workout is None:
        return None
    if workout.user_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No such workout")
    exercise = _exercise_or_404(db, user, exercise_id)
    _check_kind(exercise, body.measure)
    unit = body.unit or user.unit
    entry = db.scalar(
        select(LogEntry)
        .where(
            LogEntry.workout_id == workout.id,
            LogEntry.exercise_id == exercise_id,
            LogEntry.superset == body.superset,
            LogEntry.unit == unit,
            LogEntry.sets <= MAX_SETS - len(body.set_details),
        )
        .order_by(LogEntry.id.desc())
        .limit(1)
    )
    if entry is None:
        entry = LogEntry(
            user_id=user.id,
            exercise_id=exercise_id,
            unit=unit,
            workout_id=workout.id,
            superset=body.superset,
        )
        if body.performed_at is not None:
            entry.performed_at = body.performed_at
        db.add(entry)
    else:
        if not entry.set_details:  # edited into a quick entry since: write its sets out again
            entry.set_details = [
                LogSet(
                    position=i,
                    weight=entry.weight,
                    reps=entry.reps,
                    seconds=entry.seconds,
                    distance=entry.distance,
                )
                for i in range(1, entry.sets + 1)
            ]
        # An entry's time is when it was finished, as when all its sets are logged at once.
        entry.performed_at = max(entry.performed_at, body.performed_at or datetime.now(UTC))
    entry.set_details.extend(
        log_sets(body.set_details, after=len(entry.set_details), client_id=body.client_id)
    )
    summarize(entry)
    db.commit()
    db.refresh(entry)
    return entry, True


@router.post("/exercises/{exercise_id}/logs", status_code=status.HTTP_201_CREATED)
def add_log(exercise_id: int, body: LogIn, user: CurrentUser, db: DB, response: Response) -> LogOut:
    """Logs either a quick entry (weight x reps x sets) or a per-set one (set_details).

    With a client_id already used by this user, nothing is added: the saved entry comes back
    with 200, so the app's offline queue can retry a request whose reply it never got.
    """
    if body.client_id is not None and (saved := _by_client_id(db, user, body.client_id)):
        response.status_code = status.HTTP_200_OK
        return LogOut.model_validate(saved)
    if body.superset is not None and (grown := _superset_round(db, user, exercise_id, body)):
        entry, added = grown
        if not added:
            response.status_code = status.HTTP_200_OK
        return LogOut.model_validate(entry)
    exercise = _exercise_or_404(db, user, exercise_id)
    _check_kind(exercise, body.measure)
    workout_id = body.workout_id
    if workout_id is not None:
        # A run deleted while its exercise was open (or with a log waiting offline): log it as an
        # ordinary entry rather than lose it. Someone else's run is still a 404.
        workout = db.get(Workout, workout_id)
        if workout is None:
            workout_id = None
        elif workout.user_id != user.id:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "No such workout")
    entry = LogEntry(
        user_id=user.id,
        exercise_id=exercise_id,
        unit=body.unit or user.unit,
        client_id=body.client_id,
        workout_id=workout_id,
    )
    if body.duration_seconds is not None:
        entry.duration_seconds = body.duration_seconds
        entry.cardio_distance = body.cardio_distance
    elif body.set_details is not None:
        _set_details(db, entry, body.set_details)
    else:
        _quick(entry, body.model_dump(include={"weight", "sets", *AMOUNT_FIELD.values()}))
    if body.performed_at is not None:
        entry.performed_at = body.performed_at
    db.add(entry)
    try:
        db.commit()
    except IntegrityError:
        # The same retry arrived twice at once and the other one saved first.
        db.rollback()
        saved = _by_client_id(db, user, body.client_id) if body.client_id else None
        if saved is None:
            raise
        response.status_code = status.HTTP_200_OK
        return LogOut.model_validate(saved)
    db.refresh(entry)
    return LogOut.model_validate(entry)


def entry_kind(muscle_group: str, measure: str) -> str:
    """What an exercise's entries hold: cardio (one total time), reps, time (holds) or distance."""
    return "cardio" if muscle_group == CARDIO else measure


def _check_kind(exercise: Exercise, sent: str) -> None:
    """Cardio exercises log a total time; everything else logs weight x sets and the amount its
    measure counts: reps, seconds (a hold) or distance (a carry)."""
    wanted = entry_kind(exercise.muscle_group, exercise.measure)
    if wanted == sent:
        return
    if wanted == "cardio":
        detail = "Cardio logs time: send duration_seconds"
    elif sent == "cardio":
        detail = "Only cardio exercises log a total time"
    else:
        detail = f"{exercise.name} logs {AMOUNT_FIELD[wanted]}, not {AMOUNT_FIELD[sent]}"
    raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, detail)


def _by_client_id(db: DB, user: User, client_id: UUID) -> LogEntry | None:
    return db.scalar(
        select(LogEntry).where(LogEntry.user_id == user.id, LogEntry.client_id == client_id)
    )


MAX_RANGE = timedelta(days=62)


@router.get("/logs")
def logs_in_range(
    start: AwareDatetime, end: AwareDatetime, user: CurrentUser, db: DB
) -> list[LogWithExercise]:
    """This user's entries with start <= performed_at < end, oldest first, each with its exercise.

    The app sends the start and end of a day in the user's own time zone (the server doesn't
    know it), so "Friday" means their Friday.
    """
    if end <= start:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "end must be after start")
    if end - start > MAX_RANGE:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Range is too long")
    rows = db.scalars(
        select(LogEntry)
        .where(
            LogEntry.user_id == user.id,
            LogEntry.performed_at >= start,
            LogEntry.performed_at < end,
        )
        .options(selectinload(LogEntry.exercise))
        .order_by(LogEntry.performed_at, LogEntry.id)
    )
    return [LogWithExercise.model_validate(r) for r in rows]


@router.get("/logs/neighbors")
def log_neighbors(
    start: AwareDatetime, end: AwareDatetime, user: CurrentUser, db: DB
) -> LogNeighbors:
    """When the nearest entries around a day were logged: the last one before `start` and the
    first one at or after `end`, or null. The app turns them into local days, so its day arrows
    skip days with nothing logged."""
    if end <= start:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "end must be after start")
    mine = LogEntry.user_id == user.id
    previous = db.scalar(
        select(func.max(LogEntry.performed_at)).where(mine, LogEntry.performed_at < start)
    )
    following = db.scalar(
        select(func.min(LogEntry.performed_at)).where(mine, LogEntry.performed_at >= end)
    )
    return LogNeighbors(previous=previous, next=following)


@router.patch("/logs/{log_id}")
def update_log(log_id: int, body: LogUpdate, user: CurrentUser, db: DB) -> LogOut:
    """Fixes a typo or moves an entry to another date. Only the fields sent change.

    set_details replaces every set; weight/reps/sets (without set_details) turn a per-set entry
    back into a quick one.
    """
    entry = db.scalar(select(LogEntry).where(LogEntry.id == log_id, LogEntry.user_id == user.id))
    if entry is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No such log entry")
    changes = body.model_dump(exclude_unset=True)
    for field, value in changes.items():
        if value is None and field != "cardio_distance":  # the one optional field
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, f"{field} can't be empty")
    amounts = set(AMOUNT_FIELD.values()) & changes.keys()
    quick_fields = {"weight", "sets", *amounts} & changes.keys()
    if "duration_seconds" in changes or changes.get("cardio_distance") is not None:
        _check_kind(entry.exercise, "cardio")
    elif "set_details" in changes:
        _check_kind(entry.exercise, body.set_details[0].measure)
    elif amounts:
        sent = next(m for m, f in AMOUNT_FIELD.items() if f in amounts)
        _check_kind(entry.exercise, sent)
    elif quick_fields and entry.duration_seconds is not None:
        _check_kind(entry.exercise, "reps")  # weight or sets on a cardio entry
    for field in ("duration_seconds", "cardio_distance"):
        if field in changes:
            setattr(entry, field, changes[field])
    if "set_details" in changes:
        _set_details(db, entry, body.set_details)
    elif quick_fields:
        if entry.set_details:
            entry.set_details.clear()
        _quick(entry, {k: changes[k] for k in quick_fields})
    for field in ("unit", "performed_at"):
        if field in changes:
            setattr(entry, field, changes[field])
    entry.edited_at = func.now()
    db.commit()
    db.refresh(entry)
    return LogOut.model_validate(entry)


@router.delete("/logs/{log_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_log(log_id: int, user: CurrentUser, db: DB) -> None:
    deleted = db.execute(
        delete(LogEntry).where(LogEntry.id == log_id, LogEntry.user_id == user.id)
    ).rowcount
    db.commit()
    if not deleted:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No such log entry")


@router.get("/stats")
def stats(user: CurrentUser, db: DB) -> dict:
    total, days = db.execute(
        select(func.count(), func.count(func.distinct(func.date(LogEntry.performed_at)))).where(
            LogEntry.user_id == user.id
        )
    ).one()
    return {"entries": total, "days": days}
