from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Annotated, Literal
from uuid import UUID

from pydantic import (
    AfterValidator,
    AwareDatetime,
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    StringConstraints,
    computed_field,
    model_validator,
)

from app import plans, push
from app.config import get_settings

Unit = Literal["lb", "kg"]
LogMode = Literal["quick", "sets"]
# The body map's figure (broader shoulders or wider hips): a display preference only.
BodyShape = Literal["shoulders", "hips"]
# The plate calculator's barbell; the app knows each one's weight in lb and kg.
Bar = Literal["standard", "light", "training"]


class CodeRequest(BaseModel):
    email: EmailStr


class CodeVerify(BaseModel):
    email: EmailStr
    code: str = Field(min_length=6, max_length=12)


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    email: str
    unit: Unit
    log_mode: LogMode
    rest_seconds: int = 120
    body_shape: BodyShape = "shoulders"
    bar: Bar = "standard"
    beta: bool = False
    experiments: dict[str, str] = {}
    # Free or Pro, and where Pro comes from (stripe or comp). The rest mirrors the Stripe
    # subscription as of the last webhook, for Settings to show.
    plan: Literal["free", "pro"] = "free"
    plan_source: Literal["stripe", "comp"] | None = None
    plan_status: str | None = None
    plan_interval: Literal["month", "year"] | None = None
    plan_renews_at: datetime | None = None
    plan_cancel_at_period_end: bool = False
    # Body stats are opt-in (health data): when this person agreed, and to which wording.
    body_stats_consent_at: datetime | None = None
    body_stats_consent_version: int | None = None

    @computed_field
    @property
    def pro(self) -> bool:
        """Whether Pro features are on: a Pro plan, or billing not switched on for this account
        yet (everything stays open until then)."""
        return plans.has_pro(self)

    @computed_field
    @property
    def custom_exercise_limit(self) -> int | None:
        """How many custom exercises this account can add and edit; null means no limit."""
        return plans.custom_exercise_limit(self)

    @computed_field
    @property
    def billing_enabled(self) -> bool:
        """Whether this account can buy Pro yet (Stripe set up and the rollout switch on)."""
        return get_settings().billing_enabled(self.email)

    @computed_field
    @property
    def push_key(self) -> str | None:
        """The key a browser subscribes to rest alerts with; null while they aren't set up."""
        return push.public_key()


class TokenOut(BaseModel):
    token: str
    user: UserOut


class PushDevice(BaseModel):
    """A device's push address, from the browser's PushSubscription."""

    endpoint: str = Field(min_length=1, max_length=1000)


class PushRest(PushDevice):
    """Seconds left of the rest being counted down; null when there's none. +30 s can take one
    past the 15-minute setting."""

    seconds: float | None = Field(gt=0, le=7200, allow_inf_nan=False)


Version = Annotated[str, StringConstraints(pattern=r"^\d{1,3}(\.\d{1,3})?$")]


# The app's version: a short commit hash, or "dev".
Build = Annotated[str, StringConstraints(pattern=r"^[a-z0-9]{1,12}$")]


class DemoReport(BaseModel):
    """Whether an exercise demo could be shown, and on what kind of browser. Goes in the logs, so
    every field is a known word or a short number: nothing typed by anyone."""

    outcome: Literal["shown", "no-3d", "download", "unreadable", "other"]
    webgl2: bool
    os: Literal["iOS", "Android", "Windows", "macOS", "Linux", "Other"]
    os_version: Version | None
    browser: Literal["Safari", "Chrome", "Edge", "Firefox", "Samsung", "Other"]
    browser_version: Version | None
    build: Build


def _one_line(v: str) -> str | None:
    """Printable text on one line (it's read in a terminal); None when nothing is left."""
    return "".join(c for c in " ".join(v.split()) if c.isprintable()) or None


class DemoFlagIn(BaseModel):
    """A beta tester's flag on a demo: what they were looking at, and what looks wrong."""

    view: Literal["front", "side", "back", "threeQuarter"]
    build: Build
    note: Annotated[str, Field(max_length=200), AfterValidator(_one_line)] | None = None


class DemoFlagOut(BaseModel):
    flagged: bool
    note: str | None


class PasskeyCredential(BaseModel):
    """A browser's PublicKeyCredential, as JSON (base64url fields); py_webauthn checks it."""

    model_config = ConfigDict(extra="allow")
    id: str = Field(max_length=1400)
    rawId: str = Field(max_length=1400)  # noqa: N815 (the WebAuthn name)
    type: Literal["public-key"]
    response: dict


class PasskeyRegister(BaseModel):
    credential: PasskeyCredential
    name: str | None = Field(default=None, max_length=200)


class PasskeySignIn(BaseModel):
    credential: PasskeyCredential


class PasskeyRename(BaseModel):
    name: str = Field(max_length=200)


class PasskeyOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    name: str
    backed_up: bool
    created_at: datetime
    last_used_at: datetime | None


class UserUpdate(BaseModel):
    """Settings; omitted fields stay as they are."""

    unit: Unit | None = None
    log_mode: LogMode | None = None
    body_shape: BodyShape | None = None
    bar: Bar | None = None
    rest_seconds: Annotated[int, Field(ge=15, le=900)] | None = None
    # Beta users only. Replaces all choices. Ids and variants are short slugs; the app's
    # registry decides what they mean and ignores anything it doesn't know.
    experiments: (
        Annotated[
            dict[
                Annotated[str, StringConstraints(pattern=r"^[a-z0-9-]{1,40}$")],
                Annotated[str, StringConstraints(pattern=r"^[a-z0-9-]{1,40}$")],
            ],
            Field(max_length=20),
        ]
        | None
    ) = None


# The choices for custom exercises and the values catalog/exercises.csv may use, so the app's
# equipment filter stays a short, known list.
EQUIPMENT = (
    "Barbell",
    "Dumbbell",
    "Machine",
    "Cable",
    "Bodyweight",
    "Kettlebell",
    "Band",
    "Medicine Ball",
    "Other",
)
MUSCLE_GROUPS = (
    "Chest",
    "Back",
    "Legs",
    "Shoulders",
    "Arms",
    "Core",
    "Full body",
    "Cardio",
    "Other",
)
# Exercises in this group log time (duration_seconds), not weight x reps x sets.
CARDIO = "Cardio"
Equipment = Literal[EQUIPMENT]
MuscleGroup = Literal[MUSCLE_GROUPS]
# The muscles an exercise works: free-exercise-db's 17, spelled as it spells them, so its
# exercises import as they are. One "shoulders" (no delt heads; Grant, 2026-12-16). An exercise
# has primary and secondary muscles (migration 0021); muscle_group above still drives the body
# map and summaries.
MUSCLES = (
    "abdominals",
    "abductors",
    "adductors",
    "biceps",
    "calves",
    "chest",
    "forearms",
    "glutes",
    "hamstrings",
    "lats",
    "lower back",
    "middle back",
    "neck",
    "quadriceps",
    "shoulders",
    "traps",
    "triceps",
)
Muscle = Literal[MUSCLES]
# What a set counts: reps, time (a hold: seconds) or distance (a carry). Cardio is always time.
MEASURES = ("reps", "time", "distance")
Measure = Literal[MEASURES]
# The per-set field each measure fills.
AMOUNT_FIELD = {"reps": "reps", "time": "seconds", "distance": "distance"}


def _clean_name(value: str) -> str:
    name = " ".join(value.split())
    if not name:
        raise ValueError("can't be empty")
    return name


ExerciseName = Annotated[str, Field(max_length=80), AfterValidator(_clean_name)]


class ExerciseOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    name: str
    equipment: str
    muscle_group: str
    custom: bool
    retired: bool
    body_weight_pct: int | None = None
    assisted: bool = False
    measure: Measure = "reps"
    primary_muscles: list[Muscle] = []
    secondary_muscles: list[Muscle] = []
    # Added by the free-exercise-db import (search ranks our own first).
    imported: bool = False


class ExerciseDetailOut(ExerciseOut):
    """GET /api/exercises/{id}: one exercise plus how to do it (catalog/steps.json; [] for
    custom exercises). Steps stay out of the cached catalog, which every screen loads."""

    steps: list[str] = []
    # Beta testers only, on catalog exercises: whether they flagged its demo. Null = not offered.
    demo_flag: DemoFlagOut | None = None
    # Catalog exercises: whether this person asked for a demo (the app knows which have one).
    demo_requested: bool | None = None


class ExerciseListOut(ExerciseOut):
    """A row of GET /api/exercises: how many entries this user has logged against it."""

    logged: int = 0


class MyExercisesOut(BaseModel):
    """GET /api/exercises/mine: the catalog version to fetch, this user's custom exercises and
    their entry counts for catalog exercises (exercise id as a string, the way JSON keys are).
    `days` covers both kinds: on how many of the last 90 days each was logged, if any."""

    catalog: str
    custom: list[ExerciseListOut]
    logged: dict[str, int]
    days: dict[str, int]


# Share of body weight one rep moves (Pull-Up 100, Push-Up 64), as in the catalog CSV.
BodyWeightPct = Annotated[int, Field(ge=1, le=100)]


def check_load(
    muscle_group: str, body_weight_pct: int | None, assisted: bool, measure: str = "reps"
) -> str | None:
    """Why this body weight rule or measure can't apply, or None. The same rules as the exercise
    table's checks: cardio logs time and has no load, and only rep exercises count body weight."""
    if muscle_group == CARDIO and measure != "time":
        return "Cardio exercises log time."
    if assisted and body_weight_pct is None:
        return "An assisted exercise needs a body weight share."
    if body_weight_pct is not None and muscle_group == CARDIO:
        return "Cardio exercises log time, so they can't count body weight."
    if body_weight_pct is not None and measure != "reps":
        return "Only exercises that count reps can count body weight."
    return None


class ExerciseIn(BaseModel):
    name: ExerciseName
    equipment: Equipment
    muscle_group: MuscleGroup
    # Bodyweight: a share; assisted: a share and the logged weight is the assist; neither: weights.
    body_weight_pct: BodyWeightPct | None = None
    assisted: bool = False
    # Omitted: reps, or time for cardio.
    measure: Measure | None = None

    @model_validator(mode="after")
    def _load(self) -> "ExerciseIn":
        if self.measure is None:
            self.measure = "time" if self.muscle_group == CARDIO else "reps"
        if problem := check_load(
            self.muscle_group, self.body_weight_pct, self.assisted, self.measure
        ):
            raise ValueError(problem)
        return self


class ExerciseUpdate(BaseModel):
    name: ExerciseName | None = None
    equipment: Equipment | None = None
    muscle_group: MuscleGroup | None = None
    # null switches back to weights (and clears assisted unless it's sent too).
    body_weight_pct: BodyWeightPct | None = None
    assisted: bool | None = None
    # Switching to or from Cardio sets it (time, or reps unless it's sent too).
    measure: Measure | None = None


Weight = Annotated[Decimal, Field(ge=0, le=5000, max_digits=7, decimal_places=2)]
Reps = Annotated[int, Field(ge=1, le=1000)]
Sets = Annotated[int, Field(ge=1, le=100)]
# Cardio, and a hold's time per set: 1 second to 24 hours.
Duration = Annotated[int, Field(ge=1, le=86_400)]
# A carry, per set: meters for kg entries, yards for lb ones.
Distance = Annotated[Decimal, Field(gt=0, le=10_000, max_digits=7, decimal_places=2)]
# How far a cardio entry went in total: km with kg, miles with lb.
CardioDistance = Annotated[Decimal, Field(gt=0, le=1000, max_digits=6, decimal_places=2)]

# Clocks drift; allow a little slack before calling a time "in the future".
FUTURE_SLACK = timedelta(minutes=5)


def _not_future(value: datetime | None) -> datetime | None:
    if value is not None and value > datetime.now(UTC) + FUTURE_SLACK:
        raise ValueError("can't be in the future")
    return value


# Timezone required, so a past date means the same moment whatever the server's zone.
PerformedAt = Annotated[AwareDatetime, AfterValidator(_not_future)]


SetKind = Literal["warmup", "drop", "failure"]


def _half_step(value: Decimal | None) -> Decimal | None:
    if value is not None and (value * 2) % 1:
        raise ValueError("RPE goes in half steps (7, 7.5, 8 ...)")
    return value


# Reps-in-reserve RPE: 10 = no reps left, 8 = two left.
Rpe = Annotated[
    Decimal, Field(ge=1, le=10, max_digits=3, decimal_places=1), AfterValidator(_half_step)
]


def _blank_to_none(value: str | None) -> str | None:
    if value is None:
        return None
    value = value.strip()
    return value or None


SetNote = Annotated[str, Field(max_length=200)]


def _amount(values: dict) -> str | None:
    """Which of reps / seconds / distance is set, if exactly one is: its measure. Else None."""
    present = [m for m, f in AMOUNT_FIELD.items() if values.get(f) is not None]
    return present[0] if len(present) == 1 else None


class SetIn(BaseModel):
    """One set of a per-set entry, in the entry's unit. It has reps, or seconds (a hold) or a
    distance (a carry), whichever the exercise measures. kind marks a warm-up, drop set or set
    to failure (null or omitted: a working set); warm-ups don't count toward records or volume."""

    weight: Weight
    reps: Reps | None = None
    seconds: Duration | None = None
    distance: Distance | None = None
    kind: SetKind | None = None
    rpe: Rpe | None = None
    note: Annotated[SetNote | None, AfterValidator(_blank_to_none)] = None

    @model_validator(mode="after")
    def _one_amount(self):
        if _amount(self.__dict__) is None:
            raise ValueError("a set has one of reps, seconds or distance")
        return self

    @property
    def measure(self) -> str:
        return _amount(self.__dict__)


MAX_SETS = 100
SetDetails = Annotated[list[SetIn], Field(min_length=1, max_length=MAX_SETS)]
SupersetNumber = Annotated[int, Field(ge=1, le=25)]


class LogIn(BaseModel):
    """A lift, either quick (weight, reps and sets: every set the same) or per set (set_details,
    from which the summary weight/reps/sets are worked out). A hold sends seconds instead of
    reps, a carry distance. Or, for a cardio exercise, duration_seconds and optionally
    cardio_distance."""

    weight: Weight | None = None
    reps: Reps | None = None
    seconds: Duration | None = None
    distance: Distance | None = None
    sets: Sets | None = None
    set_details: SetDetails | None = None
    duration_seconds: Duration | None = None
    cardio_distance: CardioDistance | None = None
    # Defaults to the user's unit; set it when logging a past entry in another unit.
    unit: Unit | None = None
    # Defaults to now. Set it to log a past workout.
    performed_at: PerformedAt | None = None
    # Optional, picked by the app. Sending the same one again returns the saved entry (200)
    # instead of logging a duplicate, so the offline queue can retry safely.
    client_id: UUID | None = None
    # Optional: adds it to one of the user's workouts (e.g. while following a routine).
    workout_id: int | None = None
    # A round of this superset of that workout's routine: its sets join the exercise's entry for
    # the superset, if there is one already.
    superset: SupersetNumber | None = None

    @model_validator(mode="after")
    def _superset_round(self):
        if self.superset is not None and (
            self.set_details is None or self.workout_id is None or self.client_id is None
        ):
            raise ValueError("a superset round has set_details, workout_id and client_id")
        return self

    @model_validator(mode="after")
    def _quick_or_per_set(self):
        quick = (self.weight, self.reps, self.seconds, self.distance, self.sets)
        if self.duration_seconds is not None:
            if self.set_details is not None or any(v is not None for v in quick):
                raise ValueError("cardio logs duration_seconds, not weight/reps/sets")
            return self
        if self.cardio_distance is not None:
            raise ValueError("cardio_distance goes with duration_seconds")
        if self.set_details is not None:
            if any(v is not None for v in quick):
                raise ValueError("send weight/reps/sets or set_details, not both")
            if len({s.measure for s in self.set_details}) > 1:
                raise ValueError(
                    "every set has the same kind of amount (reps, seconds or distance)"
                )
        elif self.weight is None or self.sets is None or _amount(self.__dict__) is None:
            raise ValueError(
                "weight, sets and one of reps, seconds or distance are required"
                " (or send set_details)"
            )
        return self

    @property
    def measure(self) -> str:
        """What this entry counts: cardio, reps, time or distance."""
        if self.duration_seconds is not None:
            return "cardio"
        if self.set_details is not None:
            return self.set_details[0].measure
        return _amount(self.__dict__)


ImportSource = Literal["strong", "hevy", "fitnotes"]
MAX_IMPORT_ENTRIES = 20_000


class ImportExercise(BaseModel):
    """What one exercise in the file becomes: an exercise that exists, or a new custom one."""

    id: int | None = None
    create: ExerciseIn | None = None

    @model_validator(mode="after")
    def _one(self):
        if (self.id is None) == (self.create is None):
            raise ValueError("send an id or an exercise to create")
        return self


class ImportIn(BaseModel):
    source: ImportSource
    total: int = Field(ge=1, le=MAX_IMPORT_ENTRIES)
    exercises: list[ImportExercise] = Field(min_length=1, max_length=1000)


class ImportEntry(LogIn):
    """An entry from the file. `key` names it within its app (when the workout was, the exercise's
    name there); the entry's client_id is worked out from it, so importing it again adds nothing.
    `exercise` is its place in the import's list of exercises."""

    model_config = ConfigDict(extra="forbid")
    key: str = Field(min_length=1, max_length=300)
    exercise: int = Field(ge=0, lt=1000)
    performed_at: PerformedAt
    unit: Unit
    client_id: None = None
    workout_id: None = None
    superset: None = None


class ImportRows(BaseModel):
    """A slice of the entries; `start` is the first one's position. Sending it again is safe."""

    start: int = Field(ge=0, lt=MAX_IMPORT_ENTRIES)
    entries: list[ImportEntry] = Field(min_length=1, max_length=500)


class ImportOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    source: ImportSource
    status: Literal["uploading", "saving", "done"]
    # Entries in the import, handled so far, and added (the rest were in the log already).
    total: int
    saved: int
    added: int
    created_at: datetime
    finished_at: datetime | None
    # Its entries still in the log, and how many of those were changed since.
    entries: int = 0
    edited: int = 0


class LogUpdate(BaseModel):
    """Any subset of an entry's fields; omitted fields stay as they are.

    set_details replaces every set (and makes it a per-set entry). Sending weight, reps or sets
    without set_details makes it a quick entry again.
    """

    weight: Weight | None = None
    reps: Reps | None = None
    seconds: Duration | None = None
    distance: Distance | None = None
    sets: Sets | None = None
    set_details: SetDetails | None = None
    duration_seconds: Duration | None = None
    # null takes the distance off a cardio entry.
    cardio_distance: CardioDistance | None = None
    unit: Unit | None = None
    performed_at: PerformedAt | None = None

    @model_validator(mode="after")
    def _not_both(self):
        quick = (self.weight, self.reps, self.seconds, self.distance, self.sets)
        if (self.duration_seconds is not None or self.cardio_distance is not None) and (
            self.set_details is not None or any(v is not None for v in quick)
        ):
            raise ValueError("cardio logs duration_seconds, not weight/reps/sets")
        if self.set_details is not None and any(v is not None for v in quick):
            raise ValueError("send weight/reps/sets or set_details, not both")
        if self.set_details is not None and len({s.measure for s in self.set_details}) > 1:
            raise ValueError("every set has the same kind of amount (reps, seconds or distance)")
        if sum(v is not None for v in (self.reps, self.seconds, self.distance)) > 1:
            raise ValueError("send one of reps, seconds or distance")
        return self


class SetOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    weight: float
    # One of these three is set: reps, a hold's seconds, or a carry's distance.
    reps: int | None = None
    seconds: int | None = None
    distance: float | None = None
    kind: SetKind | None = None
    rpe: float | None = None
    note: str | None = None


class LogOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    exercise_id: int
    # For a per-set entry, these three summarize set_details: the heaviest set's weight and
    # reps, and how many sets. A hold has seconds instead of reps, and a carry distance (m for
    # kg, yd for lb). All are null for cardio, which has duration_seconds and maybe
    # cardio_distance (km for kg, miles for lb).
    weight: float | None
    unit: Unit
    reps: int | None
    seconds: int | None = None
    distance: float | None = None
    sets: int | None
    duration_seconds: int | None = None
    cardio_distance: float | None = None
    # Empty for a quick entry (every set the same).
    set_details: list[SetOut]
    performed_at: datetime
    workout_id: int | None = None
    superset: int | None = None


class LogWithExercise(LogOut):
    exercise: ExerciseOut


class RecentExercise(BaseModel):
    exercise: ExerciseOut
    last: LogOut


class RecapTotals(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    days: int
    sets: int
    reps: int
    volume_kg: float
    cardio_seconds: int
    exercises: int
    # Entries that set at least one record when they were logged.
    records: int


class RecapExercise(BaseModel):
    exercise: ExerciseOut
    total: RecapTotals
    before: RecapTotals
    # The best of each record set in the period, by kind (app/recap.py KINDS): kg, seconds,
    # meters, or seconds per km.
    records: dict[str, float]


class RecapOut(BaseModel):
    """GET /api/recap: a month or year, and the one before. Exercises are in the order used most,
    with those only done in the period before at the end."""

    # The first day anything was logged, so the app knows how far back recaps go.
    first_day: date | None
    total: RecapTotals
    before: RecapTotals
    exercises: list[RecapExercise]


# Workouts and routines ------------------------------------------------------------------------

Name60 = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60)]


class LogNeighbors(BaseModel):
    """The nearest entries around a day (GET /api/logs/neighbors)."""

    previous: datetime | None
    next: datetime | None


class WorkoutIn(BaseModel):
    """Starts a run of a routine: an empty workout that fills up as you log."""

    routine_id: int


class RoutineExerciseOut(ExerciseOut):
    """An exercise in a routine. Neighbours with the same superset number are done in turns, a
    set of each per round; both are null for one done on its own."""

    superset: int | None = None
    rounds: int | None = None


class WorkoutOut(BaseModel):
    id: int
    name: str
    routine_id: int | None
    created_at: datetime
    # Oldest first, each with its exercise.
    entries: list[LogWithExercise]
    # The routine's exercises in order, when it was started from one (for "next up").
    routine_exercises: list[RoutineExerciseOut] = []


class SupersetIn(BaseModel):
    """`size` exercises of the routine in a row, starting with number `first` (from 1)."""

    first: Annotated[int, Field(ge=1, le=50)]
    size: Annotated[int, Field(ge=2, le=50)]
    rounds: Annotated[int, Field(ge=1, le=20)]


def _check_supersets(exercise_ids: list[int], supersets: list[SupersetIn]) -> None:
    end = 0
    for s in sorted(supersets, key=lambda s: s.first):
        if s.first <= end:
            raise ValueError("an exercise can only be in one superset")
        end = s.first + s.size - 1
        members = exercise_ids[s.first - 1 : end]
        if len(members) < s.size:
            raise ValueError("a superset goes past the end of the routine")
        if len(set(members)) < s.size:
            raise ValueError("a superset can't have the same exercise twice")


class RoutineIn(BaseModel):
    name: Name60
    exercise_ids: Annotated[list[int], Field(min_length=1, max_length=50)]
    supersets: list[SupersetIn] = []

    @model_validator(mode="after")
    def _supersets_fit(self):
        _check_supersets(self.exercise_ids, self.supersets)
        return self


class RoutineUpdate(BaseModel):
    """supersets goes with exercise_ids, and replaces them all. Left out (an app from before
    supersets), they stay if the exercises are unchanged and go otherwise."""

    name: Name60 | None = None
    exercise_ids: Annotated[list[int], Field(min_length=1, max_length=50)] | None = None
    supersets: list[SupersetIn] | None = None

    @model_validator(mode="after")
    def _supersets_fit(self):
        if self.supersets is not None:
            if self.exercise_ids is None:
                raise ValueError("send exercise_ids with supersets")
            _check_supersets(self.exercise_ids, self.supersets)
        return self


class RoutineOut(BaseModel):
    id: int
    name: str
    # Came from a shared link, so a Free account can start it too.
    received: bool
    exercises: list[RoutineExerciseOut]


class RoutineShareOut(BaseModel):
    """One of the sharer's links."""

    model_config = ConfigDict(from_attributes=True)
    id: int
    token: str
    created_at: datetime
    copies: int


class SharedExerciseOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    name: str
    equipment: str
    muscle_group: str
    # For the body map's shading; catalog data (custom exercises have none).
    primary_muscles: list[Muscle] = []
    secondary_muscles: list[Muscle] = []
    superset: int | None = None
    rounds: int | None = None


class SharedRoutineOut(BaseModel):
    """What anyone with the link sees: the routine, and nothing about whose it is."""

    name: str
    exercises: list[SharedExerciseOut]


class AddedRoutineOut(BaseModel):
    routine: RoutineOut
    # They had it before (added earlier, or it's their own).
    already: bool


# Body stats -------------------------------------------------------------------------------------

# The consent wording the app shows (frontend/src/lib/body-stats.ts). Bump both when it changes
# in a way people should agree to again; older consents then show the screen once more.
BODY_STATS_CONSENT_VERSION = 1

BodyStatKind = Literal["weight", "body_fat", "height"]
BodyStatUnit = Literal["lb", "kg", "%", "in", "cm"]
# A plausible adult range per kind and unit; the same as the body_stat_kind_unit_value check.
BODY_STAT_RANGES: dict[tuple[str, str], tuple[Decimal, Decimal]] = {
    ("weight", "lb"): (Decimal(40), Decimal(1000)),
    ("weight", "kg"): (Decimal(18), Decimal(455)),
    ("body_fat", "%"): (Decimal(2), Decimal(70)),
    ("height", "in"): (Decimal(36), Decimal(96)),
    ("height", "cm"): (Decimal(90), Decimal(245)),
}
BodyStatValue = Annotated[Decimal, Field(max_digits=6, decimal_places=2)]


def check_body_stat(kind: str, unit: str, value: Decimal) -> None:
    span = BODY_STAT_RANGES.get((kind, unit))
    if span is None:
        raise ValueError(f"{kind} can't be in {unit}")
    low, high = span
    if not low <= value <= high:
        raise ValueError(f"{kind} must be between {low} and {high} {unit}")


class BodyStatsConsent(BaseModel):
    """Turning body stats on: the version of the consent wording the person agreed to."""

    version: Literal[BODY_STATS_CONSENT_VERSION]  # type: ignore[valid-type]


class BodyStatIn(BaseModel):
    kind: BodyStatKind
    value: BodyStatValue
    unit: BodyStatUnit
    # Defaults to now.
    measured_at: PerformedAt | None = None

    @model_validator(mode="after")
    def _in_range(self):
        check_body_stat(self.kind, self.unit, self.value)
        return self


class BodyStatUpdate(BaseModel):
    """A new value (with its unit) and/or date; the kind stays."""

    value: BodyStatValue | None = None
    unit: BodyStatUnit | None = None
    measured_at: PerformedAt | None = None

    @model_validator(mode="after")
    def _together(self):
        if (self.value is None) != (self.unit is None):
            raise ValueError("send value and unit together")
        return self


class BodyStatOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    kind: BodyStatKind
    value: float
    unit: BodyStatUnit
    measured_at: datetime
