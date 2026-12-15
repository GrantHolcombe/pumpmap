from datetime import timedelta
from uuid import UUID

from fastapi import APIRouter, HTTPException, Response, status
from pydantic import AwareDatetime
from sqlalchemy import and_, delete, func, or_, select
from sqlalchemy.dialects.postgresql import distinct_on
from sqlalchemy.exc import IntegrityError

from app import plans
from app.auth import DB, CurrentUser
from app.models import Exercise, LogEntry, LogSet, User, Workout
from app.schemas import (
    CARDIO,
    ExerciseIn,
    ExerciseOut,
    ExerciseUpdate,
    LogIn,
    LogNeighbors,
    LogOut,
    LogUpdate,
    LogWithExercise,
    RecentExercise,
    SetIn,
    check_load,
)

router = APIRouter(prefix="/api", tags=["exercises"])


@router.get("/exercises")
def list_exercises(user: CurrentUser, db: DB) -> list[ExerciseOut]:
    """The catalog (minus retired exercises) plus this user's own custom ones. About 90 rows;
    the app searches them on the device."""
    rows = db.scalars(
        select(Exercise)
        .where(
            or_(
                and_(Exercise.user_id.is_(None), Exercise.retired_at.is_(None)),
                Exercise.user_id == user.id,
            )
        )
        .order_by(func.lower(Exercise.name), Exercise.id)
    )
    return [ExerciseOut.model_validate(e) for e in rows]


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
        count = db.scalar(select(func.count()).where(Exercise.user_id == user.id))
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
    if limit is not None:
        # Over the limit (Pro lapsed): the oldest ones stay editable, the rest are read-only.
        editable = db.scalars(
            select(Exercise.id)
            .where(Exercise.user_id == user.id)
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
    problem = check_load(
        changes.get("muscle_group", exercise.muscle_group),
        changes.get("body_weight_pct", exercise.body_weight_pct),
        changes.get("assisted", exercise.assisted),
    )
    if problem:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, problem)
    if "name" in changes and _name_taken(db, user, changes["name"], except_id=exercise.id):
        raise HTTPException(
            status.HTTP_409_CONFLICT, f"You already have an exercise called {changes['name']}."
        )
    if "muscle_group" in changes and (changes["muscle_group"] == CARDIO) != (
        exercise.muscle_group == CARDIO
    ):
        # Its entries are all one kind (time or weight x reps); switching would strand them.
        if db.scalar(select(LogEntry.id).where(LogEntry.exercise_id == exercise.id).limit(1)):
            raise HTTPException(
                status.HTTP_409_CONFLICT,
                "This exercise has logs, so it can't switch between cardio and lifting.",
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
    """Exercises this user logged most recently, each with its latest entry."""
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
        .order_by(LogEntry.performed_at.desc())
        .limit(min(max(limit, 1), 50))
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
def get_exercise(exercise_id: int, user: CurrentUser, db: DB) -> ExerciseOut:
    return ExerciseOut.model_validate(_exercise_or_404(db, user, exercise_id))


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
    (the heaviest working set's weight and reps, the first one if several tie, and the number
    of sets, warm-ups included). Warm-ups only count for the summary if every set is one."""
    if entry.set_details:
        entry.set_details.clear()
        db.flush()  # delete the old sets first, so positions can be reused
    entry.set_details = [
        LogSet(position=i, weight=s.weight, reps=s.reps, kind=s.kind, rpe=s.rpe, note=s.note)
        for i, s in enumerate(sets, start=1)
    ]
    working = [s for s in sets if s.kind != "warmup"] or sets
    top = max(working, key=lambda s: s.weight)  # max() keeps the first of equal weights
    entry.weight, entry.reps, entry.sets = top.weight, top.reps, len(sets)


@router.post("/exercises/{exercise_id}/logs", status_code=status.HTTP_201_CREATED)
def add_log(exercise_id: int, body: LogIn, user: CurrentUser, db: DB, response: Response) -> LogOut:
    """Logs either a quick entry (weight x reps x sets) or a per-set one (set_details).

    With a client_id already used by this user, nothing is added: the saved entry comes back
    with 200, so the app's offline queue can retry a request whose reply it never got.
    """
    if body.client_id is not None and (saved := _by_client_id(db, user, body.client_id)):
        response.status_code = status.HTTP_200_OK
        return LogOut.model_validate(saved)
    exercise = _exercise_or_404(db, user, exercise_id)
    _check_kind(exercise, cardio=body.duration_seconds is not None)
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
    elif body.set_details is not None:
        _set_details(db, entry, body.set_details)
    else:
        entry.weight, entry.reps, entry.sets = body.weight, body.reps, body.sets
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


def _check_kind(exercise: Exercise, cardio: bool) -> None:
    """Cardio exercises log time; everything else logs weight x reps x sets."""
    if exercise.muscle_group == CARDIO and not cardio:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT, "Cardio logs time: send duration_seconds"
        )
    if exercise.muscle_group != CARDIO and cardio:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Only cardio exercises log time")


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
        if value is None:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, f"{field} can't be empty")
    lift_fields = {"weight", "reps", "sets", "set_details"} & changes.keys()
    if lift_fields or "duration_seconds" in changes:
        _check_kind(entry.exercise, cardio="duration_seconds" in changes)
    if "duration_seconds" in changes:
        entry.duration_seconds = changes["duration_seconds"]
    if "set_details" in changes:
        _set_details(db, entry, body.set_details)
    elif {"weight", "reps", "sets"} & changes.keys() and entry.set_details:
        entry.set_details.clear()
    for field in ("weight", "reps", "sets", "unit", "performed_at"):
        if field in changes:
            setattr(entry, field, changes[field])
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
