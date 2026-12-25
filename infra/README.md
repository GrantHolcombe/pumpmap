# Production setup (AWS + Neon)

The API runs on **AWS Lambda as a container image** (`backend/Dockerfile`, Lambda Web Adapter,
ARM64) behind a **Lambda Function URL**, in **us-west-2** next to the Neon database. The app is
served by a Cloudflare Worker from an S3 bucket. Four CloudFormation stacks:

| Stack | Template | Creates | Deployed by |
| --- | --- | --- | --- |
| `pumpmap-registry` | `registry.yaml` | ECR repo `pumpmap-api` (immutable tags, scan on push, keeps 10 images) and **every IAM role**: `pumpmap-github-deploy` (GitHub Actions on `main`), `pumpmap-cfn-deploy` (what CloudFormation uses for those deploys), `pumpmap-api-exec` (the running API: its own logs and its two queues, nothing else) | Grant, as root |
| `pumpmap-api` | `api.yaml` | Lambda `pumpmap-api` (ARM64, 512 MB, reserved concurrency 10, kill switch), log group (30 days), public Function URL, SQS queues `pumpmap-rest-alerts`, `pumpmap-jobs` and `pumpmap-jobs-failed` | Grant once (secrets), then **GitHub Actions on every deploy** |
| `pumpmap-web` | `web.yaml` | S3 bucket for the PWA (readable only from Cloudflare) + upload rights for the deploy role | Grant, as root |
| `pumpmap-alerts` | `alerts.yaml` | Error emails: two metric filters on the API's log group, three alarms, SNS topic `pumpmap-alerts` | Grant, as root |

**Deploys are automatic.** A push to `main` that touches `backend/` runs
`.github/workflows/deploy-api.yml`: build and push the image, migrate and sync the catalog, then
`aws cloudformation deploy` with `ImageTag=<commit>`. Every other parameter, secrets included,
keeps its value, so nothing is typed by hand and the stack always matches what's running. A push
that touches `frontend/` runs `deploy-web.yml`. Docs-only pushes deploy nothing; both workflows
can also be started by hand (Actions → Run workflow). Claude asks Grant before pushing to `main`.

Why the split: GitHub's role can push images and start api-stack updates but has no IAM or
Lambda write access itself. CloudFormation applies the update as `pumpmap-cfn-deploy`, which
can manage only that function, its URL, log group and queues, and can only hand the function the fixed
`pumpmap-api-exec` role. What the API may do is set in the registry stack, which only Grant
deploys.

**Secrets never go in git or chat.** Grant types them into the Neon console, `psql`, GitHub's
secret prompt and the CloudFormation console.

**Cost:** Lambda and the Function URL stay inside the free tier at this traffic; ECR storage is a
few cents. The account's $5/month budget doesn't need changing.

---

## First-time setup

Do these in order. Steps marked 🧑 are Grant's; the rest Claude can do or check.

> **Check the region selector (top right) says US West (Oregon) before creating either stack.**
> The console tends to open in N. California (us-west-1), where the rest of the account lives; a
> stack created there points its permissions at the wrong region and has to be deleted first
> (IAM role names are global). And choose **Create stack → With new resources (standard)**, not
> *With existing resources (import)*, which asks for a DeletionPolicy and hides the IAM checkbox.

### 1. 🧑 Neon: production connection strings

The pumpmap project's branches (set up 2026-11-27):

| Branch | Database | Used by |
| --- | --- | --- |
| **prod** (root, default) | `pumpmap` | production; the API and migrations |
| **dev** (child of prod) | `neondb` | local development (`backend/.env` `DATABASE_URL`) |

The `test` branch was deleted on 2026-12-16; tests use a local Postgres in Docker (`compose.yaml`).

New branches copy their parent's data *and passwords*, so `prod`'s `neondb_owner` password was
reset after `dev` was branched from it. Neon's create-branch dialog defaults to auto-deleting the
branch after a day: set it to **Never** for anything long-lived.

**Rotating the owner password** (done 2026-12-16 for prod and dev): the API connects as
`pumpmap_app`, so resetting `neondb_owner` takes nothing down. On **prod**: Roles & Databases →
`neondb_owner` → Reset password, copy the direct string, test it with
`uv run python -m alembic current` in `backend/` (read it with
`Read-Host -AsSecureString`, never plain `Read-Host`, which shows what's pasted), then pipe the
same variable into `gh secret set MIGRATE_DATABASE_URL`. Don't merge API changes in between: a
deploy would fail at the migrate step, before shipping. On **dev**: reset, then replace
`DATABASE_URL` in `backend/.env`.

In the Neon console use **Connect** with branch **prod**, database **pumpmap**, role
`neondb_owner`, and copy two strings:

- **Direct** (connection pooling *off*): for migrations.
- **Pooled** (pooling *on*, host contains `-pooler`): the base for the API's own string in step 5.

### 2. 🧑 GitHub: the migration secret

In a terminal (it prompts for the value and doesn't show it):

```powershell
gh secret set MIGRATE_DATABASE_URL --repo GrantHolcombe/pumpmap
```

Paste the **direct** owner string from step 1.

### 3. 🧑 AWS: the registry stack

AWS console as root → region **US West (Oregon) us-west-2** → CloudFormation → **Create stack** →
*With new resources* → upload `infra/registry.yaml` → stack name `pumpmap-registry` → keep the
defaults → tick *I acknowledge that AWS CloudFormation might create IAM resources with custom
names* → **Submit**.

**Already created it before 2026-11-27?** Update it (CloudFormation → `pumpmap-registry` →
Update → *Replace existing template* → upload `registry.yaml`, keep the defaults, tick the IAM
box). The first version trusted `repo:GrantHolcombe/pumpmap`, but GitHub signs this repo in
with its immutable IDs (`repo:GrantHolcombe@8533071/pumpmap@1473704173`), so AWS refused it.

When it's done, copy the **DeployRoleArn** output and set it as a repository *variable* (not
secret; an ARN isn't sensitive). Claude can do this once the stack exists:

```powershell
gh variable set AWS_DEPLOY_ROLE_ARN --repo GrantHolcombe/pumpmap --body "arn:aws:iam::...:role/pumpmap-github-deploy"
```

### 4. First deploy run (pushes the image, prepares the database)

GitHub → **Actions** → **deploy-api** → **Run workflow** on `main`, with *migrate* ticked. It
builds and pushes the image, then migrates the production database: it creates the tables, the
`pumpmap_app` role (with no password yet) and the exercise catalog. There's no function yet, so
it ends with "create the api stack with ImageTag=…". Note that commit SHA.

### 5. 🧑 Neon: the API's least-privilege login (and the JWT secret)

`pumpmap_app` can read and write rows in the app's tables and nothing else (no schema changes,
no roles, no `alembic_version`). Migration `0004_app_role.py` created it without a password.

psql's `\password` doesn't work on Neon (it sends the password pre-encrypted; Neon only accepts
plain text), and `ALTER ROLE ... PASSWORD '...'` at the psql prompt would land in psql's history.
So a script does it, with nothing secret on screen:

```powershell
cd backend
.venv\Scripts\python scripts\set_app_password.py
```

It asks (hidden) for prod's **direct** owner string, sets a random password on `pumpmap_app`,
builds and tests the API's **pooled** string (it can read rows, it can't create tables), and puts
it on the clipboard for the stack's **DatabaseUrl**; press Enter and a new **JwtSecret** replaces
it; Enter again clears the clipboard. Have step 6's parameter page open before running it. If the
values are lost, run it again and update the stack.

### 6. 🧑 AWS: the API stack

Same console, **us-west-2** → CloudFormation → **Create stack** → upload `infra/api.yaml` → stack
name `pumpmap-api`. Parameters:

| Parameter | Value |
| --- | --- |
| ImageTag | the commit SHA from step 4 |
| DatabaseUrl | pasted from the script in step 5 |
| JwtSecret | pasted from the script in step 5 |
| ResendApiKey, OriginSecret, CorsOrigins | leave empty for now |
| everything else | defaults |

Tick the IAM acknowledgement → **Submit**. The **FunctionUrl** output is the API's address.

### 7. Check it

- Open `<FunctionUrl>api/health`: expect `{"ok":true}`. (The first call after idle takes a second
  or two while Lambda starts the container.)
- Run **deploy-api** again: this time it updates the function and smoke-tests it.

---

## The app on the web (temporary hostname)

Until the app has its final name and domain it lives at **https://pumpmap.app**, a
subdomain of an existing Cloudflare zone. Moving later means a new DNS record and Worker route,
and new Resend domain; the bucket and stacks don't change.

```
phone --HTTPS--> Cloudflare (pumpmap.app)
                   Worker "pumpmap-edge"  (cloudflare/edge/worker.js)
                     /api/*  -> Lambda Function URL  (+ X-Origin-Verify secret, X-Client-IP)
                     else    -> S3 bucket pumpmap-web-<account> (website endpoint, Cloudflare IPs only)
```

### 8. 🧑 AWS: registry update and the web stack (before merging the PR that adds them)

Merging the change that added automatic deploys triggers both workflows, so these two come first
(from the branch's files):

1. **Update `pumpmap-registry`**: CloudFormation → the stack → **Update** → *Replace existing
   template* → `infra/registry.yaml` → keep the defaults → tick the IAM box → Submit. It adds
   `pumpmap-cfn-deploy` and `pumpmap-api-exec` and lets GitHub start api-stack updates.
2. **Create `pumpmap-web`**: *Create stack → With new resources (standard)* → `infra/web.yaml`
   → defaults → tick the IAM box → Submit. The **WebsiteOrigin** output goes into the Worker in
   step 10.

### 9. Resend: a sending domain

Claude adds `send.pumpmap.app` to the Resend account and its DNS
records to the `pumpmap.app` zone in Cloudflare (**DNS only**, grey cloud), then checks it
verifies. A subdomain keeps these emails apart from Google Workspace mail on the main domain.

🧑 Then in Resend → **API Keys** → *Create*: name `pumpmap-api`, permission **Sending access**,
domain `send.pumpmap.app`. Copy it only when step 11 is open (it goes straight into the stack).

### 10. Cloudflare: DNS record and Worker

- DNS for `pumpmap.app`: `AAAA @ 100::` (the apex), **Proxied**. The address is a placeholder;
  the Worker answers every request.
- Workers & Pages → *Create* → Worker `pumpmap-edge` → paste `cloudflare/edge/worker.js` →
  Deploy. **Settings → Domains & Routes**: route `pumpmap.app/*`, zone
  `pumpmap.app`; in the same list, **disable** the `workers.dev` address and Preview URLs
  (they're a second way in that skips the route). **Variables**: `API_ORIGIN` = the api stack's FunctionUrl, `SITE_ORIGIN` =
  the web stack's WebsiteOrigin (plain text).
- 🧑 The shared secret: run `.venv\Scripts\python scripts\new_secret.py` in `backend/`, paste it
  into the Worker as a **Secret** named `ORIGIN_SECRET` *and* into step 11's **OriginSecret**,
  then press Enter (clears the clipboard).

### 11. 🧑 AWS: update the api stack

CloudFormation → `pumpmap-api` → **Update** → *Replace existing template* → `infra/api.yaml`:

| Parameter | Value |
| --- | --- |
| ImageTag | leave as is (the deploys keep it current) |
| OriginSecret | from `new_secret.py` (step 10) |
| ResendApiKey | the key from step 9 |
| SigninEmailFrom | `PumpMap <signin@send.pumpmap.app>` |
| BillingEmailFrom | leave the default, `PumpMap <billing@send.pumpmap.app>` |
| ClientIpHeader | `x-client-ip` (the Worker sets it) |
| DatabaseUrl, JwtSecret | leave as they are |

After this the Function URL answers only requests that came through the Worker (except
`/api/health`).

### 12. Deploy the frontend and try it

Claude sets the repository variable `APP_URL` = `https://pumpmap.app` and runs
**deploy-web** (asks first). Then open the site on your phone, sign in with your own email, and
**Add to Home Screen**.

### 13. Cloudflare: support@pumpmap.app

Email → Email Routing for `pumpmap.app`: **Add missing records** (Cloudflare's MX, SPF and DKIM
on the apex; Resend lives on `send.` so they don't clash), then a routing rule
`support@pumpmap.app` → *Send to an email* → a verified destination address. The catch-all stays
off (Drop). Settings links to the address, and sign-in emails set it as **Reply-To**
(`SUPPORT_EMAIL`, default `support@pumpmap.app`). Receiving only: replying *as* support needs
Gmail's "Send mail as" later.

### 14. 🧑 Stripe: billing (sandbox first)

1. Stripe Dashboard, **sandbox** → Developers → Webhooks → **Add destination**: endpoint URL
   `https://pumpmap.app/api/billing/webhook`, events `checkout.session.completed`,
   `customer.subscription.created`, `customer.subscription.updated`,
   `customer.subscription.deleted`, `invoice.paid`, `invoice.payment_failed`. Copy its
   **signing secret** (`whsec_`).
2. CloudFormation → `pumpmap-api` → Update → *Use existing template*:

   | Parameter | Value |
   | --- | --- |
   | StripeSecretKey | the sandbox secret key (`sk_test_`) |
   | StripeWebhookSecret | the signing secret from 1 |
   | BillingEnabledFor | your own email (only you see Go Pro) |
   | everything else | leave as is |

3. Check: in the webhook's page, **Send test event** → `customer.created` should get a 200
   (ignored). Real purchases use [test cards](https://docs.stripe.com/testing).

**At launch**, repeat 1 and 2 in live mode (live key, the live endpoint's secret) and set
BillingEnabledFor to `all`. Comped accounts (`python -m app.comp`) stay Pro throughout.

### 15. 🧑 Rest alerts (Web Push)

The API waits out a rest on an SQS queue, then sends the push (`backend/app/push.py`).

1. **Before merging the PR that adds it**, update `pumpmap-registry`: CloudFormation → the stack →
   **Update** → *Replace existing template* → `infra/registry.yaml` → keep the defaults → tick the
   IAM box → Submit. It lets deploys create the queue and the API use it. Without it the deploy
   fails (and rolls back) on the queue.
2. Merge. The deploy creates the queue; the alert stays hidden until there's a key.
3. Run `.venv\Scripts\python scripts\new_vapid_key.py` in `backend/`, then CloudFormation →
   `pumpmap-api` → **Update** → *Use existing template* → paste it into **VapidPrivateKey**, leave
   the rest → Submit. Press Enter in the terminal to clear the clipboard.
4. Check: Settings › Rest between sets shows **Alert when your phone is locked**. Turn it on, start a
   short rest and lock the phone.

Lambda polls the queue all the time, used or not, which counts as SQS requests: expect it to stay
within the 1 million free a month, or cost cents past it. Emptying VapidPrivateKey turns alerts off.

### 16. 🧑 Error emails

Four alarms on the production API, all emailing one address:

| Alarm | Trips when |
| --- | --- |
| `pumpmap-api-crash` | a traceback is logged: a request crashed, a caught error was logged, or the app didn't start |
| `pumpmap-api-5xx` | a request was answered with a 5xx |
| `pumpmap-api-lambda-errors` | Lambda itself failed: a timeout, out of memory, a failed start |
| `pumpmap-jobs-failed` | a job gave up and is waiting in the queue of that name (step 18); OK again once it's empty |

1. CloudFormation (**us-west-2**) → **Create stack** → *With new resources* → `infra/alerts.yaml` →
   stack name `pumpmap-alerts` → **AlertEmail**: your address → Submit. The address is a stack
   parameter so it stays out of this public repo.
2. Open AWS's "Subscription Confirmation" email and click **Confirm subscription**.
3. Test the two log alarms by writing a fake crash and a fake 5xx to the log. In **CloudShell** (the
   `>_` icon in the console's top bar, region us-west-2), paste:

   ```bash
   G=/aws/lambda/pumpmap-api; S=alert-test-$(date +%s); T=$(date +%s000)
   aws logs create-log-stream --log-group-name $G --log-stream-name $S
   aws logs put-log-events --log-group-name $G --log-stream-name $S --log-events \
     "[{\"timestamp\":$T,\"message\":\"ALERT TEST Traceback (most recent call last)\"},{\"timestamp\":$T,\"message\":\"{\\\"type\\\":\\\"request\\\",\\\"route\\\":\\\"alert-test\\\",\\\"status\\\":500}\"}]"
   ```

4. Lambda's own metric can't be written to, so set that alarm off by hand. This tests the email; the
   alarm goes back to OK by itself at its next check:

   ```bash
   aws cloudwatch set-alarm-state --alarm-name pumpmap-api-lambda-errors --state-value ALARM --state-reason "Alert test"
   ```

5. Expect three emails within a few minutes, and those three alarms back to **OK** soon after
   (CloudWatch → Alarms).

An alarm emails when it trips, not once per error, and emails again only after going back to OK. The
email has the alarm's name and numbers, never log lines or user data. To see what happened, run
[What broke](../docs/PERFORMANCE.md#what-broke). Quiet hours count as OK.

**Cost:** four alarms and two custom metrics, inside CloudWatch's free 10 of each.

**Pausing them** (before a load test that's meant to break things, say): CloudWatch → Alarms → select
→ Actions → *Alarm actions* → Disable. Enable them again afterwards.

### 17. 🧑 API rate limit (Cloudflare)

Cloudflare blocks an IP address that sends more than **150 API requests in 10 seconds**, before they
reach the Worker or the Lambda. Production's ceiling is 100 requests a second (docs/PERFORMANCE.md,
"Capacity"), so one address can use under a sixth of it, and a gym's shared Wi-Fi still has room.

Cloudflare dashboard → `pumpmap.app` → **Security → Security rules** → **Create rule → Rate limiting
rules**:

| Field | Value |
| --- | --- |
| Rule name | `API per IP` |
| Expression (*Edit expression*) | `starts_with(http.request.uri.path, "/api/") and http.request.uri.path ne "/api/billing/webhook"` |
| Same characteristics | IP |
| Requests / period | 150 / 10 seconds |
| Action / duration | Block / 10 seconds |

Stripe's webhook is left out so a burst of payments is never refused. This is the one rate limiting rule
the free plan includes. Limits that need exact counts over hours stay in Postgres: sign-in codes
(`app/auth.py`), passkey sign-ins (`app/passkeys.py`) and share links (`app/routers/shares.py`).

### 18. 🧑 Job queue (emails and Stripe events)

Sign-in emails, Stripe's webhook events and the Pro welcome go through the SQS queue `pumpmap-jobs`
(`backend/app/jobs.py`), so nobody waits for them and a failure is retried.

1. **Before merging the PR that adds it**, update `pumpmap-registry` as in step 15.1. Without it the
   deploy fails (and rolls back) on the queues.
2. Merge. The deploy creates both queues and connects the first to the function.
3. Check: sign out and in with an emailed code. SQS → `pumpmap-jobs` → Monitoring shows the message
   sent and deleted, and `pumpmap-jobs-failed` stays empty.

**When a job gives up** (about 75 minutes of retries; a sign-in code only while it still works), the
`pumpmap-api-crash` email arrives and the message goes to `pumpmap-jobs-failed` (a second email), except an outdated
sign-in code, which is dropped. Messages are encrypted, so the reason is in the log
([What broke](../docs/PERFORMANCE.md#what-broke)), not the queue. Fix the cause, then SQS →
`pumpmap-jobs-failed` → **Start DLQ redrive** within 14 days: every job is safe to repeat (emails for 24
hours; after that a welcome that did arrive would be sent again). Changing JwtSecret makes waiting
messages unreadable, so do it when both queues are empty. (A message the app can't read only logs a
warning, "unreadable job", since anyone can post one to `/events`; a real one still ends up in
`pumpmap-jobs-failed`.)

**Copies:** the two queues can use 4 of the function's copies at once (`ReservedConcurrency`), so it's 10
rather than 5. Deploys keep a stack's current values, so a changed default doesn't reach production by
itself: CloudFormation → `pumpmap-api` → Update → *Use existing template* → **ReservedConcurrency** `10`.

## Day to day

- **Deploy:** push to `main` (backend → API, frontend → app). Or Actions → deploy-api /
  deploy-web → Run workflow.
- **Changing a secret or setting** (memory, kill switch, Resend key): CloudFormation →
  `pumpmap-api` → Update → *Use existing template*, change just that parameter, leave the rest
  (ImageTag included; deploys keep it current). Template changes in `infra/api.yaml` go out with
  the next API deploy on their own.
- **Changing the Worker:** paste `cloudflare/edge/worker.js` into the dashboard again and Deploy
  (not automated; it rarely changes).
- **Kill switch:** update the stack with `ApiEnabled=false`. Reserved concurrency goes to 0 and every
  request gets a free 429. Set it back to `true` to re-enable.
- **Rollback:** Actions → deploy-api → Run workflow → put an older commit in **image_tag** (any
  of the 10 newest images in ECR). It skips the build and migrations and deploys that image
  through the stack, so nothing drifts. Or revert the commit on `main` and push. (Migrations
  aren't undone; they're written to keep older code working.)
- **Rollback to before the job queue** (an image older than PR 147, 2026-12-24): that code answers the
  queue's messages without doing them, so SQS deletes them: sign-in codes and Stripe events are lost.
  First, Lambda → `pumpmap-api` → Configuration → Triggers → `pumpmap-jobs` → **Disable**, and wait
  until it says Disabled. Enable it again once a newer image is running, within 4 days: messages
  don't wait longer than that.
