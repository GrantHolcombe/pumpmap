# Roadmap

The live task list is the private GitHub Project board. This page is the overview.

## Phase 0: Local MVP (done)

- [x] Repo, CI (ruff, pytest on Postgres, vitest, type-check, build)
- [x] FastAPI API: email one-time-code sign-in, JWT, exercise catalog, log CRUD, recent list
- [x] Vue PWA: sign-in, searchable catalog with equipment filter, logging with last-time
      prefill, history, progress chart (top weight / est. 1RM / volume), unit setting
- [x] Neon project + dev database, first end-to-end run on localhost (2026-11-26)
- [x] Try it from a phone on the LAN; fix what's awkward (2026-11-26: 6-box code, in-app modal, code above keyboard, header logo)

## Phase 1: Make it a habit

Done:

- [x] Custom exercises, personal to each user (2026-11-26). The standard list is now edited in
      `backend/catalog/exercises.csv` and synced with one command; removed exercises are retired,
      never deleted.
- [x] View logs from a specific day in the Recent area (free, 2026-11-26)
- [x] Per-set logging (different weight or reps per set) alongside the quick weight × reps × sets
      (2026-11-26)
- [x] Personal-record badges and "beat last time" nudges (2026-11-26)
- [x] Edit an entry; log a past date (2026-11-26)

Remaining, in Grant's order (2026-11-27). Pro features are built ungated and switched on with
billing in Phase 2:

1. [x] iPhone fix: rapid + / − taps zoomed the page; now vertical scrolling only, no zoom
   (2026-11-27)
2. [x] Offline logging queue (2026-11-27): a log with no signal is saved on the phone and sent
   when signal returns, with the time it was lifted. Each entry carries a `client_id`, so a retry
   after a lost reply can't log it twice (migration `0005`). The service worker also keeps the
   last copy of what you've viewed, so the app opens in a dead zone.
3. [x] Weekly training summary (2026-11-27; Free since 2026-12-10): "Weekly summary" (was "This week") on the home screen opens
   `/summary`, with days trained, sets, volume and exercises, plus sets and volume per muscle
   group, each against the week before. Weeks run Monday to Sunday; ‹ › steps back through past
   weeks. The math is in `lib/summary.ts` for the heat map to reuse. Its Month and Year tabs
   (2026-12-31, Free) are recaps: totals, new records, most-used exercises and muscles trained.
4. [x] Muscle-group heat map (2026-12-01; Free since 2026-12-10): "Acute load" in the week
   and day summaries, a front/back body outline (original SVG, `components/BodyMap.vue`) with each group
   shaded by its sets relative to the most-trained group. Same scope as the page it's on (Grant,
   2026-12-02): one day, or one week. Full-body sets count half toward every group; "Other"
   is ignored. A list beside it gives the sets in words.
5. [x] Routines and workouts (2026-12-01):
   - **Workouts:** in the day view, "Group into a workout" named a set of the day's exercises;
     `/workout/:id` showed its summary. Replaced 2026-12-10 by **day summaries** (`/day/:date`,
     Free): every local day gets one automatically, named after the routine run that day or by
     the date; `/workout/:id` now opens its day. Grant's call: the app is named after the pump
     map, so the summaries that show it lead, free, instead of hiding behind a grouping step.
   - **Routines (Pro):** saved exercise lists in order (`/routines`). Start one to get a workout
     with "Next: …" through each exercise; logs made from it join the workout (now an internal
     "routine run" record, shown on the day's summary).
6. [x] From Grant's gym notes (2026-12-01):
   - **Beta section** in Settings for testers (`app_user.beta`), to compare UI variants at the gym.
   - **After logging**, a confirmation card with "Log another" (won the beta trial 2026-12-15).
   - **Quick-pick weights**: one-tap chips, scaled to the exercise and your history.
   - **Full-screen loader** with the logo animated, for slow page loads only.
7. [x] Import history from Strong, Hevy and FitNotes, Free (2026-12-28). Exercises we don't have are
   flagged for review, to be made official.
8. Plate calculator and warm-up set suggestions (Pro)
9. On hold until there are other users: merge two catalog exercises (move everyone's logs,
   retire the duplicate); "suggest for everyone" (promote a popular custom exercise)

## Phase 2: Ship it

- [x] Pick the API host (decided 2026-11-26): **AWS Lambda running the API as a container image**
      (Lambda Web Adapter + uvicorn, ARM64, in us-west-2 next to Neon) behind a **Lambda Function
      URL**, with Cloudflare in front. About $0/month at this scale. The same image can move to
      Fargate or Fly.io later without code changes. Priced and set aside: Fargate (~$11/month, or
      ~$35 with a load balancer), App Runner (closed to new customers since April 30, 2026),
      Fly.io (~$2-4/month).
- [x] Dockerfile for the API (Lambda Web Adapter, runs the same locally and on Lambda; 2026-11-27)
- [x] AWS stack as code (`infra/`, 2026-11-27): `registry.yaml` (ECR, every IAM role),
      `api.yaml` (Lambda image, ARM64, Function URL, reserved concurrency + kill switch, 30-day
      logs) and `web.yaml` (S3 bucket readable only from Cloudflare). Secrets are NoEcho stack
      parameters typed in the console.
- [x] GitHub Actions deploys on push to `main` (2026-11-27): `deploy-api.yml` builds and pushes
      the image, migrates + syncs the catalog, then `cloudformation deploy` with only the image
      tag changed; `deploy-web.yml` syncs the build to S3. Both smoke-test the live app.
- [x] Neon production database and a least-privilege app role (migration `0004`:
      `overloader_app`; migrations run as the owner)
- [x] Frontend on S3 behind Cloudflare (2026-11-27): the `overloader-edge` Worker serves the app
      and proxies `/api` to the Function URL at overloader.hiregrant.today until the final domain
- [x] Resend sending domain `send.hiregrant.today`, SPF/DKIM (2026-11-27)
- [x] Final app name: **PumpMap** (2026-12-02), pumpmap.app registered with DNS on Cloudflare;
      the name is in the app
- [x] Moved to pumpmap.app (2026-12-02): `pumpmap-edge` Worker route, Resend `send.pumpmap.app`,
      APP_URL / SITE_URL, and the AWS stacks rebuilt as `pumpmap-*`. The `overloader-*` stacks,
      the overloader.hiregrant.today route and record are deleted.
- Passkey sign-in (after the final domain: passkeys are bound to it)
- Account deletion and data export
- Legal pages: Terms, Privacy, Refunds and cancellation (see below)

## Pro plan (split and pricing approved by Grant 2026-11-26)

Still open: whether to offer a free trial (Setups.Bike has none).

Freemium like Setups.Bike, with Stripe the same way: Checkout for buying, the Customer Portal
for managing and cancelling, and a signed webhook that keeps the plan in the database.

**The line:** everything that records your training, and everything that is your data, stays
free and unlimited. Pro sells *insight* (analysis on top of the log) and *convenience* (things
that save taps). Paywalling the logging itself would break the habit the app depends on, and
holding someone's own history hostage costs trust (and, for export and deletion, runs into
privacy law).

| | Free | Pro |
|---|---|---|
| Price | $0, no card | $2.99/month or $24/year (same as Setups.Bike) |
| Logging, full catalog, last time, full history, edit, past dates | ✅ unlimited | ✅ |
| Offline logging, per-set logging | ✅ | ✅ |
| PR badges, "beat last time" nudges | ✅ | ✅ |
| Progress chart: top weight, all time | ✅ | ✅ |
| Custom exercises | Up to 5, plus any that came in with an import | Unlimited |
| Charts: est. 1RM and volume, date ranges, compare exercises | — | ✅ |
| Day and week summaries, monthly and yearly recaps, volume by muscle group | ✅ | ✅ |
| Muscle-group heat map (body outline shaded by recency) | ✅ | ✅ |
| Muscle group trends (last 7 days vs your usual) | — | ✅ |
| View any past day's logs | ✅ | ✅ |
| Routines (saved workouts you log in order) | — | ✅ |
| Share a routine by link | — | ✅ |
| Add and log a routine someone shared | ✅ | ✅ |
| Plate calculator, warm-up set suggestions | — | ✅ |
| Import from Strong, Hevy or FitNotes | ✅ | ✅ |
| Data export (CSV), account deletion | ✅ always | ✅ |

Rules (carried over from Setups.Bike):
- Limits are enforced in the API, not only the UI.
- If Pro lapses, nothing is deleted: extra custom exercises and routines become read-only, and
  the charts fall back to top weight.
- Enforced in `backend/app/plans.py` (2026-12-03): custom exercises (Free 5; lapsed Pro can
  edit the 5 oldest, the rest are read-only but still loggable and deletable) and routines (Pro;
  lapsed Pro can view and delete, not edit or start; a routine added from a shared link can be
  started on Free too). Refusals are 402 so the app can offer
  Go Pro. Charts and the plate calculator are drawn on the phone from logs the user owns, so
  the app gates those. Summaries and the heat map are Free (Grant, 2026-12-10). No limits apply until billing is switched on for
  the account.
- Billing ships behind a `BILLING_ENABLED_FOR` switch (only Grant at first), Stripe sandbox
  first, and Grant's account comped (`plan_source = 'comp'`).
- Note: est. 1RM and volume charts are free in the app today. With no users yet, moving them
  behind Pro takes nothing away from anyone.

**Depends on hosting:** Stripe's webhook needs a public HTTPS URL, so live billing waits for the
API host. Sandbox work can happen locally with `stripe listen --forward-to localhost:8000/...`.

**If it ever goes to the app stores**, Apple and Google rules for in-app purchases apply to
digital subscriptions sold inside a store app. As a PWA, Stripe is fine.

## Legal (needed before Pro or real users)

Built 2026-12-03 as static pages (`frontend/pages/legal/`), ported from Setups.Bike's:
- [x] **Privacy Policy** (live): what's stored, processors (AWS, Neon, Cloudflare, Resend,
  Stripe), retention, export and deletion in Settings (2026-12-03), minimum age 13, email click tracking, and a
  section treating the training log as possible *consumer health data* (Washington's My Health My
  Data Act): collected only to provide the app, never sold or used for ads.
- [ ] **Terms of Service** and **Refunds and cancellation** (drafts, marked "not in effect"):
  exercise-risk / not-medical-advice, subscriptions (auto-renewal, cancel in the portal, 30 days'
  notice of price changes), the 14-day yearly refund window. Finalize after the Managed Payments
  vs Stripe Tax decision (who the seller is changes the payment and refund sections) and the free
  trial question, then remove `"draft"` in `pages/sections.json` and set their effective date.
- [x] **Automatic renewal (California)**, 2026-12-03: the terms (renews every month/year at the
  price, no minimum, how to cancel) are set off right above Subscribe, cancelling is online
  (Stripe's portal), and each new subscriber gets a confirmation email with the same terms.
- [ ] **Stripe settings, in the live account before charging real money** (Billing >
  Subscriptions and emails, as set in the sandbox 2026-12-03): renewal reminder emails on, sent
  30 days ahead (California wants 15–45 days' notice before a yearly renewal); payment-method
  updates and the "manage your subscription" link both go to Stripe-hosted pages; and
  successful-payment receipts. Once the Terms are final, consider Checkout's terms-of-service
  consent checkbox (`consent_collection`).
- [x] North America only (US, Canada, Mexico) in the Cloudflare Worker, as on Setups.Bike, until
  GDPR is covered.
- [ ] Before charging real money: consider a lawyer's or template service's pass over the Terms,
  and check whether the Washington law needs a separate, homepage-linked consumer health data
  policy.

## Scaffolding defaults (reviewed 2026-11-26)

The agent picked these to get started; Grant reviewed and kept them:

- Tokens last 30 days (Setups.Bike uses 7) so a phone at the gym rarely has to sign in again.
- A log entry is one weight × reps × sets row, matching the brief; per-set detail is Phase 1.
- Chart points are one per day (best entry for weight and 1RM, sum for volume).
- Dark theme by default with a light theme from the OS setting; orange accent.

Not changed in the review: the exercise catalog is shared and seeded by migration (per-user
custom exercises are Phase 1).
