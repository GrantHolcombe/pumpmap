<script setup lang="ts">
import BackButton from "../components/BackButton.vue";
import { computed, onMounted, ref, watch } from "vue";
import BetaSettings from "../components/BetaSettings.vue";
import ConfirmDialog from "../components/ConfirmDialog.vue";
import DeleteAccountDialog from "../components/DeleteAccountDialog.vue";
import InstallHelpDialog from "../components/InstallHelpDialog.vue";
import PasskeySettings from "../components/PasskeySettings.vue";
import Stepper from "../components/Stepper.vue";
import { bodyStatsOn } from "../lib/body-stats";
import { bodyStatsCsv, exportFileName, logCsv, saveFile } from "../lib/export";
import { installOption, isIOS, promptInstall } from "../lib/install";
import { useRoute, useRouter } from "vue-router";
import { api } from "../lib/api";
import type { Unit } from "../lib/lifting";
import { BARS, type Bar } from "../lib/plates";
import { clearRest, formatClock, MAX_REST, MIN_REST, REST_PRESETS, restSecondsFor } from "../lib/rest";
import { LEGAL } from "../lib/legal";
import { removeUser } from "../lib/outbox";
import { planSummary, showsPlan } from "../lib/pro";
import { session, setUser, signOut, type BodyShape, type LogMode } from "../lib/session";

const SUPPORT_EMAIL = "support@pumpmap.app";
const router = useRouter();
const route = useRoute();
const error = ref("");

// Plan: what you're on, Go Pro, or Stripe's billing portal to manage it.
const plan = computed(() => (showsPlan(session.user) ? planSummary(session.user!) : null));
const canGoPro = computed(() => session.user?.billing_enabled === true && session.user.plan !== "pro");
const hasBilling = computed(() => session.user?.plan_source === "stripe");
const planNotice = ref("");
const planError = ref("");
const openingPortal = ref(false);

async function manageSubscription() {
  openingPortal.value = true;
  planError.value = "";
  try {
    location.assign((await api.portal()).url);
  } catch (e) {
    planError.value = (e as Error).message;
    openingPortal.value = false;
  }
}

// Back from Stripe Checkout. The webhook switches the plan on, usually within a few seconds,
// so check a few times before saying it's on its way.
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
async function finishCheckout() {
  planNotice.value = "Finishing your upgrade…";
  for (let i = 0; i < 8; i++) {
    try {
      const user = await api.me();
      setUser(user);
      if (user.plan === "pro") {
        planNotice.value = "Welcome to Pro. Thanks for supporting PumpMap.";
        return;
      }
    } catch {
      // Keep trying; the message below covers it.
    }
    await wait(1500);
  }
  planNotice.value = "Payment received. Pro switches on within a minute; reopen Settings to check.";
}

onMounted(() => {
  const checkout = route.query.checkout;
  if (!checkout) return;
  router.replace({ query: {} });
  if (checkout === "success") finishCheckout();
  else planNotice.value = "Checkout cancelled. Nothing was charged.";
});

async function chooseUnit(unit: Unit) {
  error.value = "";
  try {
    setUser(await api.setUnit(unit));
  } catch (e) {
    error.value = (e as Error).message;
  }
}

const perSetDefault = () => session.user?.log_mode === "sets";

async function toggleLogMode() {
  error.value = "";
  const next: LogMode = perSetDefault() ? "quick" : "sets";
  try {
    setUser(await api.setLogMode(next));
  } catch (e) {
    error.value = (e as Error).message;
  }
}

// Body map figure: which figure the Acute load map is drawn on. Only the drawing changes.
const bodyShape = computed<BodyShape>(() => session.user?.body_shape ?? "shoulders");
const shapeError = ref("");
async function chooseShape(shape: BodyShape) {
  shapeError.value = "";
  if (shape === bodyShape.value) return;
  try {
    setUser(await api.setBodyShape(shape));
  } catch (e) {
    shapeError.value = (e as Error).message;
  }
}

// Barbell: the bar the plate calculator loads (lib/plates.ts).
const bar = computed<Bar>(() => session.user?.bar ?? "standard");
const barError = ref("");
async function chooseBar(next: Bar) {
  barError.value = "";
  if (next === bar.value) return;
  try {
    setUser(await api.setBar(next));
  } catch (e) {
    barError.value = (e as Error).message;
  }
}

// Rest between sets: a preset from the common guidelines, or any value from 15 s to 15 min.
// The custom field saves once you stop tapping, not on every +/−.
const restSeconds = computed(() => restSecondsFor(session.user));
const customRest = ref(restSeconds.value);
watch(restSeconds, (value) => (customRest.value = value));
const restError = ref("");
async function chooseRest(seconds: number) {
  restError.value = "";
  if (!Number.isFinite(seconds) || seconds < MIN_REST || seconds > MAX_REST) {
    restError.value = `Pick between ${formatClock(MIN_REST)} and ${formatClock(MAX_REST)}.`;
    return;
  }
  if (seconds === restSeconds.value) return;
  try {
    setUser(await api.setRestSeconds(seconds));
  } catch (e) {
    restError.value = (e as Error).message;
  }
}
let restTimer: number | undefined;
watch(customRest, (value) => {
  clearTimeout(restTimer);
  restTimer = window.setTimeout(() => chooseRest(value), 700);
});

// Body stats: opt-in health data. On goes to the Body screen's consent card; off deletes every
// measurement (after a confirm), which is how someone withdraws consent.
const bodyOn = computed(() => bodyStatsOn(session.user));
const confirmingBodyOff = ref(false);
const bodyBusy = ref(false);
const bodyError = ref("");
function toggleBodyStats() {
  bodyError.value = "";
  if (bodyOn.value) confirmingBodyOff.value = true;
  else router.push("/body");
}
async function turnOffBodyStats() {
  bodyBusy.value = true;
  try {
    setUser(await api.turnOffBodyStats());
    confirmingBodyOff.value = false;
  } catch (e) {
    bodyError.value = (e as Error).message;
    confirmingBodyOff.value = false;
  } finally {
    bodyBusy.value = false;
  }
}

// Install: the browser's own prompt where there is one, Safari's steps on iPhone, and nothing
// once the app is installed (or in a browser that can't install it).
const installAs = computed(() => installOption());
const showingIosHelp = ref(false);
async function installApp() {
  if (installAs.value === "prompt") await promptInstall();
  else showingIosHelp.value = true;
}

// Your data: the whole log as a CSV (one row per set, in this phone's time zone), and deleting the
// account. Both are free for everyone.
const exporting = ref(false);
const dataError = ref("");
async function downloadLog() {
  exporting.value = true;
  dataError.value = "";
  try {
    const data = await api.exportData();
    await saveFile(exportFileName(), logCsv(data.entries), isIOS());
  } catch (e) {
    dataError.value = (e as Error).message;
  } finally {
    exporting.value = false;
  }
}

const exportingBody = ref(false);
async function downloadBodyStats() {
  exportingBody.value = true;
  dataError.value = "";
  try {
    const data = await api.exportData();
    await saveFile(exportFileName(new Date(), "body-stats"), bodyStatsCsv(data.body_stats?.measurements ?? []), isIOS());
  } catch (e) {
    dataError.value = (e as Error).message;
  } finally {
    exportingBody.value = false;
  }
}

const deletingAccount = ref(false);
const confirmingDelete = ref(false);
const deleteError = ref("");
const subscribed = computed(() => session.user?.plan_source === "stripe" && session.user.plan === "pro");
function askDelete() {
  deleteError.value = "";
  confirmingDelete.value = true;
}
async function deleteAccount(email: string) {
  const userId = session.user!.id;
  deletingAccount.value = true;
  deleteError.value = "";
  try {
    await api.deleteAccount(email);
  } catch (e) {
    deleteError.value = (e as Error).message;
    deletingAccount.value = false;
    return;
  }
  // Gone on the server: forget it here too, including entries still waiting to sync.
  removeUser(userId);
  clearRest();
  signOut();
  // A fresh load, so the sign-in screen has no format-detection tag (lib/phone-links.ts).
  location.replace("/signin?deleted=1");
}

function leave() {
  clearRest();
  signOut();
  // A fresh load, so the sign-in screen has no format-detection tag (lib/phone-links.ts).
  location.replace("/signin");
}
</script>

<template>
  <main>
    <header class="topbar">
      <BackButton label="Back to exercises" />
      <h1>Settings</h1>
    </header>

    <section class="stack">
      <div v-if="plan" class="plan">
        <span class="label section-title">Plan</span>
        <div class="card">
          <strong>{{ plan.title }}</strong>
          <p class="small" :class="plan.warn ? 'warn' : 'muted'">{{ plan.detail }}</p>
        </div>
        <p v-if="planNotice" class="notice" role="status">{{ planNotice }}</p>
        <RouterLink v-if="canGoPro" to="/pro" class="btn btn-primary btn-block">Go Pro</RouterLink>
        <button
          v-if="hasBilling"
          type="button"
          class="btn btn-block"
          :disabled="openingPortal"
          @click="manageSubscription"
        >
          {{ openingPortal ? "Opening…" : "Manage subscription" }}
        </button>
        <p v-if="hasBilling" class="muted small">
          Change monthly or yearly, update your card, cancel, or get receipts (Stripe).
        </p>
        <p v-if="planError" class="error" role="alert">{{ planError }}</p>
      </div>

      <div>
        <span class="label section-title" id="unit-label">Weight unit</span>
        <div class="segmented" role="group" aria-labelledby="unit-label">
          <button :aria-pressed="session.user?.unit === 'lb'" @click="chooseUnit('lb')">Pounds (lb)</button>
          <button :aria-pressed="session.user?.unit === 'kg'" @click="chooseUnit('kg')">Kilograms (kg)</button>
        </div>
        <p class="muted small">Past entries keep the unit they were logged in; charts convert them.</p>
      </div>

      <div>
        <span class="label section-title" id="bar-label">Barbell</span>
        <div class="segmented bars" role="group" aria-labelledby="bar-label">
          <button v-for="b in BARS" :key="b.value" :aria-pressed="bar === b.value" @click="chooseBar(b.value)">
            <span>{{ b.label }}</span> <small>{{ b[session.user?.unit ?? "lb"] }} {{ session.user?.unit ?? "lb" }}</small>
          </button>
        </div>
        <p class="muted small">The bar the plate calculator loads on barbell exercises.</p>
        <p v-if="barError" class="error" role="alert">{{ barError }}</p>
      </div>

      <div>
        <button
          type="button"
          class="switch-row"
          role="switch"
          :aria-checked="perSetDefault()"
          @click="toggleLogMode"
        >
          <span>
            <span class="switch-label">Log per set by default</span>
            <small class="muted">
              New exercises open in Per set instead of Quick. Exercises you've logged before open the
              way you logged them last.
            </small>
          </span>
          <span class="switch" aria-hidden="true"><span class="knob" /></span>
        </button>
        <p v-if="error" class="error" role="alert">{{ error }}</p>
      </div>

      <div>
        <button
          type="button"
          class="switch-row"
          role="switch"
          :aria-checked="bodyOn"
          @click="toggleBodyStats"
        >
          <span>
            <span class="switch-label">Body stats</span>
            <small class="muted">
              Log your weight, body fat % and height and chart them. Off by default; turning it off
              deletes them.
            </small>
          </span>
          <span class="switch" aria-hidden="true"><span class="knob" /></span>
        </button>
        <p v-if="bodyError" class="error" role="alert">{{ bodyError }}</p>
      </div>

      <div>
        <span class="label section-title" id="rest-label">Rest between sets</span>
        <div class="segmented presets" role="group" aria-labelledby="rest-label">
          <button
            v-for="p in REST_PRESETS"
            :key="p.seconds"
            type="button"
            :aria-pressed="restSeconds === p.seconds"
            :aria-label="`${formatClock(p.seconds)}, ${p.hint.toLowerCase()}`"
            @click="chooseRest(p.seconds)"
          >
            {{ formatClock(p.seconds) }}
            <small>{{ p.hint }}</small>
          </button>
        </div>
        <Stepper
          v-model="customRest"
          label="Custom (seconds)"
          :step="15"
          :min="MIN_REST"
          :max="MAX_REST"
        />
        <p class="muted small">
          The Rest button on the logging form counts down {{ formatClock(restSeconds) }}. Common
          guidelines: 30–60 s for endurance, 1–2 min for muscle size, 2–5 min for heavy strength.
        </p>
        <p v-if="restError" class="error" role="alert">{{ restError }}</p>
      </div>

      <div>
        <span class="label section-title" id="shape-label">Body map figure</span>
        <div class="segmented" role="group" aria-labelledby="shape-label">
          <button :aria-pressed="bodyShape === 'shoulders'" @click="chooseShape('shoulders')">Broader shoulders</button>
          <button :aria-pressed="bodyShape === 'hips'" @click="chooseShape('hips')">Wider hips</button>
        </div>
        <p class="muted small">
          The figure the Acute load map is drawn on. It only changes the drawing and isn't used for
          anything else.
        </p>
        <p v-if="shapeError" class="error" role="alert">{{ shapeError }}</p>
      </div>

      <div v-if="installAs">
        <button type="button" class="btn btn-block" @click="installApp">
          {{ installAs === "ios" ? "Add to Home Screen" : "Install the app" }}
        </button>
        <p class="muted small">Opens full screen like an app, works offline, and you stay signed in.</p>
      </div>

      <PasskeySettings />

      <BetaSettings />

      <div class="help">
        <span class="label section-title">Help</span>
        <!-- A real page, not an app route (pages/help/), so a plain link. -->
        <a class="btn btn-block" href="/help/">How PumpMap works</a>
        <a class="btn btn-block" :href="`mailto:${SUPPORT_EMAIL}`">Email {{ SUPPORT_EMAIL }}</a>
        <p class="muted small">
          Questions, bugs or ideas. A real person reads it.
          <a :href="LEGAL.privacy">Privacy Policy</a>
        </p>
      </div>

      <div class="data">
        <span class="label section-title">Your data</span>
        <button type="button" class="btn btn-block" :disabled="exporting" @click="downloadLog">
          {{ exporting ? "Preparing…" : "Download my log" }}
        </button>
        <p class="muted small">
          Every set you've logged, as a spreadsheet (CSV). Free, any time.
        </p>
        <template v-if="bodyOn">
          <button type="button" class="btn btn-block" :disabled="exportingBody" @click="downloadBodyStats">
            {{ exportingBody ? "Preparing…" : "Download body stats" }}
          </button>
          <p class="muted small">Every measurement, as a spreadsheet (CSV).</p>
        </template>
        <p v-if="dataError" class="error" role="alert">{{ dataError }}</p>
        <button type="button" class="btn btn-ghost delete" @click="askDelete">Delete account…</button>
      </div>

      <div class="card">
        <span class="muted">Signed in as</span>
        <div>{{ session.user?.email }}</div>
      </div>
      <button class="btn btn-block" @click="leave">Sign out</button>
    </section>
    <InstallHelpDialog :open="showingIosHelp" @close="showingIosHelp = false" />
    <ConfirmDialog
      :open="confirmingBodyOff"
      title="Turn off body stats?"
      confirm-label="Turn off and delete"
      danger
      :busy="bodyBusy"
      @confirm="turnOffBodyStats"
      @cancel="confirmingBodyOff = false"
    >
      This deletes every weight, body fat and height measurement you've entered. Download them
      first if you want a copy. This can't be undone.
    </ConfirmDialog>
    <DeleteAccountDialog
      :open="confirmingDelete"
      :email="session.user?.email ?? ''"
      :subscribed="subscribed"
      :busy="deletingAccount"
      :error="deleteError"
      @confirm="deleteAccount"
      @cancel="confirmingDelete = false"
    />
  </main>
</template>

<style scoped>
.small {
  font-size: 0.9rem;
}
/* Barbell: name over weight, so three fit across a phone. */
.bars button {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  line-height: 1.2;
  padding-block: 4px;
}
.bars small {
  font-weight: 500;
}
/* Every section in Settings is titled like the switch rows ("Log per set by default"). */
.help .btn + .btn,
.data .btn + p,
.data p + .btn,
.plan > * + * {
  margin-top: 8px;
}
.plan .card p {
  margin: 4px 0 0;
}
.delete {
  color: var(--danger);
  padding-left: 0;
  margin-top: 4px;
}
.data p {
  margin: 8px 0 0;
}
.warn {
  color: var(--danger);
}
.notice {
  margin: 8px 0 0;
  color: var(--success);
}
.section-title {
  font-size: 1rem;
  font-weight: 600;
  color: var(--text);
}
.presets {
  margin-bottom: 12px;
}
.presets button {
  display: grid;
  min-height: 52px;
  line-height: 1.2;
}
.presets small {
  font-size: 0.7rem;
  font-weight: 500;
}
/* Toggle switch: the whole row is the button, so the tap target is big. */
.switch-row {
  all: unset;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  min-height: var(--tap);
  cursor: pointer;
}
.switch-row > span:first-child {
  flex: 1;
  min-width: 0;
}
.switch-label {
  display: block;
  font-weight: 600;
}
.switch-row small {
  display: block;
  font-size: 0.85rem;
}
.switch {
  flex: none;
  position: relative;
  width: 52px;
  height: 32px;
  border-radius: 999px;
  background: var(--surface-2);
  border: 1px solid var(--border);
  transition: background 0.15s;
}
.knob {
  position: absolute;
  top: 3px;
  left: 3px;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  background: var(--text-muted);
  transition: transform 0.15s, background 0.15s;
}
.switch-row[aria-checked="true"] .switch {
  background: var(--accent);
  border-color: var(--accent);
}
.switch-row[aria-checked="true"] .knob {
  transform: translateX(20px);
  background: var(--accent-text);
}
.switch-row:focus-visible {
  outline: 3px solid var(--accent);
  outline-offset: 4px;
  border-radius: 8px;
}
@media (prefers-reduced-motion: reduce) {
  .switch,
  .knob {
    transition: none;
  }
}
</style>
