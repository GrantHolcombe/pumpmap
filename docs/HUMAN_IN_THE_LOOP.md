# Every Rep Has a Spotter

*In the gym, a spotter doesn't lift the weight for you. They watch the bar, know when to step
in, and decide when a set is done. That's how I use an AI coding agent: it moves a lot of
weight, and I decide what gets lifted.*

PumpMap (working name: Overloader) is built with an AI coding agent (Claude Code) as a tool. This log records the calls
I made: where I set direction, steered, corrected or overruled the agent, set its limits, or
weighed a trade-off myself. The code shows *what* was built; this shows the engineering
judgment behind it.

Newest first. Each entry: the situation, what I decided, and why.

---

## 2026-12-28: A missing exercise is our gap, not the user's limit

**Situation:** People can now import their history from Strong, Hevy and FitNotes. Those apps have
exercises PumpMap doesn't, and Free allows five custom ones. The agent's plan kept every log but made
imported exercises past the fifth read-only, and I'd first agreed to it.

**Decision:**
- **An unmatched exercise is a miss on our side.** It comes in as a custom exercise so no history is
  lost, and never counts against the Free limit.
- **Each one is flagged for me.** An email and one command show what's waiting, by how many people
  brought it, never who. I review them and make the good ones official as a priority.

**Why:** Someone moving years of training over shouldn't hit a paywall because our list is short. It also
turns every import into a ranked list of what the catalog is missing, better than guessing.

---

## 2026-12-28: The PR table I decided not to build

**Situation:** The backlog had a planned upgrade: a small table holding each lifter's last entry and
best lifts per exercise, updated with every log. The agent suggested it as a coming ticket. I
doubted it: storing the same facts twice looked riskier than a cache, and it would add work to every
write. I asked for the trade-offs before going further.

**Decision:**
- **On hold.** PRs and "last time" are still worked out from the logs, so there's one source of truth.
- **The ticket says what would reopen it:** that read getting slow for people with long histories, or
  a feature that needs PRs across many exercises at once.

**Why:** The read it was meant to speed up took about 19 ms on the server in the last benchmark, and
the exercise screen needs the full history anyway, so the table wouldn't even replace the request.
A cache that goes wrong expires; a table that misses an update stays wrong until someone repairs it.
Edits, deletes, routine runs and catalog merges all change logs, and a new weigh-in can change past
PRs on bodyweight lifts without touching one. The trade-off is that the read grows with a lifter's
history, so it's the number to watch.

---

## 2026-12-23: Rate limiting without Redis

**Situation:** The plan was to move rate limiting to Cloudflare or Redis and add a general API limit. A
capacity test came first: the API held 150 requests a second with no slowdown, and what gave way at 200
was Lambda starting new copies, not the database.

**Decision:**
- **A Cloudflare rule for the general limit**, per IP address, sized from the measured ceiling.
- **Sign-in limits stay in Postgres.**
- **No Redis yet.** My one argument for it was the experience, so I had the agent check the other place
  it was planned, the week summary cache, before deciding. If that ever needs it, rate limiting can follow.

**Why:** The slowest of those reads spends about 24 ms in the database, so a cache would add a service, a
secret and invalidation bugs to save almost nothing. A limit inside the app also can't protect Lambda: a
refused request has already used a copy. The trade-off is that the limit is per address, not per person.

---

## 2026-12-23: One 3D model draws every body in the app, without 3D on every screen

**Situation:** The exercise demos used a 3D mannequin while the body map was a separate hand-drawn
SVG, so the two didn't match and every anatomy change had to be drawn twice.

**Decision:**
- **One source:** the body map's art is generated from the mannequin and its muscle outlines, for
  both figures.
- **Still static SVG:** generated ahead of time and committed, not live 3D in the body map.
- **Side by side before replacing:** nothing changed in the app until I'd compared the old and
  generated art. First I had the second figure's muscles redrawn, since both bodies shared one set
  and looked too alike, and kept its body shape as it was when the agent changed that too.

**Why:** Summaries and shared links should open fast on any phone, and a heat map reads best flat,
front and back together. A test fails if the model and the art drift apart, so they can't fall out
of step again.

---

## 2026-12-22: Rest alerts: what waits when the phone and the server can't

**Situation:** A locked phone stops the app's rest timer, so the server has to send a push when
the rest ends. But the API runs on Lambda, which can't wait two minutes by itself. The agent laid
out three ways to do the waiting, with what each would cost.

**Decision:**
- **An SQS delay queue**, over an alarm in the Cloudflare Worker or one-time EventBridge
  schedules.
- **Free, not Pro.** The rest timer is already Free.

**Why:** Schedules can fire up to a minute late, which is useless for a 90-second rest. The Worker
is accurate, but it's pasted in by hand, outside the tested deploy, and I don't want app logic
there. The queue is accurate to about a second, its 15-minute limit matches the longest rest, and
the sign-in email and webhook queue on the backlog can follow the same setup. An alert that stops
at the lock screen would feel broken, not limited, so it isn't something to charge for.

---

## 2026-12-17: Exercise demos: showing which muscles to feel

**Situation:** The demos showed how a lift moves, but not where to feel it. The catalog already
listed every exercise's primary and secondary muscles for the body map.

**Decision:**
- **Light the working muscles on the mannequin:** primaries in the accent colour, secondaries
  in a lighter shade, glowing most mid-movement, lowering and lifting alike. That's a
  mind-muscle cue, and it uses data the app already had.
- **Trial it on one batch first.** I had it built on the presses (12 exercises) and watched it
  animate on my phone before keeping it. Because the glow reads the catalog, the finished
  batches get it too and only need a look at the end.
- **Fix what reads wrong, even when small.** The first chest region looked like a vest across
  the whole torso. I asked for the pecs instead, and it now sits below the collarbones and
  stops at the armpits.
- **Make the highlight match the anatomy** (2026-12-22). When the smooth mannequin gained visible
  muscles, I picked the stronger of two trialled looks and asked for the highlights to follow the
  same outlines. Shape and glow now come from one drawing, so they can't drift apart, and the
  blocky per-vertex regions are gone. It added 3 KB to the download and left the model alone.

**Why:** Coaches cue where to feel a lift as much as how to move. Reusing the body map's
regions keeps the two screens consistent, and trialling on one batch kept the cost low if it
hadn't worked.

---

## 2026-12-17: Exercise demos: stopping a tweak loop and prototyping instead

**Situation:** The first demos were a hand-built 2D SVG figure posed from joint angles. Each
round of feedback I gave (hips like love handles, bumpy joints, hands not on the bar, a
dumbbell turned the wrong way) got fixed, but the next pose broke something new, with 96 more
exercises to go.

**Decision:**
- **Stop tweaking and question the approach.** The number of corrections was the signal: it
  wouldn't scale to the catalog. I asked for reference material instead of more fixes.
- **Turn down sources I couldn't stand behind.** Drawings under CC BY-SA with inconsistent
  frames and unclear origins were out. So was pulling motion from YouTube videos, which the
  site's terms forbid. Videos and coaching pages are fine to read for cues, not to copy.
- **Prototype two ways side by side** before committing: the 2D renderer driven by a 3D
  skeleton, and a CC0 rigged 3D mannequin (three.js) on the same skeleton. I picked the
  mannequin, then set the bar it had to clear before moving it into the app: feet flat on
  the floor in a deep squat, and hands wrapped around the bar, not the bar through the palm.
- **Cues become tests.** Every pose cites the coaching cues it follows (ExRx and others), and
  each cue that a skeleton can show is checked through the whole rep, e.g. "the bar stays over
  mid-foot", "thighs past parallel at the bottom", "elbows and wrists at shoulder height".
  Pinning the feet and solving for the hips made the squat pass. A new pose has to pass too.

- **Render on the phone, not ahead of time.** Prerendering each demo to video on my PC would
  drop the 3D library from the phone entirely and save battery, and I weighed it seriously. I
  kept live rendering because it can switch views (side and front for complex lifts) and show
  more body builds without multiplying files. Prerendering is an optional Backlog card for if
  phones struggle or people complain, by which time we'll know which views, colours and builds
  are worth rendering.
- **Load the demo lazily, then warm it.** The 3D code isn't installed with the app; it's cached
  the first time a demo opens, and fetched quietly when the phone is idle, skipping data saver
  and very slow connections. Installs stay small, and demos still work offline before their
  first open.

**Why:** A figure that needs hand-tuning per pose costs more with every exercise, while a real
body model gets anatomy right for free and leaves only the poses to get right. Tests on the
cues mean the next 96 poses can't quietly drift from good form, and the sources keep it honest.
The mannequin costs 150 KB gzipped, so it loads only when a demo is first opened.

---

## 2026-12-16: A 7× catalog, our names first, and what it cost

**Situation:** The catalog had 98 exercises. Hevy has 400+, Fitbod over 1,000. free-exercise-db
has 887 public-domain entries, but many of them are stretches, foam-rolling drills or strongman
events, and many repeat lifts we already had under other names ("Barbell Bench Press - Medium
Grip" for Bench Press).

**Decision:**
- **Import all of it, minus a short list:** stretching, foam roll, strongman and stability-ball
  work. The app is about strength, not stretching or balance, for now. Medicine ball stays, as
  new equipment, because wall balls and slams are common in CrossFit and HYROX.
- **Our names win.** A reviewed matches file maps dataset entries onto our 98, so "Bench Press"
  stays "Bench Press" and never sits next to a near-copy. The catalog sync now refuses
  near-duplicate names outright, so a later edit can't bring one back.
- **Our own exercises first.** In search and in each muscle-group section, our 98 list before
  the imported ones, so an open Legs starts at Back Squat, not "Alternate Leg Diagonal Bound".
- **Fold, don't duplicate, people's own exercises.** A few custom exercises now had a catalog
  twin. A script moves their history onto the catalog exercise, and only for the ids I pick.
- **Measure the cost** with the same k6 run as before, and change nothing else in that run.

**Result:** 98 → 727 exercises. The list call went from 107 to 226 ms (p50) and from 17 to
199 KB (about 12 KB gzipped). The database share barely moved (6 → 9 ms): the time is the API
building 727 rows. That points at the next two fixes, cheaper serialization and caching the
catalog at the edge, and gives each a number to beat.

**Why:** A bigger catalog helps new users find their lift, but only if it doesn't bury the lifts
everyone does or slow the app down quietly. Our names, ours-first ranking and a before/after
number keep both in check.

---

## 2026-12-16: Muscle data before the import, and one "shoulders"

**Situation:** The body map shades one coarse muscle group per exercise. I wanted primary and
secondary muscles (bench press partly working the shoulders), and the next big card imports about
800 exercises from free-exercise-db, which tags 17 muscles but has a single "shoulders": no
front, side or rear delts.

**Decision:**
- **Data first, art later.** I split the old card: store the muscles now, so the import writes
  them once, and redraw the body map only after the catalog has grown.
- **Keep one "shoulders".** Splitting the delts would mean hand-sorting every imported shoulder
  exercise. If the detailed body map needs delt heads, that card can split them for the lifts
  that need it.

**Why:** Matching the source's list lets 800 rows import as they are instead of being tagged
twice. A test now checks each exercise has a primary muscle inside its old group, which caught
one disagreement in the hand-tagging (Sumo Deadlift) before it shipped.

---

## 2026-12-15: Features first, but measure before the catalog grows

**Situation:** I reordered the board so every remaining feature comes before the speed work
(benchmarks, edge caching, Redis). My reasoning: optimizing features that might still change is
wasted effort. When I asked for a review of the new order, the agent pointed out a catch. The
next feature, importing free-exercise-db, grows the catalog from about 90 exercises to about 900,
and the app downloads the whole list on every visit. If the first measurement happens after that,
there's nothing to compare it with.

**Decision:**
- **Benchmark first.** Per-route p50/p95 and a k6 baseline now come before the catalog expansion.
  Measuring is cheap and doesn't break "features first", because it changes nothing.
- **Then expand, then measure again**, to see what a 10× catalog costs.
- **Optimize last**, against that number (edge-caching the catalog is on the board), and report
  how much of the loss it wins back.
- **Rate limiting moved ahead of the Pro launch.** It had been grouped with the speed work, but
  it's a security control, and it should be in place before taking live payments.
- **Fix what the baseline found, one change per run** (2026-12-16). The baseline turned up
  something nobody was looking for: `/api/workouts` ran 21 queries a call and
  `/api/exercises/recent` 11, one per item (an N+1). I had that fixed before the catalog work, so
  each k6 run measures exactly one change and the catalog's cost isn't mixed up with an unrelated
  speed-up. The fix ships with a test that pins each list route's query count and fails if it
  grows with the data; it failed against the old code (7 to 27 queries) before it passed.
- **Fix the serializer before caching it** (2026-12-16). The run after the expansion showed the
  database was only 9 of the list's 93 ms in the API; the rest was Python checking each of 727
  rows twice against response models. Edge caching alone would have hidden that on most loads
  and still paid it on every cache miss, so I put the cheap server fix first, as its own k6 run:
  build the rows in one pass, with a test that the JSON stays byte for byte the same. Then the
  edge caching run measured only what caching added.

**Why:** "I made it faster" means little without numbers. Measuring before, after the expansion
and after the fix gives a three-point story: the baseline, the cost of growth and what the
optimization recovered. Measuring first also paid off before any of that: it found the N+1.

**Results (all 2026-12-16):** baseline p50/p95 for `/api/exercises` 103.5/124.3 ms end to end,
15.4/23.2 ms in the API (payload 17.3 KB); N+1 fix: `/api/workouts` 21 to 8 queries, API time
p50 96 to 50 ms, 186 to 142 ms end to end, and `/api/exercises/recent` 11 to 4 queries, 50 to
25 ms in the API; after the expansion to 727 exercises 225.5/359.6 ms end to end, 93.1/121.0 ms
in the API (payload 198.6 KB), with the database only 6 to 9 ms of it; after building the rows
in one pass 147.1/221.2 ms, 26.3/42.6 ms in the API; after edge caching the per-user part is
110.5/128.3 ms, 18.4/26.9 ms in the API and 1.5 KB from the Lambda, and the shared catalog comes
from Cloudflare in 44.7/64.7 ms (every request a cache hit). The optimization won back all of
the growth's cost for a normal open, with 7.4x the exercises. Details in `docs/PERFORMANCE.md`.

---

## 2026-12-10: A training trend that doesn't cry wolf

**Situation:** Next for the body map was comparing each muscle group's recent work with its usual. My
card set the method: the research's 7-day and 28-day averages, one divided by the other.

**Decision:**
- **Trend, not risk.** Plain words ("Above usual"), no red and no "danger zone". The help page says
  that using this ratio to predict injuries is disputed.
- **Smooth it.** Before building, the agent simulated my formula: someone training legs once a week,
  changing nothing, would read anywhere from 0.45 to 1.64 depending on the day they looked. I
  chose to average both sides over 7 days, so a steady routine always reads "About usual".
- **Accept slower reactions.** A doubled week reads 1.34 rather than 2, so the five labels' cutoffs
  were set from simulated weeks.
- **Pro.** The body map stays free; analysis on top of it is what Pro sells.

**Why:** A label that changes when your training hasn't is worse than none, and people stop
believing it. A published formula still has to be checked against how people really train.

---

## 2026-12-10: Faster tests by moving the database, not by running fewer tests

**Situation:** The full API test run had grown to 12 minutes on my PC. I asked for the tests to be
split by area, so a change would run only its own tests.

**Decision:**
- **Measure before building.** The agent timed each suite: the same API tests took under 20
  seconds in CI. The time was going to network trips to the cloud test database, not to the tests.
- **Drop my own plan.** Run the tests against a local Postgres in Docker, the same image CI uses,
  and put splitting on hold. The run went from 12 minutes to 19 seconds with every test kept.
- **Guard the wipe.** The tests erase their database and I was changing which one that is, so they
  now refuse any database not named as a test one.

**Why:** Splitting would have meant maintaining a map of which tests cover which code, and a mistake
in it skips tests without anyone noticing.

---

## 2026-12-10: Sending a routine is Pro, receiving one is free

**Situation:** Routines are the main Pro feature. Letting people share one by link could spread
the app, but only if the person who gets the link can use it.

**Decision:**
- **Sending is Pro, receiving is free.** Any account can add a shared routine and log with it;
  editing it follows the usual Pro rule.
- **Accept the exploit.** One subscriber could hand routines to friends who never pay. I'd rather
  have that than a link that ends at a paywall.
- **The public page shows the routine and nothing else:** no sharer name, email or account.
- **The link is live, the copy isn't.** The sharer can fix or turn off the link; what someone
  added stays theirs.

**Why:** Every link is an ad from someone the reader trusts, and using a real routine shows what
Pro is better than a feature list does. Anyone who passes routines around is bringing in users.

---

## 2026-12-10: The body map's decay follows the research, and covers the last 7 days

**Situation:** The week's body map weighted older sets with a straight line I'd picked early on
(x1 today, 0.1 less each day, so six days ago counted 0.4). It worked, but it had no basis, and
the planned acute vs long-term view needs a decay that holds up.

**Decision:**
- **Use the exponentially weighted moving average** from training-load research, and cite the
  paper by name on the help page: Williams, West, Cross & Stokes (2017), *Better way to
  determine the acute:chronic workload ratio?*, Br J Sports Med 51(3):209–210. For a 7-day
  acute window, λ = 2/(N+1) = 0.25, so each day back counts x0.75 (1, 0.75, 0.56 … 0.18; a
  half-life of about 2.4 days, in line with the usual 48–72 h recovery guidance).
- **Run the window as a Beta experiment first,** rather than choosing on paper: this week Monday to
  today (fits the week summary) vs the last 7 days (what the math means). Past weeks stay Monday
  to Sunday in both.
- **The help page quotes the app's own numbers** (table and chart built from the code), and still
  says it's a guide, not medical advice, and that sets don't capture intensity.

**Why:** A published method is easier to defend than a number I made up, and the acute:chronic
view built on it next will be comparable to how coaches measure load. The window looked like a UX
question the math couldn't settle, so I set it up to be decided by use.

**Result (same day):** The last 7 days won, and I retired the experiment. Once the trend against
your usual was built on 7 days too, a map that emptied every Monday made no sense: legs on Sunday
aren't gone the next morning.

---

## 2026-12-10: Every day gets a summary, and the namesake feature is free

**Situation:** Seeing a session as a whole meant grouping its entries into a named workout by
hand, after logging. Its summary (totals, muscle groups, the body map) was planned as Pro, and so
were the week summary and the body map itself.

**Decision:**
- **Drop manual grouping.** Every local calendar day gets a summary automatically (`/day/:date`),
  named after the routine run that day ("Push", or "Push + Pull") or by the date. Old
  `/workout/:id` links open their day.
- **Summaries and the body map are Free.** Day, week and the body map moved out of Pro; Pro keeps
  the extra charts, routines and unlimited custom exercises.
- **Keep the workout table, but only as an internal routine-run record**, with no naming or UI:
  it's how a routine knows what's next. Existing rows are left alone and exports keep the field.
- **A day is the phone's calendar day.** A session past midnight splits in two; rare, and it keeps
  the logic and the mental model simple.

**Why:** The app is named after the pump map, so the screens that show it should lead, not sit
behind a chore and a paywall. A step nobody wants to do between sets doesn't get done, so the
summary has to build itself. Pro stays about extra analysis and convenience, and the "free
forever" line (your log and what it shows you) gets clearer.

---

## 2026-12-09: The second body map figure describes the drawing, not a gender

**Situation:** My card asked for a female version of the Acute load body map, picked in Settings
as Male / Female. The agent drew the figure and wired the setting with those labels, storing
`male` / `female` on the account. Mid-build I stopped it: the choice only picks a drawing, so
nothing about it should read as asking someone's sex or gender.

**Decision:**
- **Name the figures by what's drawn:** Settings > Body map figure, with "Broader shoulders" (the
  default) and "Wider hips". The agent suggested these labels after I asked for neutral wording.
- **Neutral all the way down:** the stored values (`shoulders` / `hips`), the API and the code
  use the same words, not just the UI copy, so a future feature can't quietly start treating the
  column as gender data.
- **Say so where it's promised:** the Privacy Policy lists the setting as a display choice used
  for nothing else, and the help article explains it.

**Why:** It's a visual preference, and gendered labels would exclude people or make them answer a
question nobody asked. Changing it before the first commit meant one migration instead of a later
rename of data already in production.

---

## 2026-12-09: Volume for bodyweight and assisted lifts measures what you control

**Situation:** At the gym I noticed the app had assisted pull-ups backwards: logging *more*
assist showed *more* volume, and pull-ups at body weight showed none. My card said to count body
weight as the load (minus the assist on assisted machines) and to flip records so less assist is
better. Building it raised three trade-offs; the agent laid out options and I picked.

**Decision:**
- **Each entry uses the weigh-in from its own day,** not the latest one, so a new weigh-in never
  rewrites months of past volume.
- **A share of body weight per exercise,** not all of it: pull-ups and dips 100%, push-ups about
  64% (the published estimate), inverted rows about half; sit-ups and leg raises stay sets-only.
  It's a CSV column, so a better number is a one-line change.
- **Records follow what the lifter changes.** Assisted machines get "Least assist" and bodyweight
  exercises "Heaviest added weight", and est. 1RM and volume are compared at one body weight. So
  gaining 5 lb never turns an unchanged set into a PR, and losing it never takes one away.

**Why:** A training log is for spotting progress. If body weight moves the numbers by itself,
the chart and the PR badge stop meaning "you got stronger". Volume still reflects the real load
for the week's totals, but the records reward only what was earned at the bar.

---

## 2026-12-08: Body stats are health data, so they're opt-in

**Situation:** My gym notes asked for logging body weight, body fat % and height with trend
charts. When I wrote the card, I asked whether storing them had privacy or legal consequences.
They do: under Washington's My Health My Data Act and similar laws in Nevada and Connecticut, body
measurements are consumer health data, which needs opt-in consent, its own notice and deletion
on request. HIPAA doesn't apply, but these laws cover apps. I held the card until I'd reviewed
the consent wording and the policy changes, rather than letting the feature ship first and the
paperwork follow.

**Decision:**
- **Off by default, consent first.** The app asks before anything can be stored, and the API
  refuses every body-stats call until it has a consent on record. The record keeps the time and
  the **version** of the wording agreed to, so if the wording changes, everyone is asked again.
- **Turning it off deletes the data.** Withdrawing consent and deleting are one action (behind a
  confirm), rather than "off" quietly keeping old measurements.
- **A separate Consumer Health Data Notice**, linked from the landing page footer as the
  Washington law asks, not just a section in the Privacy Policy. The policy was updated in the
  same change.
- **Free, not Pro.** It's basic logging, and volume for bodyweight exercises will depend on it.
- Body stats never go into logs or emails, and a test checks that the values never reach the
  logs.
- **Name kinds of providers, not vendors.** The agent's drafts named the hosting stack in the
  consent text and notices. I had every public page list categories ("cloud hosting", "email
  delivery") instead, keeping only Stripe by name because people use its checkout pages
  directly. The laws ask for categories, a published vendor list helps attackers aim phishing
  and probing, and changing providers later won't mean rewriting the policy. Anyone can still
  ask us for the names.

**Why:** Privacy rules are cheapest to follow while the schema is still being designed:
consent, export and cascade-delete fit into the first migration rather than being retrofitted
onto live data. Versioned consent is a small column now that avoids not knowing later who agreed
to what.

---

## 2026-12-04: Locked out of my own account by the sign-in rate limit

**Situation:** While debugging the iPhone's one-tap code suggestion, I signed in over and over.
The next morning I still couldn't get a code, and I flagged it as a bug, not just a limit doing
its job.

**What was wrong:** The 10-codes-a-day limit used a rolling 24 hours and counted every code,
including the ones I'd used to sign in successfully. Its message said "wait a few minutes", so
it hid a lockout of up to a day.

**Fix and prevention:** A successful code sign-in now starts the address's count over: it proves
the inbox belongs to whoever is asking, and the limit exists to stop someone flooding another
person's inbox. Unused codes still count, and the per-network limit is unchanged. Both
timestamps come from the database's clock, so drift between the API and Postgres can't skew the
count. Each limit now says how long to wait. Tests cover the reset, the codes that still count,
and the daily message.

---

## 2026-12-02: Quick-pick weights in per-set mode

**Situation:** Logging per set, I tapped a quick-pick weight and only the bottom set changed.

**What was wrong:** It worked as built, but the design was the problem. In per-set mode a pill
filled whichever set's weight box you had last tapped, or the bottom set if none. Nothing on
screen showed which set that was, and choosing one meant tapping its box, which opens the phone
keyboard: the thing the pills exist to avoid.

**My call:** Pills fill every set until you pick one. Tapping a set's number picks that set
without the keyboard, highlights it, and pills fill only that set until you tap it again.

**Resolution (PR #16):**
- The set numbers are now buttons; the chosen one shows in the accent color, and a line under
  the pills says what they'll fill ("Fills every set..." / "Fills set 2...").
- Removing a set keeps the same set chosen, or goes back to every set if you removed it.
- Component tests for choosing, un-choosing and removing, and the Playwright quick-pick test now
  covers per set (fill all, then pick set 1 and fill only it). The help article and style guide
  say the same.

**Why:** A feature can pass its tests and still be wrong if what it does isn't visible. The rule
I take from it: a control that acts on "the current item" has to show which item that is.

---

## 2026-12-02: A Back-button loop, fixed and then made impossible

**Situation:** Using the app, I found I could get stuck: from an exercise I opened its progress
chart, pressed Back to the exercise, pressed Back again expecting the home screen, and landed on
the chart again. The two screens sent me back and forth with no way home except the browser.

**What was wrong:** The chart's Back didn't go back. It opened the exercise as a new page, so the
exercise thought it had come from the chart, and its own Back returned there. Each button did
something reasonable on its own; it was the pair that looped, which is why a quick click-through
missed it.

**The fix (PR #14):** The chart's Back now really steps back, and per my call an exercise's Back
never leads to its own chart (the chart has its own button on that screen). A Playwright test
reproduces the loop and fails on the old code.

**Preventing the next one (PR #15):** Fixing it once wasn't enough; I wanted this class of bug
caught while planning, not found in use. My first idea was navigation flowcharts for every
screen. Talking it through, a hand-drawn chart wouldn't have caught this bug (two screens linking
to each other looks normal) and would drift from the code. The established answer is
hierarchical "Up" navigation, as Android and iOS use: Back means up a level, never sideways or
down. I decided to adopt it in three parts:
- **Each screen declares where Back may go** (`frontend/src/routes.ts`), and one shared Back
  button follows those rules. No screen writes its own Back any more, which is where the bug
  lived.
- **A test fails on a loop:** it checks every screen has a Back rule and that following Back
  always reaches Home. Reintroducing the old loop makes it fail.
- **The flowchart, generated:** `npm run nav:diagram` draws `docs/NAVIGATION.md` from the routes
  and the views, and the test fails if it's out of date. New screens get their route and Back
  rule first, and we review the chart before building.

**Why:** Fixing a bug is the minimum. The step after is asking how the mistake happened and
changing the process so it can't recur: here, turning "remember to check Back" into a rule the
build enforces.

---

## 2026-12-02: The loader that only worked in dev

**Situation:** On both my PC and my phone, the loading screen only faintly pulsed instead of
running its animation (the barbell climbing past its two arrows). The loader has a
reduced-motion fallback that pulses, and that had come up as the likely explanation, but I'd
never turned that setting on, so I didn't accept it and asked for the real cause.

**What was wrong:** It worked locally and broke only in the production build. The barbell and
arrows shared one animation rule (speed and loop) with each part's movement named in a separate
rule. The build's CSS minifier (Lightning CSS) rewrote the shared rule to `animation: none`,
which threw away the timing and the loop. The only thing left running was the quick fade at the
end of each cycle: the "pulse". Dev doesn't minify CSS, so the bug never showed there, and
reduced motion really was off (the browser reported `no-preference`).

**Resolution (PR #13):**
- Ruled out the setting first, so we chased the right thing.
- Compared the source CSS with the built CSS in `dist/`, which showed the rewrite.
- Each part now carries its full animation, name included, so there's nothing for the
  minifier to merge. Checked in the built CSS.
- A regression test minifies the component's CSS the way the build does and checks every part
  still loops. It fails on the old CSS and passes on the fix.

**Why:** A small, front-end-only bug, but a typical one: "works on my machine" because dev and
production don't run the same pipeline. Noticing it in real use, not settling for a plausible
explanation, and pinning it with a test that reproduces the production step is how I want any
bug handled, not just this one.

---

## 2026-12-02: The knowledge base brings the static-page build with it

**Situation:** The knowledge base card needed public pages built with the app, which was the
Legal pages build setup (still in Backlog). Separately, I wanted the Ski Erg in the cardio
machines.

**Decision:**
- **Build the setup now, in the knowledge base PR**, instead of waiting for the legal pages.
  The legal pages will reuse it.
- **Add the Ski Erg** to the cardio machines before that PR merges.

**Why:** One page pipeline for help and legal means one look, one set of checks, and the legal
pages become just their text when their turn comes.

---

## 2026-12-02: How the Up next cards ship

**Situation:** Four cards were up next (support email, rest timer, cardio, knowledge base), and
the agent asked how to ship them and about the open product calls.

**Decision:**
- **One PR per card**, each reviewed and deployed on its own.
- **Support email:** `support@pumpmap.app` forwards to my inbox through Cloudflare Email Routing
  (free), rather than adding the domain to Google Workspace.
- **Rest timer auto-start** after "Log it" is a **Beta experiment**, not a setting yet, so I can
  live with it before deciding. *Outcome (2026-12-04):* after trying both, I kept starting it
  with the Rest button, and the experiment was retired.
- **Cardio logs time only.** Distance is left out for now.

**Why:** Small PRs keep each deploy easy to check and roll back. Forwarding costs nothing, and
replying as support can be added later. Auto-start changes how logging feels, and the beta switch
lets me try it before it's a real setting. Distance can be added later without a rewrite.

---

## How I work with the agent

Carried over from [Setups.Bike](https://github.com/GrantHolcombe/setups.bike):

- **No secrets in chat.** Passwords, keys and connection strings never pass through the
  conversation. I put them in `backend/.env` or the provider's console myself.
- **I approve every deploy and every delete.**
- **Local first.** Changes are checked on localhost before anything ships.
- **Docs stay current.** Roadmap, database notes and the style guide change in the same commit as
  the code, and the work is tracked on a private GitHub Project board.

---

## 2026-12-02: The app is called PumpMap

**Situation:** "Overloader" was a working name, and a competitor already uses it. The final name
needed free app-store names, a domain, and no close competitor in a quick search.

**Decision:**
- **PumpMap, at pumpmap.app.** The agent checked about 150 candidates against the .com, .app,
  .fit and .fitness registries, the App Store and Google Play, and the USPTO trademark search.
  The shortlist was PumpMap, Rackside and PR Spree.
- **Catchy beats descriptive.** The agent pointed out that muscle heat maps aren't unique (Fitbod
  and Hevy have them), so the name brands one feature rather than what sets the app apart. I
  chose it anyway: a name people remember is what gets them to the landing page, and the landing
  page can sell the whole feature set.
- **Known neighbor:** no PUMPMAP marks, but Arnold Schwarzenegger's company holds PUMP CLUB.
  pumpmap.com is held (since 2006, no site), so .app is the home; .fit and .fitness are optional
  redirects. Rackside lost on domains: rackside.com is for sale at about $6.5K, and rackside.app
  was registered by someone else in June 2026.
- **Registered and DNS kept where the others are:** domain in Route 53 (registered by me), DNS on
  Cloudflare, and the Route 53 hosted zone deleted the same day so it doesn't bill.

- **Rename everything, now, in one go:** the agent proposed keeping old storage keys and moving
  AWS later to spare existing users a sign-out. I overruled it: the only users are my wife and
  me, which is exactly why the rename happens this early. Repo, AWS stacks and IAM roles, the
  Worker, Neon project, database and role, Resend domain and storage keys all became `pumpmap`.

**Why:** Recall drives the first visit; features drive the second. And a rename is cheapest
before there are users to break.

---

## 2026-12-02: Acute load matches its page, and fresher work counts more

**Situation:** Acute load sat on the week and workout summaries but measured its own five-day
window, so a workout's card showed other sessions and a past week's card reached outside the
week.

**Decision:**
- **Same scope as the page:** a workout's card covers only that workout, the week's card only
  that week. Shading became load (sets per group, relative to the most-trained group), since
  "how recently" means nothing inside one session.
- **Freshness on the week view:** each set is weighted x1 on the day it's measured from (today,
  or a past week's Sunday) and 0.1 less per day before. The agent pointed out that acute load is
  normally measured with a decaying average (the acute:chronic workload ratio); I picked the
  simple linear curve, which can be tuned later through the Beta experiments.
- **Explain it in the app:** a one-line note now, a knowledge-base page and a fuller landing
  page as backlog cards.

**Why:** A summary should describe what's on the page, and for the week, Sunday's legs matter
more to tomorrow's session than Monday's chest. I want to hear about established standards when
they exist, then make the call.

---

## 2026-12-01: Tests grow with the app

**Situation:** The app had API tests against a real database and unit tests for its logic, but
nothing tested the screens: every UI change was checked by the agent clicking through it, or by
me at the gym.

**Decision:**
- **Add Playwright end-to-end tests and Vue component tests now**, while the app is small.
- **Every feature brings its tests in the same change**, at the right layer (API, logic,
  component, browser flow), instead of chasing coverage after the fact.

**Why:** It's better to start the suite early and grow it alongside new features than to try to
get coverage after the fact, when it means reverse-engineering behavior nobody remembers deciding.

---

## 2026-11-27: Finishing Phase 1 in the order I'll feel it at the gym

**Situation:** With the app live on my phone, the agent proposed an order for the rest of
Phase 1: the iPhone zoom bug, the offline queue, then routines and the plate calculator before
the muscle-group volume and heat map.

**Decision:**
- **Fix what bites at the gym first:** rapid + / − taps were zooming the page, and gyms have dead
  spots, so the zoom fix and the offline logging queue go first, together.
- **Analysis before convenience:** I moved muscle-group volume and the heat map ahead of routines
  and the plate calculator. The heat map reuses the volume work, so they ship back to back.
- **Merge and suggest wait** until there are other users to need them.

**Why:** Volume and the heat map make the Pro plan's "insight" side real, and they come straight
from data I'm already logging. Routines are worth designing after a few weeks of real sessions
show how I actually train.

---

## 2026-11-27: Deploys I don't have to babysit

**Situation:** The first production deploy worked, but it took a lot of back and forth: the deploy
workflow updated the function directly, so the CloudFormation stack's image tag went stale, and
any later stack change by hand would have rolled the code back unless I typed in the live image
ID. I said I didn't want to manage image IDs (or secrets) by hand on every deploy.

**Decision:**
- **Deploys go through CloudFormation:** the workflow runs `cloudformation deploy` with only the
  image tag changed. Every other parameter, the secrets included, keeps its value, so the stack is
  always the truth and template changes ship with the code.
- **No new power for GitHub.** Its role only starts the stack update; CloudFormation applies it
  with a narrow service role that can manage just that function, and every IAM role moved into
  the registry stack, which only I deploy as root. CI can ship code but can't change what the API
  is allowed to do.
- **Automatic on push to `main`:** backend changes deploy the API, frontend changes deploy the
  app, docs don't deploy. Rollback is one run of the workflow with an older image tag. The agent
  still asks me before it pushes to `main`.

**Why:** A deploy should be one action that can't leave the system half-updated. Making it
automatic was only acceptable once the automation couldn't widen its own permissions.

---

## 2026-11-27: Test it at the gym before the name is final

**Situation:** I want to use the app at the gym now, but the name will probably change (a
competitor has it), so buying a domain would be premature.

**Decision:** Host it at `overloader.hiregrant.today`, a subdomain of my portfolio's existing
Cloudflare zone, with sign-in emails from `send.hiregrant.today` through Resend, instead of a
throwaway URL or a test-only login. I turned down a production "test login" back door.

**Why:** It's the real production setup (HTTPS so the PWA installs, Cloudflare in front, real
email sign-in), so moving to the final name later is a DNS and Worker-route change, not a rebuild.

---

## 2026-11-26: Containers, but at Lambda prices

**Situation:** Time to choose where the FastAPI server runs. Containers appealed to me for the
portfolio, so I had the agent price ECS/Fargate from AWS's current price list.

**Decision:**
- **Not Fargate, for now.** About $11/month at minimum, or about $35 with a load balancer, for an
  app with no users yet.
- **I asked whether launching on Lambda would lock us in,** and for cheaper container hosts.
  Checking those turned up that App Runner closed to new customers in April 2026, and Fly.io
  would run about $2-4/month.
- **Lambda running the API as a container image,** behind a Function URL with Cloudflare in front,
  like my contact form. FastAPI stays exactly as it is; one Docker image runs on my machine, on
  Lambda today, and on Fargate or Fly.io later if traffic ever justifies an always-on server.

**Why:** It gets the container work (Dockerfile, registry, image builds in CI) into the portfolio
at about $0/month, keeps everything in the AWS account I already manage, and leaves the move to
"real" containers a deploy change rather than a rewrite. The cost is a cold start of a second or
two after idle time, which is fine for a lifting log.

---

## 2026-11-26: Personal custom exercises, and a catalog I can edit as feedback comes in

**Situation:** Before starting custom exercises, I checked two things: whether they'd be shared
with other users, and whether the standard exercise list would be easy to change once real users
start asking for additions and removals.

**Decision:**
- **Custom exercises are personal,** visible only to the person who made them. Shared ones would
  need moderation (duplicates, typos, worse), and people name their own gym's machines.
- **The standard list became one CSV file** with a sync command, instead of a new migration for
  every change. My question exposed a gap: removing an exercise wasn't safe, because logs point
  at it. So removed exercises are now *retired* (hidden, history kept), and renames carry
  everyone's history with them. Merging duplicates is a board card for when feedback calls for
  it.

**Why:** The catalog will change based on what users ask for, so updating it has to be routine,
and it must never cost anyone their training history.

---

## 2026-11-26: Freemium, and where the paywall goes

**Situation:** Before Phase 1, I decided Overloader should make money the same way Setups.Bike
does: a free tier and a Pro subscription through Stripe. I asked the agent for options on what
a usable free tier looks like and what's worth paying for, and for tickets covering terms,
privacy and the rest of the legal work.

**Decision:** I approved this split (proposed by the agent, in `docs/ROADMAP.md`):
- **Free, unlimited:** logging, the full catalog, history, the top-weight chart, PR badges,
  offline and per-set logging, CSV export and account deletion.
- **Pro, $2.99/month or $24/year** (same as Setups.Bike): advanced charts (est. 1RM, volume,
  ranges), muscle-group volume, routines, unlimited custom exercises (free gets 5), and a plate
  calculator.
- The Setups.Bike rules carry over: limits enforced in the API, nothing deleted when Pro lapses,
  billing behind a kill switch and tested in a Stripe sandbox first.

**Why:** The free tier has to be genuinely useful every day or nobody builds the habit that
makes Pro worth buying. Charging for analysis and convenience, never for someone's own data,
keeps the paywall fair and avoids privacy-law problems with export and deletion.

---

## 2026-11-26: Reviewing the agent's defaults instead of inheriting them

**Situation:** To get a working app quickly, the agent picked several defaults while scaffolding
and listed them on the roadmap as open for review rather than treating them as settled.

**Decision:** I went through each one and kept all four:
- **Sign-in lasts 30 days,** not Setups.Bike's 7. Re-entering an email code at the rack is
  friction, and the token only opens your own lifting log.
- **One weight × reps × sets row per entry** stays the main way to log. Per-set detail (drop
  sets, pyramids) stays an optional Phase 1 feature.
- **One chart point per day,** so logging an exercise twice in a session doesn't make the trend
  line zigzag.
- **Dark first, following the phone's light/dark setting,** with the orange accent from the logo.

**Why:** Defaults become decisions whether or not anyone makes them. Having the agent flag its
own guesses, and then confirming them, keeps the product calls mine.

---

## 2026-11-26: Six code boxes and an in-app modal, from the first run-through

**Situation:** After my first run of the app, two things felt off. The sign-in code was one text
field, and deleting a log used the browser's `confirm()` popup.

**Decision:**
- **Code entry:** use six boxes, one per digit, like Setups.Bike's sign-in. The agent ported
  that component to Vue, keeping paste-to-fill, autofill and auto-submit.
- **Delete:** use the app's own modal, not a browser alert. It's now the one confirmation
  pattern in the style guide, and browser dialogs are off-limits.

**Why:** Both apps should feel the same where they do the same thing, and a native popup looks
out of place in an installed PWA. It also can't be styled and reads like an error on a phone.

---

## 2026-11-26: Stack, scope and where it runs

**Situation:** Starting a new portfolio project: a lifting log that makes progressive overload
easy to track.

**Decision:**
- **Scope for v1:** email sign-in, a searchable list of common gym equipment, quick logging of
  weight, reps and sets, the last entry always visible, and a chart of every log per exercise.
- **Stack:** Vue on the front end, Python FastAPI with Postgres on Neon on the back end. Both are
  deliberately different from Setups.Bike (React, Node Lambdas) to show range.
- **Sign-in:** by email, like Setups.Bike's one-time code, so there are no passwords to store
  or leak.
- **Where it runs:** a PWA on localhost first, the frontend headed for S3, and the API's host
  left open until I've compared options, rather than committing to one up front.
- **Visibility:** a public repo for the portfolio, with a private project board so the plan and
  backlog stay mine.

**Why:** A small, finished, well-tested app shows more than a large unfinished one. Deferring
the API host keeps the code portable (plain ASGI app, any Postgres URL) while I weigh cost and
cold-start trade-offs.
