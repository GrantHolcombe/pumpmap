<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import CodeInput from "../components/CodeInput.vue";
import { api } from "../lib/api";
import { LEGAL } from "../lib/legal";
import { autofillAvailable, markCodeSignIn, passkeysSupported, signInWithPasskey } from "../lib/passkeys";
import { signIn } from "../lib/session";
import { pendingShare } from "../lib/share";

const router = useRouter();
// Just deleted the account (Settings): say so once.
const deleted = useRoute().query.deleted === "1";
const step = ref<"email" | "code">("email");
const email = ref("");
const code = ref("");
const busy = ref(false);
const error = ref("");
// A new key remounts CodeInput, which clears the boxes and focuses the first one.
const codeKey = ref(0);

const codeForm = ref<HTMLFormElement>();

function resetCode() {
  code.value = "";
  codeKey.value++;
}

// When the keyboard opens (the visual viewport shrinks), bring the code form to the top so the
// boxes aren't hidden behind it. Does nothing when there's nothing to scroll.
function keepCodeVisible() {
  if (step.value === "code") codeForm.value?.scrollIntoView({ block: "start", behavior: "smooth" });
}
onMounted(() => window.visualViewport?.addEventListener("resize", keepCodeVisible));
onBeforeUnmount(() => window.visualViewport?.removeEventListener("resize", keepCodeVisible));

// Passkeys: the email field offers them in the keyboard's suggestions (where the browser can),
// and the button asks with the browser's dialog. Only one request can be open at a time, so the
// suggestion request is cancelled before the button's starts, and restarted after.
const canPasskey = passkeysSupported();
const passkeyBusy = ref(false);
let autofill: AbortController | null = null;

// Came from a shared routine's "Add to my routines": back to it, which adds it.
const sharedToken = pendingShare();

function done() {
  router.replace(sharedToken ? `/r/${sharedToken}` : "/");
}

async function startAutofill() {
  if (autofill || step.value !== "email" || !(await autofillAvailable())) return;
  const controller = new AbortController();
  autofill = controller;
  try {
    if (await signInWithPasskey({ conditional: true, signal: controller.signal })) done();
  } catch (e) {
    if (!controller.signal.aborted) error.value = (e as Error).message;
  } finally {
    if (autofill === controller) autofill = null;
  }
}

function stopAutofill() {
  autofill?.abort();
  autofill = null;
}

async function passkeyButton() {
  stopAutofill();
  error.value = "";
  passkeyBusy.value = true;
  try {
    if (await signInWithPasskey()) return done();
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    passkeyBusy.value = false;
  }
  startAutofill();
}

onMounted(() => canPasskey && startAutofill());
onBeforeUnmount(stopAutofill);
watch(step, (now) => (now === "email" ? canPasskey && startAutofill() : stopAutofill()));

async function sendCode() {
  error.value = "";
  busy.value = true;
  try {
    await api.requestCode(email.value.trim());
    step.value = "code";
    resetCode();
    nextTick(keepCodeVisible);
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}

async function verify() {
  if (busy.value || code.value.length !== 6) return;
  error.value = "";
  busy.value = true;
  try {
    const { token, user } = await api.verify(email.value.trim(), code.value);
    signIn(token, user);
    markCodeSignIn(); // Home may offer a passkey for next time
    done();
  } catch (e) {
    error.value = (e as Error).message;
    resetCode();
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <main class="signin" :class="{ compact: step === 'code' }">
    <div class="brand">
      <img src="/favicon.svg" alt="" width="64" height="64" />
      <h1>PumpMap</h1>
      <p class="muted">Log your lifts. Beat last time.</p>
    </div>

    <p v-if="deleted" class="card notice" role="status">
      Your account and everything in it are deleted.
    </p>
    <p v-if="sharedToken" class="card share" role="status">
      Sign in to add the routine. New here? Your email makes a free account.
    </p>
    <form v-if="step === 'email'" class="card stack" @submit.prevent="sendCode">
      <template v-if="canPasskey">
        <button
          type="button"
          class="btn btn-block"
          :disabled="passkeyBusy || busy"
          @click="passkeyButton"
        >
          {{ passkeyBusy ? "Checking…" : "Sign in with a passkey" }}
        </button>
        <p class="or muted small" aria-hidden="true">or</p>
      </template>
      <div>
        <label class="label" for="email">Email</label>
        <input
          id="email"
          v-model="email"
          class="input"
          type="email"
          autocomplete="username webauthn"
          inputmode="email"
          required
          placeholder="you@example.com"
        />
      </div>
      <button class="btn btn-primary btn-block" :disabled="busy || !email">
        {{ busy ? "Sending…" : "Email me a code" }}
      </button>
      <p class="muted small">
        No password. We'll email you a 6-digit code.
        <!-- A real page, not an app route (pages/legal/), so a plain link. -->
        <a :href="LEGAL.privacy">Privacy Policy</a>
      </p>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
    </form>
    <!-- The landing page (signed out at /), for anyone who came straight here. -->
    <p v-if="step === 'email'" class="about"><RouterLink to="/">What's PumpMap?</RouterLink></p>

    <form v-else ref="codeForm" class="card stack" @submit.prevent="verify">
      <p>
        We sent a code to <strong>{{ email }}</strong
        >. It works for 10 minutes.
      </p>
      <div>
        <span class="label">Sign-in code</span>
        <CodeInput :key="codeKey" :disabled="busy" @change="code = $event" @complete="verify" />
      </div>
      <button class="btn btn-primary btn-block" :disabled="busy || code.length !== 6">
        {{ busy ? "Checking…" : "Sign in" }}
      </button>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
      <div class="row">
        <button type="button" class="btn btn-ghost" :disabled="busy" @click="sendCode">Send a new code</button>
        <button type="button" class="btn btn-ghost" @click="step = 'email'">Different email</button>
      </div>
    </form>
  </main>
</template>

<style scoped>
.notice {
  margin: 0 0 12px;
  color: var(--success);
}
.share {
  margin: 0 0 12px;
}
.signin {
  padding-top: 8vh;
}
.brand {
  text-align: center;
  margin-bottom: 24px;
}
.brand img {
  border-radius: 16px;
}
.brand h1 {
  margin-top: 12px;
  font-size: 2rem;
}
.brand p {
  margin: 4px 0 0;
}
/* Code step: the phone keyboard takes the bottom half of the screen, so shrink the header to
   one row and keep the code boxes high. */
.compact {
  padding-top: 0;
}
.compact .brand {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  margin-bottom: 12px;
}
.compact .brand img {
  width: 36px;
  height: 36px;
  border-radius: 8px;
}
.compact .brand h1 {
  margin: 0;
  font-size: 1.4rem;
}
.compact .brand p {
  display: none;
}
.small {
  font-size: 0.9rem;
  margin: 0;
}
.or {
  display: flex;
  align-items: center;
  gap: 12px;
}
.or::before,
.or::after {
  content: "";
  flex: 1;
  border-top: 1px solid var(--border);
}
.about {
  text-align: center;
  margin: 16px 0 0;
}
.about a {
  display: inline-flex;
  align-items: center;
  min-height: 44px;
  color: var(--text-muted);
}
.row {
  display: flex;
  justify-content: space-between;
  flex-wrap: wrap;
}
</style>
