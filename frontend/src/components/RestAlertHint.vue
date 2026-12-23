<script setup lang="ts">
// Under a running rest timer on the logging form, while the locked-phone alert is off: says it
// exists and links to its switch in Settings. Not shown to someone who blocked notifications, or
// where the browser can't show them (lib/push.ts).
import { computed } from "vue";
import { currentSupport, restAlertOn } from "../lib/push";
import { phaseOf, rest } from "../lib/rest";

const shown = computed(() => {
  if (phaseOf(rest.endsAt, rest.now) !== "running" || restAlertOn()) return false;
  const support = currentSupport();
  return support === "yes" || support === "install";
});
</script>

<template>
  <p v-if="shown" class="muted hint">
    Locking your phone? <RouterLink to="/settings#rest-alert">Turn on rest alerts in Settings</RouterLink>
  </p>
</template>

<style scoped>
.hint {
  margin: 8px 0 0;
  font-size: 0.9rem;
}
</style>
