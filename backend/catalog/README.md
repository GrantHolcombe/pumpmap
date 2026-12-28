# Exercise catalog

`exercises.csv` is the standard exercise list everyone sees. Edit it here (any spreadsheet app
or text editor works), then sync the database:

```powershell
cd backend
.venv\Scripts\python -m app.catalog          # shows what would change; writes nothing
.venv\Scripts\python -m app.catalog --apply  # makes the changes
```

Run it against each database (dev now; production once there is one) after `alembic upgrade
head`. The tests sync their own database from this file automatically.

| To... | Do this |
| --- | --- |
| **Add** an exercise | Add a row. |
| **Change** its equipment, muscle group, muscles or body weight columns | Edit the row. |
| **Remove** one | Delete the row. It's *retired*: gone from the list, but anyone who logged it keeps their history and can still open and log it. Nothing is ever deleted. |
| **Bring one back** | Add the row again. |
| **Rename** one | Change the name in `exercises.csv` *and* add `Old Name,New Name` to `renames.csv`. Everyone's history follows the new name. (Without the rename line, the old one would be retired and a new, empty one added.) |
| **Merge** two that are the same lift | Delete the extra's row from `exercises.csv` and add `Extra Name,Kept Name` to `merges.csv`. Everyone's logs and routine rows move to the kept one, and the extra is retired. The dry run shows how many will move. |

Rules the sync checks (it stops and changes nothing if a row breaks one):

- `name`: 1–80 characters, each name once (ignoring case), and no near-duplicates: two
  exercises with the same equipment whose names match once case, punctuation, plurals, the
  equipment's own word and a trailing grip ("- Medium Grip") are dropped ("Barbell Bench Press -
  Medium Grip" vs Bench Press) are refused. Merge them or rename one (`name_key` in
  `app/catalog.py`).
- `equipment`: Barbell, Dumbbell, Machine, Cable, Bodyweight, Kettlebell, Band, Medicine Ball,
  Other.
- `muscle_group`: Chest, Back, Legs, Shoulders, Arms, Core, Full body, Other.
- `body_weight_pct`: blank, or a whole number 1–100: the share of the lifter's body weight one
  rep moves (Pull-Up and Dip 100, Push-Up 64, Inverted Row 50). Volume then counts that share of
  their latest weigh-in (on or before the entry's day) plus any weight logged, e.g. a dip belt.
  Blank means the logged weight is the whole load. Leave it blank where body weight isn't really
  the load (sit-ups, leg raises).
- `assisted`: `yes` or blank. For machines where the logged weight helps (Assisted Pull-Up):
  load = body weight share − the assist, and less assist counts as better. Needs
  `body_weight_pct`.
- `primary_muscles` and `secondary_muscles`: the muscles it works, separated by semicolons
  (`chest; shoulders`), each one of abdominals, abductors, adductors, biceps, calves, chest,
  forearms, glutes, hamstrings, lats, lower back, middle back, neck, quadriceps, shoulders, traps,
  triceps (free-exercise-db's list, spelled as it spells them; one shoulders, no delt heads). At
  least one primary, except cardio; no muscle in both. Tag a lift as free-exercise-db tags the
  same lift where it has one. `muscle_group` still drives the body map and summaries, and a test
  checks every exercise has a primary muscle inside its group (Legs: quadriceps, hamstrings,
  glutes, calves, abductors or adductors, and so on; Full body and Cardio take any).

- `source_id`: the [free-exercise-db](#free-exercise-db) id the row came from or was matched
  to; blank for our own exercises without a match. Each id once.
- `imported`: `yes` for rows the import added (they need a `source_id`), blank for our own.
  Search lists our own first when both match equally, and each muscle-group section lists our
  own first, then the imported ones (each A–Z).

These lists live in `backend/app/schemas.py` (and `frontend/src/lib/api.ts` for the custom
exercise form); change both together.

Custom exercises that users make for themselves are separate and never touched by the sync.

### Steps

`steps.json` is how to do each exercise: `{"Exercise Name": ["step", "step", ...]}`, in
`exercises.csv` order. The exercise screen shows them under *How to do it*. The API reads the
file directly (no database column, nothing to sync), and only `GET /api/exercises/{id}` sends
them, so the cached catalog stays small.

- **Our own exercises** (`imported` blank) have steps written for them, short and plain. Every
  one needs steps.
- **Imported ones** get free-exercise-db's public-domain instructions, filled in by
  `python -m app.fedb --write` with spacing tidied and the bare "Repeat for the recommended
  amount of repetitions." dropped. Edit them freely: the script only fills in what's missing.
- **Renaming** an exercise means renaming its key here too.

The sync (and so every deploy) stops if a key isn't an exercise name, a list is empty or over
30 steps, a step is over 1,000 characters or has stray spaces, or one of our own has no steps
(`app/steps.py`).

### Merges

`merges.csv` (`old_name,into_name`) is for two catalog exercises that turn out to be the same
lift, usually spotted in feedback after the free-exercise-db import. Production applies it on the
next deploy, since the deploy runs the sync, so read the dry run against dev first. The sync
stops and changes nothing when:

- the kept exercise isn't in `exercises.csv`, or the extra still is;
- an extra is listed twice;
- the two differ in equipment, measure (reps, time, distance) or body weight settings, since the
  logged numbers would then mean something else. Fix the CSV row first if one of them is wrong.

A routine that had both ends up listing the kept one twice; its owner can remove one. Leave the
line in place: once applied it does nothing, except move anything an old screen logged against
the retired extra since. A name that was never in the catalog is skipped with a warning.

## free-exercise-db

Most of the list (rows with `imported` = yes) comes from
[yuhonas/free-exercise-db](https://github.com/yuhonas/free-exercise-db), pinned at commit
`1970b4a8326c2e2f65d289aca7f9b7420fddf48e` (2026-12-14). Its data is public domain (Unlicense).
Its **images are not** cleared for use, so none are used.

`app/fedb.py` (a dev tool; deploys never run it) reads the dataset and adds what's new to
`exercises.csv`:

```powershell
cd backend
mkdir catalog\fedb-data
curl.exe -L -o catalog\fedb-data\exercises.json https://raw.githubusercontent.com/yuhonas/free-exercise-db/1970b4a8326c2e2f65d289aca7f9b7420fddf48e/dist/exercises.json
.venv\Scripts\python -m app.fedb           # report; writes nothing
.venv\Scripts\python -m app.fedb --write   # update exercises.csv
.venv\Scripts\python -m app.catalog        # then sync as usual
```

`catalog/fedb-data/` is git-ignored. What the script does with each entry:

- **Drops** stretching, strongman, foam roll / SMR, and exercise ball, Bosu and balance board
  entries: strength first, not stretching or balance, for now.
- **Matches** an entry to one of our exercises when `fedb-matches.csv` lists it
  (`source_id,name,note`). It never becomes a second row; the first match listed for a name puts
  its id in that row's `source_id`. A match with no name leaves the entry out on purpose (the
  note says why, e.g. the same lift as another entry). Our names win.
- **Keeps** entries already in `exercises.csv` (by `source_id`) exactly as the CSV has them, so
  tidy names and fix fields by editing `exercises.csv`; running the script again changes nothing.
- **Fills in steps** (`steps.json`) for imported rows that have none yet (see [Steps](#steps)).
- **Adds** the rest with a tidied name (singular, no "- Medium Grip", "Band X" for band
  exercises), mapped equipment (body only → Bodyweight, e-z curl bar → Barbell, medicine ball →
  Medicine Ball), `muscle_group` from the primary muscle (olympic lifts Full body, cardio
  Cardio), the dataset's muscles, and `time` for static holds.

Its report lists near-duplicates (which the sync would refuse) and the new bodyweight, hold and
carry rows to check by hand for `body_weight_pct` and `measure`.

### Custom exercises many people made

`app/suggestions.py` lists custom exercise names that at least two people made on their own,
grouped ignoring case, punctuation and plurals, with how often they've been logged and the
equipment, muscle group and measure people chose. Good ones go into `exercises.csv` by hand;
after the sync, `app.fold` (below) moves everyone's custom onto the new row.

```powershell
.venv\Scripts\python -m app.suggestions                 # names 2 or more people made
.venv\Scripts\python -m app.suggestions --min-people 5  # a higher bar
```

It writes nothing and never shows who made what; names only one person made stay out (the
Privacy Policy promises this). Customs that already match a catalog exercise are left to
`app.fold` and only counted. Run it against production the same way as the catalog sync.

### Exercises people import that we don't have

A log imported from Strong, Hevy or FitNotes turns a name we don't know into a custom exercise, and
flags it: a missing exercise is our gap, so adding it is a priority (Grant, 2026-12-28). An email to the
support address says when new names arrive. To see everything waiting, most people first:

```powershell
.venv\Scripts\python -m app.import_review                      # names, people, logs, apps; never who
.venv\Scripts\python -m app.import_review dismiss "Lu Raise"   # not one for the catalog
```

For each: add it to `exercises.csv` (with its demo or a reason, like any new row), or, if we have the
lift under another name, add that name to `KNOWN` in `frontend/src/lib/import-match.ts`. Once that's
deployed and synced, `app.fold` (below) moves people's logs onto our row, which takes it off the list.

### Custom exercises the catalog now covers

Someone may have made their own "Wall Ball" before the catalog had one. `app/fold.py` moves a
custom exercise's logs and routine places to the catalog exercise and deletes the custom one:

```powershell
.venv\Scripts\python -m app.fold                # list customs that match (ids and names only)
.venv\Scripts\python -m app.fold 12 34          # what folding 12 and 34 would move
.venv\Scripts\python -m app.fold 12 34 --apply  # do it
```

It refuses a fold when the equipment, measure (reps, time, distance) or body weight settings
differ, since the logged numbers would mean something else; add `--force` after a look. A custom
saved as "Other" may fold into any equipment, so check the preview, which shows both. A superset
that would end up with the same exercise twice is ungrouped (a catalog merge does the same). Ids go on the command
line, never in a committed file (the repo is public). Run it against dev first, then production
the same way as the catalog sync.
