import uuid
from datetime import datetime
from decimal import Decimal

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    LargeBinary,
    Numeric,
    SmallInteger,
    String,
    UniqueConstraint,
    false,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB, UUID
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    pass


class User(Base):
    __tablename__ = "app_user"

    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(254), unique=True)
    unit: Mapped[str] = mapped_column(String(2), server_default="lb")
    # How the Exercise screen opens for an exercise with no history: quick or per set.
    log_mode: Mapped[str] = mapped_column(String(5), server_default="quick")
    # Rest timer interval between sets (Settings), 15 s to 15 min.
    rest_seconds: Mapped[int] = mapped_column(Integer, server_default="120")
    # The body map's and demos' figure (Settings > Body map figure, migration 0016): broader
    # shoulders or wider hips. A display preference only; nothing else reads it.
    body_shape: Mapped[str] = mapped_column(String(9), server_default="shoulders")
    # The plate calculator's barbell (Settings > Barbell, migration 0019): standard 45 lb / 20 kg,
    # light 35 lb / 15 kg or training 25 lb / 10 kg. A name, so it reads right in either unit.
    bar: Mapped[str] = mapped_column(String(8), server_default="standard")
    # Beta testers see Settings > Beta and pick UI variants (experiments: {id: variant}).
    beta: Mapped[bool] = mapped_column(Boolean, server_default=false())
    experiments: Mapped[dict[str, str]] = mapped_column(JSONB, server_default=text("'{}'::jsonb"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    # Sign-in tokens issued before this are refused (migration 0027, `python -m app.sign_out`).
    # Null = every unexpired token works.
    tokens_valid_after: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    # Free or Pro (migration 0012). plan_source: 'stripe' (a subscription, kept in step by the
    # webhook) or 'comp' (given free with `python -m app.comp`; the webhook never touches it).
    plan: Mapped[str] = mapped_column(String(4), server_default="free")
    plan_source: Mapped[str | None] = mapped_column(String(6))
    # The Stripe subscription as of the last webhook: status (active, past_due, canceled, ...),
    # month or year, when the paid period ends, and whether it's set to cancel then.
    plan_status: Mapped[str | None] = mapped_column(String(20))
    plan_interval: Mapped[str | None] = mapped_column(String(5))
    plan_renews_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    plan_cancel_at_period_end: Mapped[bool] = mapped_column(Boolean, server_default=false())
    plan_updated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    stripe_customer_id: Mapped[str | None] = mapped_column(String(255), unique=True)
    stripe_subscription_id: Mapped[str | None] = mapped_column(String(255), unique=True)
    # Passkeys (migration 0013): a random 32 bytes every passkey of this account carries, made
    # when the first one is added. Nothing personal goes on the device.
    passkey_user_handle: Mapped[bytes | None] = mapped_column(LargeBinary, unique=True)
    # Body stats (migration 0014) are health data, so opt-in: when this person agreed and to
    # which version of the consent wording (BODY_STATS_CONSENT_VERSION). Both null = off.
    body_stats_consent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    body_stats_consent_version: Mapped[int | None] = mapped_column(SmallInteger)

    __table_args__ = (
        CheckConstraint("unit IN ('lb', 'kg')", name="app_user_unit"),
        CheckConstraint("log_mode IN ('quick', 'sets')", name="app_user_log_mode"),
        CheckConstraint("rest_seconds BETWEEN 15 AND 900", name="app_user_rest_seconds"),
        CheckConstraint("body_shape IN ('shoulders', 'hips')", name="app_user_body_shape"),
        CheckConstraint("bar IN ('standard', 'light', 'training')", name="app_user_bar"),
        CheckConstraint("plan IN ('free', 'pro')", name="app_user_plan"),
        CheckConstraint(
            "plan_source IS NULL OR plan_source IN ('stripe', 'comp')", name="app_user_plan_source"
        ),
        CheckConstraint(
            "plan_interval IS NULL OR plan_interval IN ('month', 'year')",
            name="app_user_plan_interval",
        ),
        CheckConstraint(
            "plan_source IS DISTINCT FROM 'comp' OR plan = 'pro'", name="app_user_comp_is_pro"
        ),
        CheckConstraint(
            "(body_stats_consent_at IS NULL) = (body_stats_consent_version IS NULL)",
            name="app_user_body_stats_consent",
        ),
    )


class WebauthnCredential(Base):
    """A passkey: its id and public key (the private key never leaves the device), the
    authenticator's counter, and a name the user can change."""

    __tablename__ = "webauthn_credential"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("app_user.id", ondelete="CASCADE"), index=True)
    credential_id: Mapped[bytes] = mapped_column(LargeBinary, unique=True)
    public_key: Mapped[bytes] = mapped_column(LargeBinary)
    sign_count: Mapped[int] = mapped_column(BigInteger, server_default="0")
    transports: Mapped[list[str]] = mapped_column(JSONB, server_default=text("'[]'::jsonb"))
    # Synced (iCloud Keychain, Google Password Manager) rather than kept on one device.
    backed_up: Mapped[bool] = mapped_column(Boolean, server_default=false())
    name: Mapped[str] = mapped_column(String(60))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    last_used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class WebauthnChallenge(Base):
    """A passkey challenge: single use (deleted when checked), expires in minutes. Sign-in ones
    keep the request IP for the rate limit."""

    __tablename__ = "webauthn_challenge"

    id: Mapped[int] = mapped_column(primary_key=True)
    challenge: Mapped[bytes] = mapped_column(LargeBinary, unique=True)
    purpose: Mapped[str] = mapped_column(String(8))
    user_id: Mapped[int | None] = mapped_column(ForeignKey("app_user.id", ondelete="CASCADE"))
    request_ip: Mapped[str | None] = mapped_column(String(45), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))

    __table_args__ = (
        CheckConstraint("purpose IN ('register', 'signin')", name="webauthn_challenge_purpose"),
        CheckConstraint(
            "(purpose = 'register') = (user_id IS NOT NULL)", name="webauthn_challenge_user"
        ),
    )


class PushSubscription(Base):
    """A device that gets rest alerts (app/push.py): its push service's address, and the rest
    it's counting down now, if any."""

    __tablename__ = "push_subscription"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("app_user.id", ondelete="CASCADE"), index=True)
    endpoint: Mapped[str] = mapped_column(String(1000), unique=True)
    # New for every rest, so a delayed message for a cleared or extended one matches nothing.
    rest_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), unique=True)
    rest_ends_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    __table_args__ = (
        CheckConstraint(
            "(rest_id IS NULL) = (rest_ends_at IS NULL)", name="push_subscription_rest"
        ),
    )


class DemoFlag(Base):
    """A beta tester's "This animation needs review" on an exercise's demo (app/demo_flags.py):
    one per person per exercise, reopened if they flag it again after it was resolved."""

    __tablename__ = "demo_flag"

    user_id: Mapped[int] = mapped_column(
        ForeignKey("app_user.id", ondelete="CASCADE"), primary_key=True
    )
    exercise_id: Mapped[int] = mapped_column(
        ForeignKey("exercise.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    note: Mapped[str | None] = mapped_column(String(200))
    # What they were looking at: the demo's view and the app's build (a short commit hash).
    view: Mapped[str] = mapped_column(String(12))
    build: Mapped[str] = mapped_column(String(12))
    flagged_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    # Set when the fix ships; the tester's checkbox is clear again.
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    __table_args__ = (
        CheckConstraint("view IN ('front', 'side', 'back', 'threeQuarter')", name="demo_flag_view"),
    )


class DemoRequest(Base):
    """Someone asked for a demo on a catalog exercise that has none (app/demo_requests.py): one per
    person per exercise, deleted once the demo ships."""

    __tablename__ = "demo_request"

    user_id: Mapped[int] = mapped_column(
        ForeignKey("app_user.id", ondelete="CASCADE"), primary_key=True
    )
    exercise_id: Mapped[int] = mapped_column(
        ForeignKey("exercise.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    requested_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )


class StripeEvent(Base):
    """Stripe webhook events already handled, so a repeated delivery is ignored."""

    __tablename__ = "stripe_event"

    event_id: Mapped[str] = mapped_column(String(255), primary_key=True)
    event_type: Mapped[str] = mapped_column(String(100))
    received_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )


class EmailLoginCode(Base):
    """One-time sign-in codes: hashed, short-lived, single use, limited guesses."""

    __tablename__ = "email_login_code"

    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(254), index=True)
    code_hash: Mapped[str] = mapped_column(String(64))
    request_ip: Mapped[str | None] = mapped_column(String(45), index=True)
    attempts: Mapped[int] = mapped_column(Integer, server_default="0")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    consumed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Exercise(Base):
    """A catalog exercise (user_id NULL, managed from catalog/exercises.csv) or a custom one
    that belongs to a single user."""

    __tablename__ = "exercise"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(80))
    equipment: Mapped[str] = mapped_column(String(20))
    muscle_group: Mapped[str] = mapped_column(String(20))
    user_id: Mapped[int | None] = mapped_column(
        ForeignKey("app_user.id", ondelete="CASCADE"), index=True
    )
    retired_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Share of body weight a rep moves (pull-up 100, push-up 64); NULL = the logged weight is
    # the whole load. assisted: the logged weight is help, so load = body share - assist.
    body_weight_pct: Mapped[int | None] = mapped_column(SmallInteger)
    assisted: Mapped[bool] = mapped_column(Boolean, server_default=false())
    # Migration 0020: what a set counts. reps, time (a hold, Plank) or distance (a carry,
    # Farmer's Carry). Cardio is always time, logged as one total (duration_seconds), no sets.
    measure: Mapped[str] = mapped_column(String(8), server_default="reps")
    # Migration 0021: muscle names from MUSCLES in schemas.py (free-exercise-db's 17), the two
    # lists apart. Catalog rows get them from exercises.csv; custom exercises have none yet.
    primary_muscles: Mapped[list[str]] = mapped_column(
        ARRAY(String(20)), server_default=text("'{}'"), default=list
    )
    secondary_muscles: Mapped[list[str]] = mapped_column(
        ARRAY(String(20)), server_default=text("'{}'"), default=list
    )
    # Migration 0022: the free-exercise-db id a catalog row came from or was matched to (see
    # catalog/README.md). NULL for our own unmatched exercises and for custom ones.
    source_id: Mapped[str | None] = mapped_column(String(80))
    # True for rows the import added (search ranks our own first on the same match).
    imported: Mapped[bool] = mapped_column(Boolean, server_default=false(), default=False)
    # Migration 0030: a custom exercise that came with someone's log from this app (strong, hevy,
    # fitnotes) because the catalog doesn't have it. It doesn't count toward Free's limit, and it
    # waits for a review (app/import_review.py); reviewed_at is set when it's turned down.
    from_app: Mapped[str | None] = mapped_column(String(8))
    from_app_reviewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    __table_args__ = (
        CheckConstraint(
            "from_app IS NULL"
            " OR (user_id IS NOT NULL AND from_app IN ('strong', 'hevy', 'fitnotes'))",
            name="exercise_from_app",
        ),
        CheckConstraint("measure IN ('reps', 'time', 'distance')", name="exercise_measure"),
        CheckConstraint(
            "muscle_group <> 'Cardio' OR measure = 'time'", name="exercise_cardio_is_time"
        ),
        CheckConstraint(
            "measure = 'reps' OR (body_weight_pct IS NULL AND NOT assisted)",
            name="exercise_body_weight_needs_reps",
        ),
        CheckConstraint(
            "body_weight_pct IS NULL OR body_weight_pct BETWEEN 1 AND 100",
            name="exercise_body_weight_pct",
        ),
        CheckConstraint(
            "NOT assisted OR body_weight_pct IS NOT NULL",
            name="exercise_assisted_needs_body_weight",
        ),
        # Plus exercise_primary_muscles / exercise_secondary_muscles: every name is on the list
        # (written out in migration 0021).
        CheckConstraint(
            "NOT (primary_muscles && secondary_muscles)", name="exercise_muscles_apart"
        ),
        Index(
            "exercise_catalog_name",
            func.lower(name),
            unique=True,
            postgresql_where=text("user_id IS NULL"),
        ),
        Index(
            "exercise_source_id",
            source_id,
            unique=True,
            postgresql_where=text("source_id IS NOT NULL"),
        ),
        Index(
            "exercise_user_name",
            user_id,
            func.lower(name),
            unique=True,
            postgresql_where=text("user_id IS NOT NULL"),
        ),
    )

    @property
    def custom(self) -> bool:
        return self.user_id is not None

    @property
    def retired(self) -> bool:
        return self.retired_at is not None


# A lift has a weight, sets and one per-set amount (reps, seconds for a hold, or distance for a
# carry) and no duration; cardio has only a duration (1 s to 24 h).
ENTRY_KIND = (
    "(duration_seconds IS NULL AND weight IS NOT NULL AND sets IS NOT NULL"
    " AND num_nonnulls(reps, seconds, distance) = 1)"
    " OR (duration_seconds BETWEEN 1 AND 86400"
    " AND num_nonnulls(weight, reps, sets, seconds, distance) = 0)"
)


class LogEntry(Base):
    """One logged exercise: a weight lifted for `reps` reps, `sets` times. A timed hold has
    `seconds` instead of reps and a carry has `distance` (meters for kg entries, yards for lb).
    Or, for a cardio exercise (muscle group Cardio), a duration and maybe a cardio_distance, with
    everything else empty."""

    __tablename__ = "log_entry"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("app_user.id", ondelete="CASCADE"))
    exercise_id: Mapped[int] = mapped_column(ForeignKey("exercise.id"))
    # Stored in the unit it was entered in, so changing the display unit never rewrites history.
    weight: Mapped[Decimal | None] = mapped_column(Numeric(7, 2))
    unit: Mapped[str] = mapped_column(String(2))
    reps: Mapped[int | None] = mapped_column(Integer)
    sets: Mapped[int | None] = mapped_column(Integer)
    # Migration 0020: a hold's time per set, or a carry's distance per set (in the entry's
    # distance unit: m when unit is kg, yd when lb).
    seconds: Mapped[int | None] = mapped_column(Integer)
    distance: Mapped[Decimal | None] = mapped_column(Numeric(7, 2))
    duration_seconds: Mapped[int | None] = mapped_column(Integer)
    # Migration 0026: how far a cardio entry went in total, if given (km when unit is kg, miles
    # when lb). Pace is worked out from it, never stored.
    cardio_distance: Mapped[Decimal | None] = mapped_column(Numeric(6, 2))
    performed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    # Picked by the app for each new entry, so a retried request (offline queue, lost reply)
    # returns the entry already saved instead of logging it twice. Unique per user when set.
    client_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    # The workout it was grouped into, if any (deleting the workout only ungroups it).
    workout_id: Mapped[int | None] = mapped_column(ForeignKey("workout.id", ondelete="SET NULL"))
    # Migration 0024: the superset of that run this entry is for (routine_exercise.superset). Each
    # round adds its set to the entry instead of making a new one.
    superset: Mapped[int | None] = mapped_column(SmallInteger)
    # Migration 0030: the import that added it (undoing that import deletes it), and when it was
    # last changed, so undo can say how many edited entries would go.
    import_id: Mapped[int | None] = mapped_column(ForeignKey("log_import.id", ondelete="SET NULL"))
    edited_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    exercise: Mapped[Exercise] = relationship()
    # Empty for a quick entry (every set the same). Otherwise one row per set, and the columns
    # above are a summary: the heaviest set's weight and reps (or seconds, or distance; ties go
    # to the longer hold or carry), and the number of sets.
    set_details: Mapped[list["LogSet"]] = relationship(
        order_by="LogSet.position",
        cascade="all, delete-orphan",
        passive_deletes=True,
        lazy="selectin",
    )

    __table_args__ = (
        CheckConstraint("weight >= 0 AND weight <= 5000", name="log_entry_weight"),
        CheckConstraint("unit IN ('lb', 'kg')", name="log_entry_unit"),
        CheckConstraint("reps BETWEEN 1 AND 1000", name="log_entry_reps"),
        CheckConstraint("sets BETWEEN 1 AND 100", name="log_entry_sets"),
        CheckConstraint("seconds BETWEEN 1 AND 86400", name="log_entry_seconds"),
        CheckConstraint("distance > 0 AND distance <= 10000", name="log_entry_distance"),
        CheckConstraint(ENTRY_KIND, name="log_entry_kind"),
        CheckConstraint(
            "cardio_distance IS NULL OR (cardio_distance > 0 AND cardio_distance <= 1000"
            " AND duration_seconds IS NOT NULL)",
            name="log_entry_cardio_distance",
        ),
        Index("log_entry_user_exercise_time", "user_id", "exercise_id", "performed_at"),
        Index("log_entry_workout", "workout_id"),
        Index("log_entry_import", "import_id", postgresql_where=text("import_id IS NOT NULL")),
        Index(
            "log_entry_user_client_id",
            "user_id",
            "client_id",
            unique=True,
            postgresql_where=text("client_id IS NOT NULL"),
        ),
    )


class LogSet(Base):
    """One set of a per-set entry, in the entry's unit. Optionally marked as a warm-up, drop set
    or set to failure (kind; null is an ordinary working set), with an RPE and a note."""

    __tablename__ = "log_set"

    id: Mapped[int] = mapped_column(primary_key=True)
    log_entry_id: Mapped[int] = mapped_column(ForeignKey("log_entry.id", ondelete="CASCADE"))
    position: Mapped[int] = mapped_column(Integer)
    weight: Mapped[Decimal] = mapped_column(Numeric(7, 2))
    # Exactly one of these three (migration 0020): reps, a hold's seconds, a carry's distance.
    reps: Mapped[int | None] = mapped_column(Integer)
    seconds: Mapped[int | None] = mapped_column(Integer)
    distance: Mapped[Decimal | None] = mapped_column(Numeric(7, 2))
    # Migration 0018. Warm-ups don't count toward records, est. 1RM or volume.
    kind: Mapped[str | None] = mapped_column(String(7))
    # Reps-in-reserve RPE: 10 = nothing left, 8 = two reps left. 1-10 in half steps.
    rpe: Mapped[Decimal | None] = mapped_column(Numeric(3, 1))
    note: Mapped[str | None] = mapped_column(String(200))
    # Migration 0024: a superset round's id, picked by the app, so a retry doesn't add it twice.
    # Every set sent together has the same one.
    client_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))

    __table_args__ = (
        Index("log_set_client_id", "client_id", postgresql_where=text("client_id IS NOT NULL")),
        UniqueConstraint("log_entry_id", "position", name="log_set_entry_position"),
        CheckConstraint("kind IN ('warmup', 'drop', 'failure')", name="log_set_kind"),
        CheckConstraint("rpe BETWEEN 1 AND 10 AND rpe * 2 = floor(rpe * 2)", name="log_set_rpe"),
        CheckConstraint("position BETWEEN 1 AND 100", name="log_set_position"),
        CheckConstraint("weight >= 0 AND weight <= 5000", name="log_set_weight"),
        CheckConstraint("reps BETWEEN 1 AND 1000", name="log_set_reps"),
        CheckConstraint("seconds BETWEEN 1 AND 86400", name="log_set_seconds"),
        CheckConstraint("distance > 0 AND distance <= 10000", name="log_set_distance"),
        CheckConstraint("num_nonnulls(reps, seconds, distance) = 1", name="log_set_amount"),
    )


class LogImport(Base):
    """A log brought over from another app (app/imports.py). `exercises` is what the rows point
    into by index: {"id", "kind"}, or {"create", "kind"} until saving makes that custom exercise,
    then {"id", "kind", "created": true}. `saved` counts the rows handled, `added` the ones that
    weren't in the log already."""

    __tablename__ = "log_import"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("app_user.id", ondelete="CASCADE"), index=True)
    source: Mapped[str] = mapped_column(String(8))
    status: Mapped[str] = mapped_column(String(9), server_default="uploading")
    total: Mapped[int] = mapped_column(Integer)
    saved: Mapped[int] = mapped_column(Integer, server_default="0")
    added: Mapped[int] = mapped_column(Integer, server_default="0")
    exercises: Mapped[list[dict]] = mapped_column(JSONB)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    __table_args__ = (
        CheckConstraint("source IN ('strong', 'hevy', 'fitnotes')", name="log_import_source"),
        CheckConstraint("status IN ('uploading', 'saving', 'done')", name="log_import_status"),
        CheckConstraint("added BETWEEN 0 AND saved AND saved <= total", name="log_import_counts"),
    )


class LogImportRow(Base):
    """One entry of an import, waiting to be saved (an ImportEntry as JSON). Deleted in the same
    transaction that adds it to the log."""

    __tablename__ = "log_import_row"

    import_id: Mapped[int] = mapped_column(
        ForeignKey("log_import.id", ondelete="CASCADE"), primary_key=True
    )
    position: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=False)
    entry: Mapped[dict] = mapped_column(JSONB)


class Routine(Base):
    """A saved workout: exercises in the order they're done."""

    __tablename__ = "routine"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("app_user.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(String(60))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    # Added from a shared link (migration 0017): which one, while it exists, and that it was.
    from_share_id: Mapped[int | None] = mapped_column(
        ForeignKey(
            "routine_share.id", ondelete="SET NULL", name="routine_from_share", use_alter=True
        )
    )
    received: Mapped[bool] = mapped_column(Boolean, server_default=false())

    items: Mapped[list["RoutineExercise"]] = relationship(
        order_by="RoutineExercise.position",
        cascade="all, delete-orphan",
        passive_deletes=True,
        lazy="selectin",
    )

    __table_args__ = (
        Index("routine_user", "user_id"),
        Index(
            "routine_user_share",
            "from_share_id",
            "user_id",
            unique=True,
            postgresql_where=text("from_share_id IS NOT NULL"),
        ),
    )


class RoutineShare(Base):
    """A link to a routine (pumpmap.app/r/<token>), until it's revoked. `copies` counts how many
    times it was added; who added it isn't shown to anyone."""

    __tablename__ = "routine_share"

    id: Mapped[int] = mapped_column(primary_key=True)
    routine_id: Mapped[int] = mapped_column(ForeignKey("routine.id", ondelete="CASCADE"))
    token: Mapped[str] = mapped_column(String(32))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    copies: Mapped[int] = mapped_column(Integer, server_default="0")

    __table_args__ = (
        UniqueConstraint("token", name="routine_share_token"),
        Index("routine_share_routine", "routine_id"),
    )


class RoutineExercise(Base):
    __tablename__ = "routine_exercise"

    id: Mapped[int] = mapped_column(primary_key=True)
    routine_id: Mapped[int] = mapped_column(ForeignKey("routine.id", ondelete="CASCADE"))
    # 1-based order within the routine.
    position: Mapped[int] = mapped_column(Integer)
    exercise_id: Mapped[int] = mapped_column(ForeignKey("exercise.id", ondelete="CASCADE"))
    # Migration 0024: neighbours with the same number are a superset, done in turns for `rounds`
    # rounds (the same on each of its rows). Both NULL: done on its own.
    superset: Mapped[int | None] = mapped_column(SmallInteger)
    rounds: Mapped[int | None] = mapped_column(SmallInteger)

    exercise: Mapped[Exercise] = relationship(lazy="selectin")

    __table_args__ = (
        UniqueConstraint("routine_id", "position", name="routine_exercise_position"),
        CheckConstraint("position BETWEEN 1 AND 50", name="routine_exercise_position_range"),
        CheckConstraint(
            "(superset IS NULL) = (rounds IS NULL)"
            " AND superset BETWEEN 1 AND 25 AND rounds BETWEEN 1 AND 20",
            name="routine_exercise_superset",
        ),
    )


class Workout(Base):
    """One run of a routine (internal: no UI or naming since 2026-12-10's daily summaries); it
    takes the routine's name. Older rows may be manual groups from before then."""

    __tablename__ = "workout"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("app_user.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(String(60))
    # The routine it was started from, if any.
    routine_id: Mapped[int | None] = mapped_column(ForeignKey("routine.id", ondelete="SET NULL"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    __table_args__ = (Index("workout_user", "user_id"),)


# Each kind has its own units and a plausible range for an adult (migration 0014).
BODY_STAT_KIND_UNIT_VALUE = (
    "(kind = 'weight' AND ((unit = 'lb' AND value BETWEEN 40 AND 1000)"
    " OR (unit = 'kg' AND value BETWEEN 18 AND 455)))"
    " OR (kind = 'body_fat' AND unit = '%' AND value BETWEEN 2 AND 70)"
    " OR (kind = 'height' AND ((unit = 'in' AND value BETWEEN 36 AND 96)"
    " OR (unit = 'cm' AND value BETWEEN 90 AND 245)))"
)


class BodyStat(Base):
    """One body measurement: weight (lb/kg), body fat (%) or height (in/cm), in the unit it was
    entered in. Health data: only kept while the user has body stats turned on."""

    __tablename__ = "body_stat"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("app_user.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(String(8))
    value: Mapped[Decimal] = mapped_column(Numeric(6, 2))
    unit: Mapped[str] = mapped_column(String(2))
    measured_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    __table_args__ = (
        CheckConstraint("kind IN ('weight', 'body_fat', 'height')", name="body_stat_kind"),
        CheckConstraint(BODY_STAT_KIND_UNIT_VALUE, name="body_stat_kind_unit_value"),
        Index("body_stat_user_kind_time", "user_id", "kind", "measured_at"),
    )
