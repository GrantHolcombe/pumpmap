// Every screen, with where its Back button may go (meta.back). Back only ever moves up toward
// Home, so it can't send you in a circle: lib/back.ts follows these rules, routes.test.ts fails
// if a screen has none or they could loop, and docs/NAVIGATION.md draws them
// (`npm run nav:diagram`). Adding a screen: give it meta.screen and meta.back here first.
import type { RouteRecordRaw } from "vue-router";

export const routes: RouteRecordRaw[] = [
  {
    path: "/signin",
    component: () => import("./views/SignInView.vue"),
    meta: { public: true, screen: "Sign in" },
  },
  { path: "/", component: () => import("./views/HomeView.vue"), meta: { screen: "Home" } },
  {
    path: "/exercise/:id",
    component: () => import("./views/ExerciseView.vue"),
    props: (route) => ({ id: Number(route.params.id) }),
    meta: {
      screen: "Exercise",
      // Opened from Home (search, a day) or a workout. Opened directly, back to its workout if
      // it's part of one.
      back: {
        parents: ["/", "/workout/:id"],
        fallback: (route) => (route.query.workout ? `/workout/${String(route.query.workout)}` : "/"),
      },
    },
  },
  {
    path: "/exercise/:id/progress",
    component: () => import("./views/ProgressView.vue"),
    props: (route) => ({ id: Number(route.params.id) }),
    meta: { screen: "Progress chart", back: { parents: ["/exercise/:id"] } },
  },
  {
    path: "/workout/:id",
    component: () => import("./views/WorkoutView.vue"),
    props: (route) => ({ id: Number(route.params.id) }),
    // From Home (a day) or started from Routines.
    meta: { screen: "Workout", back: { parents: ["/", "/routines"] } },
  },
  {
    path: "/routines",
    component: () => import("./views/RoutinesView.vue"),
    meta: { screen: "Routines", back: { parents: ["/"] } },
  },
  {
    path: "/routines/:id",
    component: () => import("./views/RoutineEditView.vue"),
    // "new" makes a routine; a number edits one.
    props: (route) => ({ id: route.params.id === "new" ? null : Number(route.params.id) }),
    meta: { screen: "Routine editor", back: { parents: ["/routines"] } },
  },
  {
    path: "/summary",
    component: () => import("./views/SummaryView.vue"),
    meta: { screen: "Week summary", back: { parents: ["/"] } },
  },
  {
    path: "/settings",
    component: () => import("./views/SettingsView.vue"),
    meta: { screen: "Settings", back: { parents: ["/"] } },
  },
  {
    path: "/body",
    component: () => import("./views/BodyView.vue"),
    // From Home's header, or Settings > Body stats.
    meta: { screen: "Body stats", back: { parents: ["/", "/settings"] } },
  },
  {
    path: "/pro",
    component: () => import("./views/ProView.vue"),
    // Opened from Settings, or from the upgrade dialog on whichever screen had the Pro feature.
    meta: {
      screen: "Go Pro",
      back: {
        parents: ["/settings", "/", "/routines", "/summary", "/workout/:id", "/exercise/:id/progress"],
      },
    },
  },
  { path: "/:pathMatch(.*)*", redirect: "/" },
];
