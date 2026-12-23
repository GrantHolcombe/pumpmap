<script setup lang="ts">
// Settings > Rest between sets: the locked-phone alert, a switch for this device (lib/push.ts).
// Where it can't work it says why instead: an iPhone needs PumpMap on the Home Screen first.
import { computed, onMounted, ref } from "vue";
import { currentSupport, restAlertOn, turnOffAlert, turnOnAlert } from "../lib/push";

// Follows the account: its details can arrive after Settings opens (the first start after an
// update). The browser's permission isn't reactive, so `asked` checks it again after a tap.
const asked = ref(0);
const support = computed(() => (asked.value, currentSupport()));
const on = computed(() => support.value === "yes" && restAlertOn());
const busy = ref(false);
const error = ref("");

// From the hint under the rest timer (RestAlertHint.vue): Settings is long, so go to the switch.
const box = ref<HTMLElement>();
onMounted(() => {
  if (location.hash === "#rest-alert") box.value?.scrollIntoView({ block: "center" });
});

async function toggle() {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  try {
    if (on.value) await turnOffAlert();
    else await turnOnAlert();
  } catch (e) {
    error.value = (e as Error).message;
  } finally {
    asked.value++; // they may have just said no
    busy.value = false;
  }
}
</script>

<template>
  <div v-if="support" id="rest-alert" ref="box" class="rest-alert">
    <button
      v-if="support === 'yes'"
      type="button"
      class="switch-row"
      role="switch"
      :aria-checked="on"
      :disabled="busy"
      @click="toggle"
    >
      <span>
        <span class="switch-label">Alert when your phone is locked</span>
        <small class="muted">
          A notification when your rest is over. Needs signal when the rest starts. Only for this
          device.
        </small>
      </span>
      <span class="switch" aria-hidden="true"><span class="knob" /></span>
    </button>
    <template v-else>
      <span class="switch-label">Alert when your phone is locked</span>
      <p class="muted small">
        <template v-if="support === 'install'">
          On iPhone and iPad this only works once PumpMap is on your Home Screen. Add it, open it
          from there, and turn this on in Settings.
          <a href="/help/install/#iphone">How to add it</a>
        </template>
        <template v-else-if="support === 'blocked'">
          Notifications are blocked for PumpMap. Allow them in your phone's or browser's settings,
          then come back here.
        </template>
        <template v-else>This browser can't show notifications from PumpMap.</template>
      </p>
    </template>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
  </div>
</template>

<style scoped>
.rest-alert {
  margin-top: 16px;
}
.small {
  font-size: 0.9rem;
  margin: 4px 0 0;
}
</style>
