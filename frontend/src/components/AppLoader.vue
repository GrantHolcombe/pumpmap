<script setup lang="ts">
// Full-screen loader: a dark overlay with the animated logo (LoaderMark.vue). Shown only for
// loads slower than SHOW_AFTER_MS (lib/loading.ts).
import { watch } from "vue";
import LoaderMark from "./LoaderMark.vue";
import { loaderVisible } from "../lib/loading";

// Screen readers: the page is busy while it shows.
watch(loaderVisible, (on) => document.body.setAttribute("aria-busy", String(on)));
</script>

<template>
  <Transition name="fade">
    <div v-if="loaderVisible" class="loader" role="status" aria-label="Loading">
      <LoaderMark class="mark" />
      <span class="sr-only">Loading</span>
    </div>
  </Transition>
</template>

<style scoped>
.loader {
  position: fixed;
  inset: 0;
  z-index: 100;
  display: grid;
  place-items: center;
  background: rgb(10 11 14 / 0.72);
  backdrop-filter: blur(2px);
}
.mark {
  border-radius: 22px;
  box-shadow: 0 10px 40px rgb(0 0 0 / 0.45);
}
.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.15s;
}
.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}
</style>
