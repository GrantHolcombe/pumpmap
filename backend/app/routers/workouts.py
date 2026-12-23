"""Routine runs ("workouts") and routines (saved exercise lists in order).

A workout is an internal record of one run of a routine, with no UI or name of its own (Grant,
2026-12-10: daily summaries replaced grouping entries by hand). Starting a routine creates an
empty one; entries logged with its workout_id fill it up, and the app shows what's next from the
routine's order. Rows made by the old manual grouping are left as they are.

A run can be deleted from its day (Grant, 2026-12-15: an accidental duplicate start). Its entries
stay as ordinary logs (workout_id is ON DELETE SET NULL) unless the person asks to delete them too.
"""

from collections import defaultdict
from collections.abc import Sequence
from datetime import timedelta

from fastapi import APIRouter, HTTPException, status
from pydantic import AwareDatetime
from sqlalchemy import delete, or_, select
from sqlalchemy.orm import selectinload

from app import plans
from app.auth import DB, CurrentUser
from app.models import Exercise, LogEntry, Routine, RoutineExercise, User, Workout
from app.plans import ProUser
from app.schemas import (
    CARDIO,
    ExerciseOut,
    LogWithExercise,
    RoutineExerciseOut,
    RoutineIn,
    RoutineOut,
    RoutineUpdate,
    SupersetIn,
    WorkoutIn,
    WorkoutOut,
)

router = APIRouter(prefix="/api", tags=["workouts"])


# Workouts -------------------------------------------------------------------------------------


def own_workout_or_404(db: DB, user: User, workout_id: int) -> Workout:
    workout = db.get(Workout, workout_id)
    if workout is None or workout.user_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No such workout")
    return workout


def _workouts_out(db: DB, workouts: Sequence[Workout]) -> list[WorkoutOut]:
    """Every run's entries and routine, in a fixed number of queries however many runs there
    are (test_query_counts.py): one for the entries, one for the routines, and SQLAlchemy's
    selectin loads for their sets and exercises."""
    ids = [w.id for w in workouts]
    entries: dict[int, list[LogEntry]] = defaultdict(list)
    if ids:
        for e in db.scalars(
            select(LogEntry)
            .where(LogEntry.workout_id.in_(ids))
            .options(selectinload(LogEntry.exercise))
            .order_by(LogEntry.performed_at, LogEntry.id)
        ):
            entries[e.workout_id].append(e)
    routine_ids = {w.routine_id for w in workouts if w.routine_id}
    routines = (
        {r.id: r for r in db.scalars(select(Routine).where(Routine.id.in_(routine_ids)))}
        if routine_ids
        else {}
    )
    out = []
    for w in workouts:
        routine = routines.get(w.routine_id)
        out.append(
            WorkoutOut(
                id=w.id,
                name=w.name,
                routine_id=w.routine_id,
                created_at=w.created_at,
                entries=[LogWithExercise.model_validate(e) for e in entries[w.id]],
                routine_exercises=_exercises_out(routine) if routine else [],
            )
        )
    return out


def _workout_out(db: DB, workout: Workout) -> WorkoutOut:
    return _workouts_out(db, [workout])[0]


@router.post("/workouts", status_code=status.HTTP_201_CREATED)
def start_routine(body: WorkoutIn, user: CurrentUser, db: DB) -> WorkoutOut:
    """Starts a run of a routine; it takes the routine's name."""
    routine = own_routine_or_404(db, user, body.routine_id)
    # One that came from a shared link is free to use (app/routers/shares.py).
    if not routine.received and not plans.has_pro(user):
        raise plans.needs_pro("Starting a routine is part of Pro.")
    workout = Workout(user_id=user.id, name=routine.name, routine_id=routine.id)
    db.add(workout)
    db.commit()
    return _workout_out(db, workout)


MAX_RANGE = timedelta(days=62)


@router.get("/workouts")
def workouts_in_range(
    start: AwareDatetime, end: AwareDatetime, user: CurrentUser, db: DB
) -> list[WorkoutOut]:
    """Routine runs that touch start <= t < end (a local day, as with /api/logs): started then,
    or with an entry logged then. Oldest first. Runs whose routine was deleted are left out."""
    if end <= start:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "end must be after start")
    if end - start > MAX_RANGE:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Range is too long")
    logged = select(LogEntry.workout_id).where(
        LogEntry.user_id == user.id,
        LogEntry.performed_at >= start,
        LogEntry.performed_at < end,
    )
    rows = db.scalars(
        select(Workout)
        .where(
            Workout.user_id == user.id,
            Workout.routine_id.is_not(None),
            or_(
                (Workout.created_at >= start) & (Workout.created_at < end),
                Workout.id.in_(logged),
            ),
        )
        .order_by(Workout.created_at, Workout.id)
    ).all()
    return _workouts_out(db, rows)


@router.get("/workouts/{workout_id}")
def get_workout(workout_id: int, user: CurrentUser, db: DB) -> WorkoutOut:
    return _workout_out(db, own_workout_or_404(db, user, workout_id))


@router.delete("/workouts/{workout_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_workout(
    workout_id: int, user: CurrentUser, db: DB, delete_entries: bool = False
) -> None:
    """Deletes a routine run. Its entries stay on the day, unlinked, unless delete_entries."""
    workout = own_workout_or_404(db, user, workout_id)
    if delete_entries:
        db.execute(
            delete(LogEntry).where(LogEntry.workout_id == workout.id, LogEntry.user_id == user.id)
        )
    db.delete(workout)
    db.commit()


# Routines -------------------------------------------------------------------------------------


def own_routine_or_404(db: DB, user: User, routine_id: int) -> Routine:
    routine = db.get(Routine, routine_id)
    if routine is None or routine.user_id != user.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No such routine")
    return routine


def _set_exercises(
    db: DB,
    user: User,
    routine: Routine,
    exercise_ids: list[int],
    supersets: list[SupersetIn],
) -> None:
    """Catalog exercises (not retired) or the user's own custom ones, in this order. Supersets
    are numbered from 1 in the order they come."""
    rows = {
        e.id: e
        for e in db.scalars(select(Exercise).where(Exercise.id.in_(set(exercise_ids))))
        if e.user_id in (None, user.id)
    }
    if any(i not in rows for i in exercise_ids):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No such exercise")
    group: dict[int, tuple[int, int]] = {}  # position -> (superset number, rounds)
    for number, s in enumerate(sorted(supersets, key=lambda s: s.first), start=1):
        for position in range(s.first, s.first + s.size):
            if rows[exercise_ids[position - 1]].muscle_group == CARDIO:
                raise HTTPException(
                    status.HTTP_422_UNPROCESSABLE_CONTENT,
                    "Cardio is logged as one time, so it can't be in a superset.",
                )
            group[position] = (number, s.rounds)
    routine.items.clear()
    db.flush()  # free the positions before reusing them
    routine.items.extend(
        RoutineExercise(
            position=n,
            exercise_id=i,
            superset=group[n][0] if n in group else None,
            rounds=group[n][1] if n in group else None,
        )
        for n, i in enumerate(exercise_ids, start=1)
    )


def _exercises_out(routine: Routine) -> list[RoutineExerciseOut]:
    return [
        RoutineExerciseOut(
            **ExerciseOut.model_validate(i.exercise).model_dump(),
            superset=i.superset,
            rounds=i.rounds,
        )
        for i in routine.items
    ]


def routine_out(routine: Routine) -> RoutineOut:
    return RoutineOut(
        id=routine.id,
        name=routine.name,
        received=routine.received,
        exercises=_exercises_out(routine),
    )


@router.get("/routines")
def list_routines(user: CurrentUser, db: DB) -> list[RoutineOut]:
    rows = db.scalars(
        select(Routine).where(Routine.user_id == user.id).order_by(Routine.name, Routine.id)
    )
    return [routine_out(r) for r in rows]


@router.post("/routines", status_code=status.HTTP_201_CREATED)
def create_routine(body: RoutineIn, user: ProUser, db: DB) -> RoutineOut:
    routine = Routine(user_id=user.id, name=body.name)
    db.add(routine)
    _set_exercises(db, user, routine, body.exercise_ids, body.supersets)
    db.commit()
    db.refresh(routine)
    return routine_out(routine)


@router.get("/routines/{routine_id}")
def get_routine(routine_id: int, user: CurrentUser, db: DB) -> RoutineOut:
    return routine_out(own_routine_or_404(db, user, routine_id))


@router.patch("/routines/{routine_id}")
def update_routine(routine_id: int, body: RoutineUpdate, user: ProUser, db: DB) -> RoutineOut:
    routine = own_routine_or_404(db, user, routine_id)
    if body.name is not None:
        routine.name = body.name
    if body.exercise_ids is not None:
        unchanged = body.exercise_ids == [i.exercise_id for i in routine.items]
        if body.supersets is not None or not unchanged:
            _set_exercises(db, user, routine, body.exercise_ids, body.supersets or [])
    db.commit()
    db.refresh(routine)
    return routine_out(routine)


@router.delete("/routines/{routine_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_routine(routine_id: int, user: CurrentUser, db: DB) -> None:
    """Runs of it keep their entries; they just stop counting as a routine run."""
    db.delete(own_routine_or_404(db, user, routine_id))
    db.commit()
