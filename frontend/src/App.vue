<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watchEffect } from "vue";
import { useRoute, useRouter } from "vue-router";
import AppLoader from "./components/AppLoader.vue";
import InstallHelpDialog from "./components/InstallHelpDialog.vue";
import OutboxBanner from "./components/OutboxBanner.vue";
import RestTimer from "./components/RestTimer.vue";
import UpdateBanner from "./components/UpdateBanner.vue";
import UpgradeDialog from "./components/UpgradeDialog.vue";
import { api, sendQueued } from "./lib/api";
import { scheduleWarmup } from "./lib/demo-warmup";
import { installOption, promptInstall } from "./lib/install";
import { enhanceLanding, showsLanding, startSlideshow, syncLanding } from "./lib/landing";
import { flush, startOutbox } from "./lib/outbox";
import { startRestAlerts } from "./lib/push";
import { resumeRest } from "./lib/rest";
import { session, setUser } from "./lib/session";

// The service worker is registered by UpdateBanner, which offers new versions instead of
// reloading on its own.

// Refresh the saved account details once per start (e.g. beta access granted since sign-in).
if (session.token) api.me().then(setUser, () => {});

// Send anything logged without signal as soon as there's a chance it gets through.
startOutbox(() => flush(session.user?.id, sendQueued));

// A rest timer that was running before a reload carries on.
resumeRest();

// On devices that turned it on, the API sends a notification if the phone is locked at the end.
startRestAlerts();

// Signed in: fetch the exercise demo's files when idle, so a demo works offline before it's
// first opened (lib/demo-warmup.ts). Visitors on the landing page don't pay for it.
watchEffect(() => {
  if (session.token) scheduleWarmup();
});
const route = useRoute();
const router = useRouter();
const showRestPill = computed(() => !!session.token && !/^\/exercise\/[^/]+$/.test(route.path));

// Signed out at /: the landing page (static, in index.html) instead of a screen. Before the first
// route resolves, the address bar decides, as index.html's own script did.
const landing = computed(() =>
  showsLanding(route.matched.length ? route.path : location.pathname, !!session.token),
);
watchEffect(() => syncLanding(landing.value));

// The landing page's install button: shown only where installing works (as in Settings).
const iosHelp = ref(false);
const installButton = document.querySelector<HTMLElement>("#landing [data-install]");
watchEffect(() => {
  if (installButton) installButton.hidden = !installOption();
});
let unhook = () => {};
onMounted(() => {
  const root = document.getElementById("landing");
  const unlink = enhanceLanding(
    root,
    (path) => router.push(path),
    async () => {
      if (installOption() === "prompt") await promptInstall();
      else iosHelp.value = true;
    },
  );
  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  const unshow = startSlideshow(root, { reducedMotion });
  unhook = () => {
    unlink();
    unshow();
  };
});
onBeforeUnmount(() => unhook());
</script>

<template>
  <UpdateBanner />
  <OutboxBanner />
  <!-- The rest timer follows you between screens. The logging form shows its own. -->
  <RestTimer v-if="showRestPill" pill />
  <!-- Keyed by path: going from one exercise straight to another ("Next: …" in a routine)
       builds a fresh screen instead of reusing the last one's state. Query changes (?day, ?week)
       keep the screen; those views watch their query. -->
  <RouterView v-if="!landing" :key="$route.path" />
  <AppLoader />
  <UpgradeDialog />
  <InstallHelpDialog :open="iosHelp" @close="iosHelp = false" />
</template>
