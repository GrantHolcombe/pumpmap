# Style guide

Built for one hand, between sets, in a dim gym. Tokens live in `frontend/src/style.css`.

## Principles

- **Tap targets ≥ 44px**, primary controls 52px (`--tap`).
- **Numbers first.** Weight, reps and sets are the biggest text on the logging screen.
- **One primary action per screen** (orange `btn-primary`): "Email me a code", "Sign in", "Log it".
- **Browser support:** Safari and iOS 15.4 (March 2022), Chrome, Edge and Android Chrome 111, Firefox
  121. 15.4 is the first with `<dialog>`, `:has()`, `dvh` and `crypto.randomUUID`, which the app
  uses. The list is `BUILD_TARGET` in `frontend/scripts/browser-support.ts`; `npm run build` fails if
  a built file has syntax newer than that. It can't check browser features, so look those up; one
  that's newer needs a fallback (rest alerts hide, `color-mix()` colors).
- **Mobile-first**, single column, max width 560px (the public pages widen on bigger screens, below), 16px gutters, safe-area insets respected with room to spare: pages pad by `--edge-top` / `--edge-bottom` (`style.css`), the inset plus 16px / 24px, because iOS blurs a band just past the status bar and home indicator.
- **No zoom, vertical scrolling only** (Grant's call, 2026-11-27): fast + / − taps were zooming
  iPhones. The page is `touch-action: pan-y` with `overflow-x: clip`, controls are
  `touch-action: manipulation`, and the viewport meta sets `maximum-scale=1, user-scalable=no`.
  Sideways scrollers like `.chips` still work. Keep form fields at 16px or larger, or iOS zooms
  in on focus.
- **Offline is normal.** A log that can't reach the server is saved on the phone
  (`lib/outbox.ts`), shown in History as "saved on this phone, waiting to sync" (accent text,
  not editable, × removes it), and a banner above every screen counts what's waiting. Say
  "saved on this phone", not "error".
- **Explain once, link to more.** A screen gets one plain line about how something works; the
  detail lives in the knowledge base (`frontend/pages/help/`, public at `/help/`), linked from
  that line ("How it works"). A change to how something is computed, counted or shown updates
  its article in the same change. Numbers an article quotes come from the code where they can
  (`frontend/pages/values.ts`), and its worked examples are checked in `pages/render.test.ts`.

## Tokens

| Token | Dark (default) | Light | Use |
| --- | --- | --- | --- |
| `--bg` | `#14161a` | `#f5f6f8` | page |
| `--surface` / `--surface-2` | `#1e2127` / `#272b33` | `#fff` / `#eef0f3` | cards, inputs / buttons, tracks |
| `--border` | `#343944` | `#d9dde3` | dividers |
| `--text` / `--text-muted` | `#f2f3f5` / `#9aa1ad` | `#15171b` / `#5d6573` | |
| `--accent` / `--accent-text` | `#ff7a1a` / `#1a0d00` | `#e85f00` / `#fff` | primary buttons, chart line, active chip |
| `--danger`, `--success` | | | errors, toasts and gains |

## Components

- **Buttons:** `.btn` (secondary), `.btn-primary`, `.btn-ghost` (icon or text), `.btn-block`.
- **Inputs:** `.input` with a `.label` above; never placeholder-only labels.
- **Stepper** (`components/Stepper.vue`): − / value / + for weight, reps, sets. Weight steps
  5 lb or 2.5 kg.
- **Lists:** `.list` with `.list-row` (title, `<small>` detail line, chevron).
- **After logging** (won a beta trial, Grant 2026-12-15): the form folds into a "Just logged"
  confirmation card (green check, the entry, "Log another" to refill the form from it, "Change"
  to edit it) with "Back to Home" under it outside a workout, so it's obvious the set saved. The
  new History row also flashes green briefly (an outline with reduced motion). Empty fields are
  blank, never "NaN" or 0.
- **Quick-pick weights** (`components/WeightPills.vue`, `lib/weights.ts`): four chips under the
  weight field; the one matching the weight shows pressed. Scaled to the exercise (won a beta
  trial against fixed weights and none): around your last and best weight once there's history, otherwise a starting range by equipment and muscle group.
  In per-set mode they fill every set until you choose one: tapping a set's number (an accent
  square when chosen, no keyboard) or focusing its weight. A muted line under the chips says
  which ("Fills every set..." / "Fills set 2..."); tapping the number again goes back to every
  set.
- **Loader** (`components/AppLoader.vue`, `lib/loading.ts`): a dark overlay with the logo's
  barbell stepping up through its arrows, only for page loads slower than 300 ms (wrap them in
  `track()`). Never for background work or a log, and on the Exercise screen only the exercise
  itself blocks, so the form stays usable while history loads. Reduced motion: a gentle pulse.
  Preview: `frontend/branding/loader-preview.html` (served by the dev server).
- **Exercise demo** (`components/ExerciseDemo.vue`, Grant 2026-12-17): under the steps in "How
  to do it", behind a "Show the demo" button (secondary `.btn`: "Log it" stays the screen's one
  primary), so the steps are read first and nothing loads until asked; "Hide the demo" (also a secondary `.btn`) under it closes it and frees the GPU. While it loads, a skeleton frame holds its exact space with the animated logo
  (`LoaderMark.vue`, the same one as the full-screen loader) inside; never the full-screen
  loader, which would cover the steps. Under it, a segmented Front / Side / Back / ¾ (¾ first). From
  behind, equipment that would hide the body (backrests, walls, weight stacks) turns see-through; weights and bars stay solid. Tap
  the figure to pause. The figure's build follows Settings > Body map figure. If it can't show, a muted line says why (`lib/demo-support.ts`): a failed
  download gets a "Try again" button; without 3D, or on a browser that's too old, the flat body map
  takes its place with the exercise's muscles shaded and named. Keep the line short: "Your device or its
  settings can't show the 3D demo." (Grant, 2026-12-22), not which setting.
- **Demo review flag** (`components/DemoFlag.vue`, beta testers only, Grant 2026-12-22): a
  checkbox under the demo's views, "This animation needs review", only while the demo is showing.
  It saves on the tap; once ticked, an optional one-line "What looks wrong?". Unlike a logged
  set it isn't kept for later without signal: it unticks itself and says it needs a connection.
- **Request a demo** (`components/DemoRequest.vue`, Grant 2026-12-24): where "Show the demo" would
  be, on catalog exercises without one. One tap, then "Demo requested. Thanks!" in its place. Not
  offered on exercises kept to their steps because they're hard on the body.
- **Beta section** (`components/BetaSettings.vue`): one fieldset per experiment with radio
  buttons, "(default)" marked, and "Reset to defaults". Add experiments in `lib/experiments.ts`;
  retire them by making the winner the default and deleting the rest.
- **Day view** (Grant, 2026-12-10; replaced the per-workout boxes of 2026-12-01): one list of
  the day's exercises, each row opening its exercise. The summary button at the
  top of Home follows the day shown, and is disabled on a day with nothing logged. Home's ‹ › step one day at a time;
  only the day summary's arrows skip to the nearest day with logs (Grant, 2026-12-10).
  There's no grouping: every day gets its summary (`/day/:date`) automatically.
- **Summaries look the same** (Grant, 2026-12-01): the week summary and a day summary share
  `SummaryStats.vue` (2x2 stat cards; a "vs last week" line only when comparing),
  `MuscleHeatCard.vue` ("Acute load", from the entries the page gives it)
  and
  `MuscleGroupRows.vue` (sets, volume and exercises per group; previous-period bars only when
  comparing). Add to these, not to one page.
- **Heat map** (`components/BodyMap.vue`, `MuscleHeatCard.vue`): regions are `--surface-2` mixed
  with `--accent` by heat (`color-mix`), so it works in both themes. Never color alone: the list
  beside it names each group and its sets, and the drawing is `aria-hidden`. The card is given
  its entries by the page (`:entries`): that day, that past week, or for the current week the last 7
  days (Grant, 2026-12-10). The week
  also passes `:as-of`, which weights shading by freshness and adds "· last Tue" (or "· today") and
  a one-line note; the list itself always shows plain set counts. On Pro each row also gets its
  trend ("↑ Above usual"): muted words and an arrow, never red or a warning, because it describes
  training and makes no safety claim (Grant, 2026-12-10).
- **Toggle switch** (Settings, "Log per set by default"): the whole row is one
  `role="switch"` button with `aria-checked`, a bold label and a muted explanation, and the
  switch on the right (accent when on). Use it for on/off settings; the segmented control is for
  choosing between named options.
- **Chips** for filters, **segmented** control for 2–3 exclusive options; both use
  `aria-pressed`.
- **Code entry** (`components/CodeInput.vue`, ported from Setups.Bike): one box per digit.
  Typing advances, Backspace on an empty box goes back, and a paste or the phone's one-time-code
  suggestion fills every box. Filling the last box submits.
- **Passkeys** (`lib/passkeys.ts`): on the sign-in screen, "Sign in with a passkey" is a
  secondary button above the email field, split from it by an "or" rule, so "Email me a code"
  stays the one primary action; the email field also offers passkeys in the keyboard's
  suggestions (`autocomplete="username webauthn"`). Cancelling the device's prompt is silent, not
  an error. The offer after an email-code sign-in (`PasskeyOffer.vue`) is a card at the top of
  Home, named for what unlocks it on that device (Face ID, Touch ID, Windows Hello, "your
  fingerprint"), with Not now (ghost) and Add a passkey (primary). Settings > Passkeys lists them
  as `.list` rows (name, "Added … · last used …") with Rename and Remove (red) ghost buttons.
- **Modals** are all built on `components/AppModal.vue` (`<dialog>.showModal()`: focus trap,
  Escape and backdrop tap close; title, body slot, two-button `actions` slot). Never use the
  browser's `confirm()` or `alert()`.
  - `ConfirmDialog.vue` for yes/no. Focus starts on Cancel; destructive actions use `danger`
    (`.btn-danger`) and say they can't be undone.
  - Deleting the whole account (`DeleteAccountDialog.vue`) goes one step further: it lists what
    goes, and its danger button stays disabled until the account's email is typed. Keep that
    for anything that can't be undone and takes more than one item with it.
  - Modals with a text field use `placement="top"` so the phone keyboard doesn't cover it
    (`ExerciseFormDialog.vue`, which creates/edits custom exercises).
  - `EditEntryDialog.vue` for editing a log entry. Steppers stack one per row inside a modal,
    since two side by side leave the number box too narrow at phone width.
- **Training summary** (`views/SummaryView.vue`): a 2×2 grid of stat cards (label, big number,
  a "vs last week" line, green when up), then one row per muscle group with a thick accent bar
  for the week shown over a thin `--border` bar for the week before, on one shared scale. The six
  main groups always show ("Not trained" in muted text), so a skipped group stands out. The
  numbers are always written out; the bars are decoration (`aria-hidden`).
- **Recaps** (`components/RecapPanel.vue`, Grant 2026-12-31): the training summary's Month and Year tabs,
  beside Week in one segmented control. Same cards as the week, plus "New records" and "Most used",
  each 5 rows at most (records unfold with "Show all 12"). An unfinished period says "So far" and
  compares with the same days of the one before, never with the whole of it. With nothing before to
  compare with, it says so once and drops every "vs" line. The body map is "Muscles trained", not
  "Acute load": nothing in it is weighted by day.
- **Dates:** `components/DateField.vue`, a native date input that never allows a day after
  today. `max` greys out future days on Chrome/Android; iOS Safari's picker ignores `max`, so a
  future pick snaps back to today with a short note. It also undoes iOS's wide intrinsic width
  (`appearance: none; min-width: 0`), which pushed the picker off narrow dialogs. The primary
  button names a non-today date ("Log for Fri, Nov 20"), and a ghost "Today" button resets it.
- **Exercise list** (`components/ExerciseBrowser.vue`, logic in `lib/exercise-list.ts`; Home and
  the routine editor): search and equipment chips on top; **Favorites** (the 5
  you've logged on the most days in the last 90; Home's "View all 33" opens them all on their own screen;
  the editor has just the 5); Home's Recent; and every exercise in
  collapsed muscle-group sections, native `<details>`/`<summary>` rows reading "Legs (26)" with a
  › that turns down when open. Chips narrow the sections and their counts. Open sections are
  remembered per list until a reload, and a closed section renders no rows. Typing switches to one
  flat list of hits, ranked exact → starts with → contains → other matches, then ones you've
  logged, capped at 50 with a "type more" note. Home rows open the exercise; the editor's rows
  are buttons with a + and Enter adds the top hit.
- **Custom exercises** show a small accent `.tag` ("Custom") before their detail line, a
  "Custom" filter chip appears first once you have one, and an empty search offers to add the
  query as a custom exercise.
- **Quick / Per set:** a segmented control at the top of the log form and the edit dialog.
  Per set uses `components/SetsEditor.vue`: one row per set (number, weight, reps, remove, ⋯) with
  plain number inputs rather than steppers so the columns fit at phone width; "+ Add set"
  copies the last set's weight and reps (a new set is a working set). ⋯ opens the set's details
  under its row: a segmented Working / Warm-up / Drop set / To failure, an RPE select ("RPE 8 · 2
  in reserve", or Not rated) and a note. Closed, a typed set shows its letter (W, D, F) under the
  number, a warm-up's numbers are muted, and a muted line under the row repeats its type, RPE and
  note. Switching to per set expands the quick numbers into identical sets;
  switching back keeps the heaviest set and the count. The form opens in whichever mode last
  time used.
- **Records and "last time":** `lib/lifting.ts` works them out from the history (est. 1RM
  decides "beat / match / below"; ties and the very first entry are never records). On the log
  form a `.nudge` card under the steppers updates live: neutral for match/below, green title for
  beating last time, orange border and title when the lift would be a new PR. History rows that
  set a record get a "PR" `.tag` and list which records.
- **New PR celebration** (`components/PrCelebration.vue`, `lib/confetti.ts`; Grant, 2026-12-08):
  instead of the green "Logged" toast, a new PR takes over the screen: the loader's dark overlay,
  a huge orange "New PR!" in the middle with the records and the lift under it, and confetti
  bursting from behind the text to fill the screen. It clears itself after about 3 s; a tap
  anywhere or Escape clears it sooner (won a beta trial against waiting for a "Nice!" tap).
  Above the text the mannequin jumps with a fist up, pumps it and throws both arms up (2.1 s, then
  holds; `lib/pr-move.ts`), in the build picked in Settings. It's one picture of 36 frames per build, drawn
  ahead of time (`npm run celebration`), fetched when the form says "New PR if you log this"; if it
  isn't there in time, the text stands alone. Reduced motion: no confetti, the mannequin holds its
  last pose, the text fades in.
- **Home's order** (Grant, 2026-12-28): search and chips, **Weekly summary** and
  **Today's summary** side by side, Favorites, Recent, Browse all with "+ New custom exercise" beside it. The
  summaries and the top 5 should fit an iPhone's first screen (`e2e/home.spec.ts` checks), so think
  twice before adding anything above them. The second button follows the day picked
  below ("Dec 26 summary"), so there's never a second summary link; it's disabled while that day has
  nothing logged. Weekly summary never is.
- **Section heads** (`.section-head`, `.section-link`): a list's heading with one ghost link on the
  right ("View all"), which costs no extra row. A short list shows 5 and links to a screen of its own.
  No long ungrouped lists (Grant, 2026-12-30): Favorites' screen is the top 5 in order, then "More
  you've logged" in closed muscle groups (grouping all of it hid the order). Recent's groups by muscle group, latest first in each and all open at first, since a week
  is short (Grant, 2026-12-28; `components/MuscleGroupSections.vue`, shared with Browse all).
- **Day view:** the segmented **Last 7 days / Today** above Home's Recent. The second tab shows one day and
  is named for it ("Sat, Dec 26"; date field plus ‹ › arrows, › disabled on today). The first is
  rolling, so it isn't empty on a Monday; "View all" covers the same 7 days, and shows only when there are more than 5. When
  Home opens on a day (a routine just started, Back from an exercise), that section comes before Your
  exercises, so the routine's Next is on the first screen. The day is
  in the URL (`/?day=2026-11-21`), and the exercise page's ‹ goes *back* rather than home, so
  leaving an exercise returns to the same day. Use `hide-label` on a DateField when a heading
  already names it (`.sr-only` keeps it for screen readers).
- **Tap to edit:** history rows are buttons that open the edit dialog; the row's detail line
  says "tap to edit".
- **Pro** (`lib/pro.ts`, Grant's Free/Pro split in ROADMAP.md): a free account never meets a
  dead end or a nag screen. Tapping a Pro feature opens the one `UpgradeDialog.vue` ("Part of
  Pro": what was tapped, the price, "Logging and your whole history stay free", focus on
  **Not now**) via `askPro("Routines")`; a Pro section reached by its address shows
  `ProLocked.vue` (a "Pro" tag, one line, "See Pro") in its place. Pro-only options stay visible
  with " · Pro" after their label. The API's 402 opens the same dialog. Go Pro (`/pro`) puts the
  auto-renewal terms directly under Subscribe and links Terms and Refunds; Settings > Plan shows
  the plan in words and opens Stripe's portal for everything else (card, cancel, receipts).
- **Sharing a routine** (`ShareRoutineDialog.vue`, `views/SharedRoutineView.vue` at `/r/<token>`;
  2026-12-10): "Share routine" sits under Save in the routine editor. The dialog says who can see
  what before making a link, then gives each link Copy link, Send… (the phone's share sheet, where
  there is one) and "Turn off link", confirmed in place rather than in a second dialog. The public
  page puts the one primary action, "Add to my routines", above a small body map and the list.
  Signed out, it goes through sign-in and adds it on the way back. Without Pro a routine opens
  read-only: the list, Start (if it came from a link), Share · Pro and Delete.
- **Supersets** (`lib/superset.ts`; Grant, 2026-12-22): exercises done in turns are numbered as
  training programs do (A1, A2; B1, B2), beside plain 1, 2 for the rest, with an accent bar down
  their left edge. In the routine editor a ghost "+ Superset with next" under a row joins it to the
  one below ("✓ Superset with next" when joined; tap to split), and the group's first row names
  it and sets the rounds. It isn't offered for cardio or the same exercise twice. Logging one,
  the banner says "A1, round 2 of 3", the form is one set, and the confirmation card's primary
  button is "Next: …" with Log another beside it. The rest button waits until the round is done;
  before that a muted line says when it comes.
- **Cardio** logs Minutes and Seconds, side by side, and an optional Distance (km with kg, miles with lb), an empty field
  with "Optional" in it (`Stepper`'s `optional`). Entries read "5 km in 25 min · 5:00 /km"; short
  lists leave the pace off. A chart where lower is better (pace) is turned upside down, so up is
  always progress, and its hint says so.
- **Charts** (Grant, 2026-12-28): touching anywhere shows the nearest point's detail, and sliding
  sideways moves between points (Chart.js `interaction`). The shared `.chart` class stops iPhones
  selecting text or magnifying on the long press.
- **Body stats** (`views/BodyView.vue`, `/body`; Grant, 2026-12-08): opt-in health data. Until
  someone agrees, the screen is only the consent card (`BodyStatsConsent.vue`): what's kept, why,
  who stores it, how to undo it, a link to the Consumer Health Data Notice, then **Not now**
  (ghost) and **Turn on body stats** (primary). Nothing else asks for consent, and nothing is
  stored first. Once on: a segmented Weight / Body fat / Height, the add form (a value box with
  its unit beside it, height as feet + inches for lb users, a DateField and Save), then
  `PeriodPicker.vue` (Grant, 2026-12-28): a segmented Week / Month / Year and ‹ › one period at a
  time, shared by the three tabs. Everything under it covers that period, and each stat card says
  what it counts in a small last line: Latest (its date), Change and Entries (the period). The chart
  has the progress chart's style with points placed by date; a year shows monthly averages. The
  Height tab charts BMI, the number only with no category or colour, and always lists every height.
  History rows edit on tap with × to delete, like an exercise's; a year's are folded under
  their months ("December (9)", the month's average, and the exercise list's ›), all closed at first (Grant, 2026-12-28).
  Settings has a **Body stats** switch: on opens the consent card, off is a danger
  `ConfirmDialog` ("Turn off and delete"). That deletes more than one item, but it's the
  person's way to withdraw consent, so it's one confirm, not the type-your-email dialog.
- **Import history** (`views/ImportView.vue`, `/import`; Grant, 2026-12-28): a preview before anything is
  saved. Exercises we don't have come first, titled "Not in our list yet": it's our gap, so never worded as
  the person's mistake or a limit. Every row opens `ImportMatchDialog.vue`. The Import button names what it
  will add and stays in reach at the bottom; a missing unit is asked for, never guessed.
- **Feedback:** errors in `.error` with `role="alert"`; success as a short `.toast`
  (`role="status"`).
- **Landing page** (`frontend/pages/landing.html`, signed out at `/`): the app's tokens, and the
  one place that isn't a phone screen. On a phone it's the app's 560px column: a big headline,
  one muted lead line, one primary **Get started** (again at the end), then a box per feature.
  From 900px (Grant, 2026-12-03: "more like a marketing site") it widens to 1120px: a sticky top
  bar (How it works, Sign in, Get started), the pitch (with the "Free..." note under its button)
  beside the screenshots, full-width
  `--surface` bands, features in three columns, and a centered closing call to action.
  - **Hero slideshow** (Grant, 2026-12-03): the screenshots take turns in the hero, each with its
    own heading, line and link (left-aligned), fading every 3 s; pill buttons under it pick one (accent when
    showing). It holds still under the pointer or keyboard focus and never moves by itself with
    reduced motion (`startSlideshow` in `src/lib/landing.ts`). On desktop the screenshot is
    sized to the window's height so the caption and buttons stay above the fold.
  - **"How it works" links always go on their own line** under the text (`.landing-more`), never
    at the end of a sentence (Grant: the new line gives good separation). In a row of boxes
    they line up along the bottom. Screenshots are real screens in a rounded frame, light and
  dark through `<picture>`, with alt text that says what the screen shows. Plain words, no
  superlatives.
- **Knowledge base pages** (`frontend/pages/`): plain HTML, no Vue, in the app's own tokens
  (read from `src/style.css`). An `<h1>` and a one-line `.lede`, then `<h2 id="...">` sections
  (every h2/h3 needs an id, so it can be deep-linked); `.math` for a formula, `.note` for a
  caveat. Plain language first, the math below it. Links to other pages are absolute and end in
  `/` (`/help/records/#baseline`); the build checks them.
- **Help and legal pages on wider screens** (Grant, 2026-12-10; the `CSS` in
  `frontend/pages/render.ts`): phones keep the app's 560px column, untouched. From 700px the column
  is 680px and an index's pages become a grid of cards, two across. From 900px the page is 980px: an index
  with more than four cards goes three across, and an article sits beside a sticky "On this page"
  list of its h2s (`tocOf`, built from the headings, so there's nothing to keep up by hand). Article
  text stays at 680px however wide the window, because long lines are hard to read. The app's own
  screens stay one phone-width column.
- **Home page speed** (2026-12-10): the main stylesheet is inlined in `index.html` at build
  (`pages/inline-css.ts`), and the hero's first screenshot has `fetchpriority="high"`, the second
  `low`. Keep the first slide the high one if their order changes.
