import { createRouter, createWebHistory } from "vue-router";
import { scrollUpBeforeLeaving } from "./lib/leave-screen";
import { stopPhoneLinks } from "./lib/phone-links";
import { session } from "./lib/session";
import { routes } from "./routes";

export const router = createRouter({ history: createWebHistory(), routes });

router.beforeEach((to) => {
  // Signed out at /: the landing page (index.html, lib/landing.ts) shows instead of Home.
  if (to.path === "/" && !session.token) return true;
  if (!to.meta.public && !session.token) return { path: "/signin" };
  if (to.path === "/signin" && session.token) return { path: "/" };
});

// Screens open at the top: the browser mustn't restore an old position on Back, which left Home
// blank on iPhone (lib/leave-screen.ts).
history.scrollRestoration = "manual";
router.beforeResolve(scrollUpBeforeLeaving);

// Signed in (including just now): weights and reps must not become phone links on iOS.
router.afterEach(() => {
  if (session.token) stopPhoneLinks();
});
