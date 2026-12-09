<script setup lang="ts">
// Settings > Delete account. Says what goes, and the account's email has to be typed again before
// the button works (the API checks it too), so it can't happen by a stray tap.
import { computed, ref, watch } from "vue";
import AppModal from "./AppModal.vue";

const props = defineProps<{
  open: boolean;
  email: string;
  /** Has a Stripe subscription that deleting will cancel. */
  subscribed: boolean;
  busy?: boolean;
  error?: string;
}>();
const emit = defineEmits<{ confirm: [email: string]; cancel: [] }>();

const typed = ref("");
watch(
  () => props.open,
  (open) => open && (typed.value = ""),
);
const matches = computed(() => typed.value.trim().toLowerCase() === props.email.toLowerCase());

function confirm() {
  if (matches.value && !props.busy) emit("confirm", typed.value);
}
</script>

<template>
  <AppModal :open="open" title="Delete your account?" :busy="busy" placement="top" @close="emit('cancel')">
    <form id="delete-account-form" class="stack fields" @submit.prevent="confirm">
      <p>
        This deletes your account and everything in it: your whole log, custom exercises, workouts,
        routines and body stats. It can't be undone.
      </p>
      <p v-if="subscribed">
        Your Pro subscription is cancelled now, and you won't be charged again.
      </p>
      <p class="muted small">Want a copy first? Close this and tap Download my log.</p>
      <div>
        <label class="label" for="delete-email">Type <strong>{{ email }}</strong> to confirm</label>
        <input
          id="delete-email"
          v-model="typed"
          class="input"
          type="email"
          autocomplete="off"
          autocapitalize="off"
          spellcheck="false"
          inputmode="email"
        />
      </div>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
    </form>
    <template #actions>
      <button type="button" class="btn" :disabled="busy" @click="emit('cancel')">Cancel</button>
      <button
        type="submit"
        form="delete-account-form"
        class="btn btn-danger"
        :disabled="busy || !matches"
      >
        {{ busy ? "Deleting…" : "Delete account" }}
      </button>
    </template>
  </AppModal>
</template>

<style scoped>
.fields {
  color: var(--text);
  margin-top: 8px;
}
.fields p {
  margin: 0;
}
.small {
  font-size: 0.9rem;
}
</style>
