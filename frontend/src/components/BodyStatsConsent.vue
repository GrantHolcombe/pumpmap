<script setup lang="ts">
// The consent screen for body stats (health data under Washington's My Health My Data Act and
// similar laws). Shown on the Body screen until the person agrees; nothing is stored before.
// The wording is versioned (CONSENT_VERSION in lib/body-stats.ts, BODY_STATS_CONSENT_VERSION in
// the API): changing what it promises means bumping both, so everyone is asked again.
import { ref } from "vue";
import { api } from "../lib/api";
import { useBack } from "../lib/back";
import { CONSENT_VERSION } from "../lib/body-stats";
import { HEALTH_DATA } from "../lib/legal";
import { setUser } from "../lib/session";

defineProps<{ again?: boolean }>();
const goBack = useBack();
const busy = ref(false);
const error = ref("");

async function agree() {
  busy.value = true;
  error.value = "";
  try {
    setUser(await api.bodyStatsConsent(CONSENT_VERSION));
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <section class="card consent" aria-labelledby="consent-title">
    <h2 id="consent-title">Track your body stats?</h2>
    <p v-if="again" class="muted">We've changed how body stats work, so please read this again.</p>
    <p>
      PumpMap can keep a log of your body weight, body fat % and height, and chart how they change.
    </p>
    <ul>
      <li>
        This is health information. We use it only to show it back to you, chart it, and work out
        volume for bodyweight and assisted exercises.
      </li>
      <li>
        It's stored with the rest of your account by the companies that host the app for us. We
        never sell it, share it for advertising, or put it in emails.
      </li>
      <li>
        It's included when you download your data and deleted when you delete your account.
        Turning body stats off in Settings deletes everything you've entered.
      </li>
    </ul>
    <p><a :href="HEALTH_DATA">Read the Health Data Notice</a></p>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <div class="actions">
      <button type="button" class="btn btn-ghost" :disabled="busy" @click="goBack">Not now</button>
      <button type="button" class="btn btn-primary" :disabled="busy" @click="agree">
        {{ busy ? "Turning on…" : "Turn on body stats" }}
      </button>
    </div>
  </section>
</template>

<style scoped>
.consent h2 {
  color: var(--text);
  margin: 0 0 8px;
  font-size: 1.2rem;
}
.consent ul {
  padding-left: 20px;
  margin: 8px 0;
}
.consent li + li {
  margin-top: 6px;
}
.actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 12px;
}
</style>
