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

Rules the sync checks (it stops and changes nothing if a row breaks one):

- `name`: 1–80 characters, each name once (ignoring case).
- `equipment`: Barbell, Dumbbell, Machine, Cable, Bodyweight, Kettlebell, Band, Other.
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

These lists live in `backend/app/schemas.py` (and `frontend/src/lib/api.ts` for the custom
exercise form); change both together.

Custom exercises that users make for themselves are separate and never touched by the sync.
Merging two catalog exercises (moving everyone's logs from one to the other) isn't supported
yet; it's a card on the board.
