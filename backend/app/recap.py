"""Monthly and yearly recaps: totals, records and most-used exercises for a period and the one
before it, added up in the database rather than by sending a year of logs to the phone.

The app works out the same numbers in TypeScript for a day, a week and an exercise's history
(frontend/src/lib/lifting.ts, summary.ts and body-weight.ts), and a recap has to agree with them.
So this follows those rules step by step, and tests/data/recap_cases.json holds example logs that
both test suites check (tests/test_recap.py, frontend/src/lib/recap.test.ts). Change a rule in one
place and the other's test fails. In short:

- Warm-ups never count. A quick entry is `sets` equal sets.
- Weights are compared and added up in kg; the app converts the total for display.
- A bodyweight exercise's load is a share of body weight plus what was added, an assisted one's the
  share minus the help. Volume uses the weigh-in on or before that day, or the first one for days
  older than every weigh-in.
- A record beats every earlier entry of its exercise by more than a rounding error; the first entry
  is the baseline. Records compare bodyweight sets at one body weight (the one at the exercise's
  latest entry), so a weigh-in never makes an old set look better or worse.

Days are the person's own calendar days, so the phone says which time zone it's in. It's used for
this answer and not kept.
"""

from dataclasses import dataclass, field
from datetime import date

from sqlalchemy import text
from sqlalchemy.orm import Session

LB_PER_KG = 2.2046226218
KM_PER_MI = 1.609344
M_PER_YD = 0.9144

# What counts as a tie, as in lifting.ts: 10 g, 9 m of cardio, half a second per km.
_EPSILON = {"farthest": 9, "pace": 0.5}
KINDS = ("weight", "e1rm", "volume", "time", "hold", "distance", "farthest", "pace")


def _kg(column: str) -> str:
    return f"CASE WHEN unit = 'lb' THEN {column}::float8 / {LB_PER_KG} ELSE {column}::float8 END"


def _load(body: str) -> str:
    """A set's load in kg at a body weight (lifting.ts loadKg)."""
    return f"""CASE
        WHEN pct IS NULL THEN kg
        WHEN {body} IS NULL THEN CASE WHEN assisted THEN 0 ELSE kg END
        WHEN assisted THEN greatest(0, {body} * pct / 100 - kg)
        ELSE {body} * pct / 100 + kg END"""


def _beats(kind: str) -> str:
    return (
        f"coalesce({kind} > max({kind}) OVER earlier + {_EPSILON.get(kind, 0.01)}, false)"
        f" AND {_APPLIES[kind]} AS pr_{kind}"
    )


# Which records an entry can set (lifting.ts kindsOf).
_CARDIO = "duration_seconds IS NOT NULL"
_HOLD = "seconds IS NOT NULL"
_CARRY = "distance_each IS NOT NULL"
_REPS = f"NOT ({_CARDIO} OR {_HOLD} OR {_CARRY})"
_APPLIES = {
    "weight": f"NOT ({_CARDIO})",
    "e1rm": _REPS,
    "volume": _REPS,
    "time": _CARDIO,
    "farthest": _CARDIO,
    "pace": _CARDIO,
    "hold": _HOLD,
    "distance": _CARRY,
}


def _midnight(param: str, plus: int = 0) -> str:
    """The moment a local day starts."""
    return f"(CAST(:{param} AS date) + {plus})::timestamp AT TIME ZONE CAST(:tz AS text)"


_QUERY = text(
    f"""
WITH weigh_in AS (
    SELECT id, measured_at, (measured_at AT TIME ZONE CAST(:tz AS text))::date AS day,
        {_kg("value")} AS kg
    FROM body_stat
    WHERE user_id = :user_id AND kind = 'weight' AND :use_weigh_ins
),
used AS (
    SELECT DISTINCT exercise_id FROM log_entry
    WHERE user_id = :user_id AND (
        (performed_at >= {_midnight("start")} AND performed_at < {_midnight("end", 1)})
        OR (performed_at >= {_midnight("before_start")}
            AND performed_at < {_midnight("before_end", 1)})
    )
),
-- Every entry of those exercises: a record depends on all that came before it.
dated AS (
    SELECT e.id, e.exercise_id, e.performed_at, e.unit, e.weight, e.reps, e.sets, e.seconds,
        e.distance AS distance_each, e.duration_seconds, e.cardio_distance,
        x.body_weight_pct AS pct, x.assisted,
        (e.performed_at AT TIME ZONE CAST(:tz AS text))::date AS day
    FROM log_entry e
    JOIN used USING (exercise_id)
    JOIN exercise x ON x.id = e.exercise_id
    WHERE e.user_id = :user_id
),
-- The body weight on each day: that day's last weigh-in, carried forward until the next one. Each
-- weigh-in starts a new `run` of days; joining on a range of days instead took most of the query.
body_weight AS (
    SELECT day, max(kg) OVER (PARTITION BY run) AS kg
    FROM (
        SELECT day, kg, count(kg) OVER (ORDER BY day) AS run
        FROM (SELECT DISTINCT day FROM dated) AS logged
        FULL JOIN (
            SELECT DISTINCT ON (day) day, kg FROM weigh_in ORDER BY day, measured_at DESC, id DESC
        ) AS weighed USING (day)
    ) AS runs
),
entry AS (
    SELECT *, first_value(body_kg) OVER (
        PARTITION BY exercise_id ORDER BY performed_at DESC, id DESC
    ) AS ref_kg
    FROM (
        SELECT dated.*, coalesce(
            body_weight.kg, (SELECT kg FROM weigh_in ORDER BY measured_at, id LIMIT 1)
        ) AS body_kg
        FROM dated LEFT JOIN body_weight USING (day)
    ) AS weighed
),
-- Working sets; a quick entry is one row standing for `n` equal sets.
working AS (
    SELECT e.id, e.unit, e.pct, e.assisted, e.body_kg, e.ref_kg,
        s.weight, s.reps, s.seconds, s.distance, 1 AS n
    FROM entry e JOIN log_set s ON s.log_entry_id = e.id
    WHERE s.kind IS DISTINCT FROM 'warmup'
    UNION ALL
    SELECT e.id, e.unit, e.pct, e.assisted, e.body_kg, e.ref_kg,
        e.weight, e.reps, e.seconds, e.distance_each, e.sets
    FROM entry e
    WHERE e.sets IS NOT NULL AND NOT EXISTS (SELECT FROM log_set s WHERE s.log_entry_id = e.id)
),
loaded AS (
    SELECT *, {_load("body_kg")} AS load, {_load("ref_kg")} AS ref_load
    FROM (SELECT *, {_kg("weight")} AS kg FROM working) AS in_kg
),
lift AS (
    SELECT id, sum(n) AS sets, sum(n * reps) AS reps, sum(n * reps * load) AS volume,
        CASE WHEN bool_or(pct IS NOT NULL AND assisted) THEN -min(kg) ELSE max(kg) END AS top,
        max(CASE WHEN reps <= 1 THEN ref_load ELSE ref_load * (1 + reps / 30.0::float8) END)
            FILTER (WHERE reps IS NOT NULL) AS e1rm,
        sum(n * reps * ref_load) AS ref_volume,
        max(seconds) AS hold,
        max(CASE WHEN unit = 'lb' THEN distance::float8 * {M_PER_YD} ELSE distance::float8 END)
            AS distance
    FROM loaded GROUP BY id
),
measured AS (
    SELECT e.id, e.exercise_id, e.performed_at, e.day, e.duration_seconds, e.seconds,
        e.distance_each,
        coalesce(l.sets, 0) AS sets, coalesce(l.reps, 0) AS reps, coalesce(l.volume, 0) AS moved,
        coalesce(l.top, 0) AS weight, coalesce(l.e1rm, 0) AS e1rm,
        coalesce(l.ref_volume, 0) AS volume, coalesce(l.hold, 0) AS hold,
        coalesce(l.distance, 0) AS distance, coalesce(e.duration_seconds, 0) AS time,
        -- No distance is null: nothing to beat, and never a record. Pace is negated, so more is
        -- better for every kind.
        km * 1000 AS farthest, -e.duration_seconds / km AS pace
    FROM (
        SELECT *, CASE WHEN unit = 'lb' THEN cardio_distance::float8 * {KM_PER_MI}
            ELSE cardio_distance::float8 END AS km
        FROM entry
    ) AS e
    LEFT JOIN lift l USING (id)
    WHERE e.day <= CAST(:end AS date)
),
ranked AS (
    SELECT *, {", ".join(_beats(k) for k in KINDS)},
        CASE WHEN day BETWEEN CAST(:start AS date) AND CAST(:end AS date) THEN 'now'
            WHEN day BETWEEN CAST(:before_start AS date) AND CAST(:before_end AS date)
            THEN 'before' END AS period
    FROM measured
    WINDOW earlier AS (
        PARTITION BY exercise_id ORDER BY performed_at, id
        ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
    )
)
SELECT period, exercise_id, count(DISTINCT day) AS days, sum(sets) AS sets, sum(reps) AS reps,
    sum(moved) AS volume_kg, sum(time) AS cardio_seconds,
    count(DISTINCT exercise_id) AS exercises,
    count(*) FILTER (WHERE {" OR ".join(f"pr_{k}" for k in KINDS)}) AS records,
    {", ".join(f"max({k}) FILTER (WHERE pr_{k}) AS best_{k}" for k in KINDS)}
FROM ranked
WHERE period IS NOT NULL
-- Per exercise, and for the whole period: days can't be added up across exercises.
GROUP BY GROUPING SETS ((period, exercise_id), (period))
"""
)


@dataclass
class Totals:
    days: int = 0
    sets: int = 0
    reps: int = 0
    volume_kg: float = 0
    cardio_seconds: int = 0
    exercises: int = 0
    records: int = 0


@dataclass
class ExerciseTotals:
    total: Totals = field(default_factory=Totals)
    before: Totals = field(default_factory=Totals)
    # The best of each record set in the period: kg, seconds, meters, or seconds per km.
    records: dict[str, float] = field(default_factory=dict)


@dataclass
class Recap:
    total: Totals = field(default_factory=Totals)
    before: Totals = field(default_factory=Totals)
    exercises: dict[int, ExerciseTotals] = field(default_factory=dict)


def recap(
    db: Session,
    user_id: int,
    *,
    period: tuple[date, date],
    before: tuple[date, date],
    tz: str,
    use_weigh_ins: bool,
) -> Recap:
    """Both periods' totals, by exercise too. Days are inclusive, in `tz` (an IANA name; Postgres
    refuses one it doesn't know with a DataError)."""
    rows = db.execute(
        _QUERY,
        {
            "user_id": user_id,
            "start": period[0],
            "end": period[1],
            "before_start": before[0],
            "before_end": before[1],
            "tz": tz,
            "use_weigh_ins": use_weigh_ins,
        },
    ).mappings()
    result = Recap()
    for row in rows:
        totals = Totals(
            days=row["days"],
            sets=int(row["sets"]),
            reps=int(row["reps"]),
            volume_kg=round(row["volume_kg"], 4),
            cardio_seconds=int(row["cardio_seconds"]),
            exercises=row["exercises"],
            records=row["records"],
        )
        now = row["period"] == "now"
        if row["exercise_id"] is None:
            into: Recap | ExerciseTotals = result
        else:
            into = result.exercises.setdefault(row["exercise_id"], ExerciseTotals())
            if now:
                # Assists and pace are negated above so that more is better; give them back plain.
                into.records = {
                    k: round(abs(row[f"best_{k}"]), 4)
                    for k in KINDS
                    if row[f"best_{k}"] is not None
                }
        if now:
            into.total = totals
        else:
            into.before = totals
    return result
