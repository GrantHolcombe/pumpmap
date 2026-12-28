# Database

Postgres on Neon. The schema is owned by Alembic migrations in
`backend/migrations/versions/`, with matching SQLAlchemy models in `backend/app/models.py`.
Update this page in the same change as any migration.

```mermaid
erDiagram
    app_user ||--o{ log_entry : logs
    app_user ||--o{ exercise : "creates (custom)"
    log_entry ||--o{ log_set : "per-set detail"
    exercise ||--o{ log_entry : "logged as"
    app_user ||--o{ workout : "runs routines"
    workout |o--o{ log_entry : "logged in"
    app_user ||--o{ routine : saves
    routine ||--o{ routine_exercise : "in order"
    exercise ||--o{ routine_exercise : "listed in"
    routine |o--o{ workout : "started"
    routine ||--o{ routine_share : "shared by link"
    routine_share |o--o{ routine : "copied to"
    app_user ||--o{ webauthn_credential : "signs in with"
    app_user |o--o{ webauthn_challenge : "adding a passkey"
    app_user ||--o{ body_stat : "measures (opt-in)"
    app_user ||--o{ push_subscription : "rest alerts (opt-in)"
    app_user ||--o{ demo_flag : "flags (beta)"
    exercise ||--o{ demo_flag : "demo needs review"
    app_user ||--o{ demo_request : "asks for a demo"
    exercise ||--o{ demo_request : "demo wanted"
    app_user ||--o{ log_import : "imports from another app"
    log_import ||--o{ log_import_row : "waiting to be saved"
    log_import |o--o{ log_entry : added

    app_user {
        int id PK
        varchar email UK "lower-cased; the identity"
        varchar unit "lb | kg, display unit"
        varchar log_mode "quick | sets, how new exercises open"
        int rest_seconds "rest timer, 15-900, default 120"
        varchar body_shape "shoulders | hips, body map figure"
        varchar bar "standard | light | training, plate calculator"
        bool beta "sees Settings > Beta"
        jsonb experiments "beta UI choices {id: variant}"
        timestamptz created_at
        timestamptz tokens_valid_after "older sign-in tokens are refused; NULL = none are"
        varchar plan "free | pro"
        varchar plan_source "stripe | comp, NULL when free"
        varchar plan_status "Stripe subscription status"
        varchar plan_interval "month | year"
        timestamptz plan_renews_at "end of the paid period"
        bool plan_cancel_at_period_end
        timestamptz plan_updated_at
        varchar stripe_customer_id UK
        varchar stripe_subscription_id UK
        bytea passkey_user_handle UK "random 32 bytes; passkeys carry it, not the email"
        timestamptz body_stats_consent_at "when body stats were turned on; NULL = off"
        smallint body_stats_consent_version "consent wording agreed to"
    }
    body_stat {
        int id PK
        int user_id FK "cascade delete"
        varchar kind "weight | body_fat | height"
        numeric value "range checked per kind and unit"
        varchar unit "lb | kg, %, in | cm; as entered"
        timestamptz measured_at
        timestamptz created_at
    }
    webauthn_credential {
        int id PK
        int user_id FK "cascade delete"
        bytea credential_id UK "from the device"
        bytea public_key "COSE; checks sign-ins"
        bigint sign_count "authenticator counter; 0 for synced passkeys"
        jsonb transports "internal, hybrid, usb..."
        bool backed_up "synced (iCloud Keychain, Google)"
        varchar name "user's label, default the device"
        timestamptz created_at
        timestamptz last_used_at
    }
    push_subscription {
        int id PK
        int user_id FK "cascade delete"
        varchar endpoint UK "the push service's address for this device"
        uuid rest_id UK "the rest running now; NULL = none"
        timestamptz rest_ends_at "NULL with rest_id"
        timestamptz created_at
    }
    demo_flag {
        int user_id PK,FK "cascade delete"
        int exercise_id PK,FK "cascade delete"
        varchar note "what looks wrong, optional"
        varchar view "front | side | back | threeQuarter"
        varchar build "app version they saw"
        timestamptz flagged_at
        timestamptz resolved_at "fix shipped; NULL = open"
    }
    demo_request {
        int user_id PK,FK "cascade delete"
        int exercise_id PK,FK "cascade delete"
        timestamptz requested_at
    }
    log_import {
        int id PK
        int user_id FK "cascade delete"
        varchar source "strong | hevy | fitnotes"
        varchar status "uploading | saving | done"
        int total "entries sent"
        int saved "entries gone through"
        int added "entries that were new"
        jsonb exercises "what each exercise in the file became"
        timestamptz created_at
        timestamptz finished_at
    }
    log_import_row {
        int import_id PK,FK "cascade delete"
        int position PK
        jsonb entry "deleted once saved"
    }
    webauthn_challenge {
        int id PK
        bytea challenge UK "32 random bytes, single use"
        varchar purpose "register | signin"
        int user_id FK "register only; cascade delete"
        varchar request_ip "sign-in rate limit"
        timestamptz created_at
        timestamptz expires_at "5 minutes"
    }
    stripe_event {
        varchar event_id PK "Stripe evt_..."
        varchar event_type
        timestamptz received_at
    }
    email_login_code {
        int id PK
        varchar email
        varchar code_hash "HMAC-SHA256, never the code"
        varchar request_ip
        int attempts "max 5"
        timestamptz created_at
        timestamptz expires_at "10 minutes"
        timestamptz consumed_at "set once used"
    }
    exercise {
        int id PK
        varchar name "unique per owner, ignoring case"
        varchar equipment "fixed list, see schemas.py"
        varchar muscle_group "fixed list, see schemas.py"
        int user_id FK "NULL = catalog; cascade delete"
        timestamptz retired_at "catalog only; hidden, history kept"
        smallint body_weight_pct "share of body weight a rep moves; NULL = weights only"
        boolean assisted "logged weight is help: load = body share - assist"
        varchar measure "reps | time | distance; Cardio is time"
        varchar[] primary_muscles "names from MUSCLES; catalog: at least one"
        varchar[] secondary_muscles "names from MUSCLES; none also primary"
        varchar source_id "free-exercise-db id; unique when set"
        boolean imported "added by the free-exercise-db import"
        varchar from_app "custom only: strong | hevy | fitnotes, made by an import"
        timestamptz from_app_reviewed_at "dismissed in app.import_review"
    }
    log_entry {
        int id PK
        int user_id FK "cascade delete"
        int exercise_id FK
        numeric weight "0-5000, 2 decimals; NULL for cardio"
        varchar unit "lb | kg, as entered"
        int reps "1-1000; NULL for cardio, holds, carries"
        int seconds "holds: per set, 1-86400"
        numeric distance "carries: per set, m (kg) or yd (lb)"
        int sets "1-100; NULL for cardio"
        int duration_seconds "cardio only, 1-86400"
        numeric cardio_distance "cardio, optional: total km (kg) or mi (lb)"
        timestamptz performed_at
        uuid client_id "app-picked; unique per user when set"
        int workout_id FK "routine run; SET NULL"
        smallint superset "which superset of the run it grows for"
        int import_id FK "came in with an import; SET NULL"
        timestamptz edited_at "last edit; NULL = never"
    }
    workout {
        int id PK
        int user_id FK "cascade delete"
        varchar name "1-60"
        int routine_id FK "started from; SET NULL"
        timestamptz created_at
    }
    routine {
        int id PK
        int user_id FK "cascade delete"
        varchar name "1-60"
        timestamptz created_at
        int from_share_id FK "link it was added from; SET NULL"
        bool received "added from a link, so Free can start it"
    }
    routine_share {
        int id PK
        int routine_id FK "cascade delete"
        varchar token UK "random, in the link /r/token"
        timestamptz created_at
        timestamptz revoked_at "turned off; NULL = working"
        int copies "times added"
    }
    routine_exercise {
        int id PK
        int routine_id FK "cascade delete"
        int position "1-50, unique per routine"
        int exercise_id FK "cascade delete"
        smallint superset "1-25, neighbours share it; NULL = on its own"
        smallint rounds "1-20, with superset"
    }
    log_set {
        int id PK
        int log_entry_id FK "cascade delete"
        int position "1-100, unique per entry"
        numeric weight "0-5000, entry's unit"
        int reps "1-1000; one of reps / seconds / distance"
        int seconds "hold, 1-86400"
        numeric distance "carry, 0-10000"
        varchar kind "warmup / drop / failure, null = working"
        numeric rpe "1-10 in half steps, nullable"
        varchar note "up to 200, nullable"
        uuid client_id "superset round, app-picked; nullable"
    }
```

## Notes

- **app_user**: created on first successful sign-in. No name or password is stored. `log_mode`
  (migration `0006`) is the Settings choice for how an exercise with no history opens;
  `rest_seconds` (migration `0010`) is the rest timer's interval between sets; `body_shape`
  (migration `0016`) is which figure the Acute load body map and the exercise demos are drawn on
  (broader shoulders or wider hips), a display preference that nothing else reads; `bar` (migration `0019`) is the
  barbell the plate calculator loads (standard 45 lb / 20 kg, light 35 lb / 15 kg, training
  25 lb / 10 kg), stored as a name so it reads right in either unit.
- **Signing out everywhere** (migration `0027`): `tokens_valid_after` on `app_user` ends sign-ins
  early. `current_user` refuses a token issued before it, using the user row it already loads, so
  it costs no query. `python -m app.sign_out <email>` (owner-run, like the catalog sync) sets it to
  the current second and deletes the account's `push_subscription` rows. It's a time and not a
  "revoked" flag so the person can sign straight back in. Passkeys stay; the script says so if
  there are any.
- **Plans** (migration `0012`, same shape as Setups.Bike's): everyone starts on `free`.
  `plan_source` says where Pro came from: `stripe` (a subscription; the webhook keeps the
  `plan_*` columns in step, so the API never calls Stripe to check) or `comp` (given free with
  `python -m app.comp add <email>`; the webhook never touches it). A comp is always Pro (check
  `app_user_comp_is_pro`), and someone with a live Stripe subscription can't be comped until it's
  canceled. **stripe_event** keeps the ids of webhook events already handled, so a repeated
  delivery, from Stripe or our job queue, is ignored; it isn't linked to a user.
- **email_login_code**: not linked to `app_user`, because a code can be requested before the
  account exists. Rows older than a day are deleted whenever a new code is requested. The same
  table backs the rate limits (3 per address per 15 minutes, 10 per day, 10 per IP per hour).
  The per-address counts start over when the address signs in with a code (`consumed_at`, set
  by the database's clock like `created_at`).
- **Passkeys** (migration `0013`, `backend/app/passkeys.py` with py_webauthn): a
  **webauthn_credential** is one passkey; only its public key and id are stored, never anything
  biometric. `passkey_user_handle` on `app_user` is made the first time someone adds one and is
  the same for all their passkeys, so a passkey never carries the email. A
  **webauthn_challenge** row is one ceremony's random challenge: deleted when it's checked (so it
  works once), refused after 5 minutes, and rows older than a day are cleared whenever a new one
  is made. The check `webauthn_challenge_user` keeps `register` challenges tied to a user and
  `signin` ones to nobody (sign-in passkeys are discoverable, so nobody types an email). Sign-in
  challenges back the per-IP rate limit (60 an hour).
- **Body stats** (migration `0014`, `backend/app/routers/body_stats.py`): **body_stat** is one
  measurement of weight (lb/kg), body fat (%) or height (in/cm), kept in the unit it was entered
  in like `log_entry`. It's consumer health data (Washington's My Health My Data Act), so it's
  opt-in: the API refuses to store or return any until `body_stats_consent_at` is set (POST
  `/api/body-stats/consent`, with the version of the wording agreed to, checked against
  `BODY_STATS_CONSENT_VERSION`), and turning body stats off (DELETE `/api/body-stats`) deletes
  every row and clears both consent columns in one transaction. Check
  `app_user_body_stats_consent` keeps the two columns NULL together; `body_stat_kind_unit_value`
  allows only each kind's units and a plausible adult range (the API checks the same ranges
  first, so a typo gets a 422, not a 500). Index `(user_id, kind, measured_at)`. Values never go
  in logs or emails. They're in the export, and cascade with the account.
- **Rest alerts** (migration `0023`, `backend/app/push.py`): a **push_subscription** is one device
  that turned on the locked-phone alert (at most 10 per account). Only the address is kept, not
  the browser's encryption keys, because the push has no content. `rest_id` is new for every
  rest and every +30 s, and the delayed queue message carries it: a message for a rest that was
  cleared or extended matches no row, and sending clears it, so a repeated delivery sends nothing.
  A row goes when the switch is turned off, on sign-out, or when the push service says the
  device is gone (404 or 410). If someone else turns the alert on in the same browser, the row
  moves to them.
- **Demo flags** (migration `0025`; `0028` added the back view; `backend/app/demo_flags.py`): a **demo_flag** is one beta
  tester's "This animation needs review" on one catalog exercise. Flagging again updates the same
  row; unticking deletes it. The tester's own flag comes with `GET /api/exercises/{id}`
  (`demo_flag`, null for everyone else); PUT and DELETE `/api/exercises/{id}/demo-flag` change it.
  `python -m app.demo_flags` lists the open ones without saying whose they are, and
  `python -m app.demo_flags resolve "<exercise>"`, once a fix is live, sets `resolved_at`, which
  clears the checkboxes. `build` tells whether a flag is older than a fix.
- **Imports** (migration `0030`; `backend/app/imports.py`, `routers/imports.py`): a log brought over from
  Strong, Hevy or FitNotes. The phone reads the file and sends its entries to **log_import_row**; saving
  moves them into `log_entry` in batches, on the job queue, deleting the rows as it goes. Each entry's
  `client_id` is made from the app and the workout's own time and exercise name, so importing a file again
  finds them there already. Undo deletes the entries by `import_id`, then the custom exercises the import
  made that nothing else uses, then the import. `edited_at` is only there so undo can say how many entries
  were changed since. Imports never finished are cleared after about a day, by the next import anyone starts.
- **Missing exercises** (`backend/app/import_review.py`): `exercise.from_app` marks a custom an import made
  because the catalog had no match. These don't count toward the Free limit. `python -m app.import_review`
  lists them for review (never who has them); `backend/catalog/README.md` has the steps.
- **Demo requests** (migration `0029`; `backend/app/demo_requests.py`): a **demo_request** is one
  person's "Request a demo" on one catalog exercise without a demo. Whether they asked comes with
  `GET /api/exercises/{id}` (`demo_requested`); PUT `/api/exercises/{id}/demo-request` asks, and
  asking twice changes nothing. `python -m app.demo_requests` lists the exercises by how many
  people asked, never who, and `clear "<exercise>"` deletes the rows once the demo is live.
- **exercise**: two kinds in one table so log entries point at either the same way.
  - *Catalog* (`user_id` NULL): the shared list, managed from `backend/catalog/exercises.csv` with
    `python -m app.catalog --apply` (see `backend/catalog/README.md`). Removing a row sets
    `retired_at` instead of deleting, so history survives; renames go through `renames.csv`, and
    `merges.csv` moves an extra's `log_entry` and `routine_exercise` rows to the one kept.
    Migration `0001` seeded the first 86 rows.
  - *Custom* (`user_id` set): made by one user and visible only to them. Deleting one deletes
    its log entries too (the API does both in one transaction; the foreign key itself doesn't
    cascade, so a catalog exercise with history can never be deleted by accident).
  - *Body weight* (migration `0015`): `body_weight_pct` (1–100) marks bodyweight exercises by
    the share of body weight one rep moves (Pull-Up and Dip 100, Push-Up 64, Inverted Row 50), and
    `assisted` machines (Assisted Pull-Up) where the logged weight is the assist; a check keeps
    `assisted` to rows with a share. Both come from `exercises.csv` via the catalog sync; custom
    exercises leave them unset. The app works out the load (body share + added weight, or − the
    assist) from the lifter's weigh-in on or before each entry's day (`src/lib/body-weight.ts`);
    nothing about it is stored on `log_entry`.
  - *Measure* (migration `0020`): what a set counts. `reps` (the default), `time` for holds
    (Plank, Dead Hang) or `distance` for carries (Farmer's Carry). Cardio is always `time`
    (`exercise_cardio_is_time`) but logs one total, below. Body weight shares and assists only
    apply to `reps` exercises (`exercise_body_weight_needs_reps`). Set from the CSV's `measure`
    column for the catalog, and chosen on custom exercises; one with logs can't change it.
  - *Muscles* (migration `0021`): `primary_muscles` and `secondary_muscles`, arrays of names from
    free-exercise-db's 17 (`MUSCLES` in `schemas.py`; one `shoulders`). Arrays rather than an
    `exercise_muscle` table: the list is short and fixed and every read wants it, so it comes
    with the row, no join or extra query. Checks keep each name on the list
    (`exercise_primary_muscles`, `exercise_secondary_muscles`) and the two lists apart
    (`exercise_muscles_apart`). Set from the CSV for the catalog; custom exercises have none yet.
    `muscle_group` still drives the body map and summaries.
  - *Source* (migration `0022`): `source_id` is the free-exercise-db id a catalog row came from
    or was matched to, for aliases, instructions and demos to link back; a partial unique index
    (`exercise_source_id`) keeps one dataset entry to one row. `imported` is true for the rows
    the import added (not our own, matched or not), so search ranks our own first. Both come
    from the CSV; custom exercises leave them unset. `python -m app.fold` folds a custom exercise
    into the catalog one that now covers it, moving its `log_entry` and `routine_exercise` rows;
    a superset that would then hold the same exercise twice is ungrouped.
  - Unique names: partial indexes `exercise_catalog_name` on `lower(name)` for the catalog and
    `exercise_user_name` on `(user_id, lower(name))` for custom ones. A custom exercise may share
    a catalog name.
- **log_entry**: one row per logged exercise, as weight × reps × sets. The weight keeps the unit
  it was entered in, so switching the display unit never rewrites history; the app converts for
  charts. Index `(user_id, exercise_id, performed_at)` serves the history, chart and "last time"
  queries. `client_id` (migration `0005`) is a UUID the app picks for each new entry; a partial
  unique index on `(user_id, client_id)` means a retried request from the offline queue returns
  the entry already saved instead of logging it twice. Older entries have none.
  **Cardio** (migration `0011`): entries for an exercise in the `Cardio` muscle group log a time,
  `duration_seconds`, with weight, reps and sets NULL, and optionally how far in total,
  `cardio_distance` (migration `0026`; up to 1000 km when the entry's unit is kg, miles when it's
  lb). Pace is worked out from the two, never stored. **Holds and carries** (migration `0020`)
  have `seconds` or `distance` per set where a lift has `reps`; a distance is in meters when the
  entry's unit is kg and yards when it's lb, so it keeps its unit like the weight. The check
  `log_entry_kind` (which replaced `log_entry_lift_or_cardio`) makes every row exactly one kind:
  a lift has weight, sets and exactly one of reps / seconds / distance and no duration; cardio
  has a duration of 1 s to 24 h and nothing else but its distance
  (`log_entry_cardio_distance`). The API checks the kind against the exercise's
  measure, and a custom exercise with logs can't change what it logs.
- **Roles** (migration `0004`, renamed from `overloader_app` in `0009`): the API connects as `pumpmap_app`, which can select, insert,
  update and delete rows in the app's tables and use their sequences, and nothing else (no schema
  changes, no `alembic_version`). Later tables get the same grants through default privileges.
  Migrations and the catalog sync run as the owner (`neondb_owner`). The role is created without a
  password; it's set per database with `\password pumpmap_app` (see `infra/README.md`).
- **log_set** (migration `0003`): per-set detail. A *quick* entry has no rows here (every set is
  the same weight × reps). A *per-set* entry has one row per set, and its `log_entry` weight /
  reps / sets become a summary the API maintains: the heaviest working set's weight and reps
  (the first one if several tie; warm-ups only if every set is one) and the number of sets,
  warm-ups included. Charts and records use the sets themselves (top weight, best est. 1RM of any
  set, volume summed over sets), leaving out warm-ups. Each set has exactly one of `reps`,
  `seconds` or `distance` (`log_set_amount`, migration `0020`); for holds and carries the summary
  is the heaviest working set, and the longest of equally heavy ones. Migration `0018` added `kind` (warm-up,
  drop set or set to failure; null is a working set), `rpe` (reps-in-reserve RPE, 1 to 10 in half
  steps) and `note` (up to 200 characters, blank stored as null); all three are in the export.
- **workout / routine** (migration `0007`): a *routine* is a saved list of exercises in order
  (`routine_exercise.position`, the same exercise may repeat); starting one creates an empty
  *workout* with `routine_id` and the routine's name, and entries logged from it join that workout
  (`log_entry.workout_id`, `ON DELETE SET NULL`). Since 2026-12-10 a workout is only that internal
  "routine run" record: there's no UI to name or group entries (day summaries replaced it, built
  from each local day's entries), and the API only creates one from a routine. It's how a run
  knows "Next: …", and it names that day's summary. Rows made by the old manual grouping are left
  as they are (the export still has the field). Removing a custom exercise removes it from
  routines.
- **Supersets** (migration `0024`): neighbours in a routine with the same
  `routine_exercise.superset` are done in turns, one set of each per round, for `rounds` rounds
  (the same on each of their rows; the API writes them together). Each round is sent as it's done
  but joins one `log_entry` per exercise, found by `workout_id`, `exercise_id`, `log_entry.superset`
  and unit, so history, "last time" and records still compare whole exercises. `log_set.client_id`
  is the round's id, so a retry from the offline queue isn't added twice. The run's row is locked
  while a round is added, so two arriving together take turns. `performed_at` moves to the latest
  round. Cardio can't be in a superset (it's logged as one time, not sets), nor the same exercise
  twice.
- **routine_share** (migration `0017`): one row per link to a routine (`/r/<token>`). The link
  shows the routine as it is now; adding it makes an independent copy, with the sharer's custom
  exercises copied too (or matched by name). `copies` is only a count. The copy's `from_share_id`
  (unique per user) stops the same link being added twice; it goes NULL when the sharer deletes
  the routine or their account, so `received` separately keeps the copy startable on Free.
- **Beta** (migration `0008`): `app_user.beta` shows Settings > Beta, where a tester picks UI
  variants (`app_user.experiments`, e.g. `{"home-layout": "grid"}`; Beta is hidden while no
  experiment runs). Only beta users may
  change it (403 otherwise); ids and variants are short slugs, and the app's registry
  (`frontend/src/lib/experiments.ts`) ignores anything it doesn't know. Opt people in or out with
  `python -m app.beta add|remove|list <email>` (owner-run, like the catalog sync); removing
  someone also clears their choices.
