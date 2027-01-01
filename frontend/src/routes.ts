// Every screen, with where its Back button may go (meta.back). Back only ever moves up toward
// Home, so it can't send you in a circle: lib/back.ts follows these rules, routes.test.ts fails
// if a screen has none or they could loop, and docs/NAVIGATION.md draws them
// (`npm run nav:diagram`). Adding a screen: give it meta.screen and meta.back here first.
import type { RouteRecordRaw } from "vue-router";

const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

export const routes: RouteRecordRaw[] = [
  {
    path: "/signin",
    component: () => import("./views/SignInView.vue"),
    meta: { public: true, screen: "Sign in" },
  },
  { path: "/", component: () => import("./views/HomeView.vue"), meta: { screen: "Home" } },
  {
    path: "/favorites",
    component: () => import("./views/FavoritesView.vue"),
    // "View all" on Home. Its equipment chip is in the URL (?equipment=Cable).
    meta: { screen: "Favorites", back: { parents: ["/"] } },
  },
  {
    path: "/recent",
    component: () => import("./views/RecentView.vue"),
    meta: { screen: "Recent", back: { parents: ["/"] } },
  },
  {
    path: "/exercise/:id",
    component: () => import("./views/ExerciseView.vue"),
    props: (route) => ({ id: Number(route.params.id) }),
    meta: {
      screen: "Exercise",
      // Opened from Home (search, a day, a routine's progress), one of its "View all" screens, or
      // a day summary (?day=2026-12-10, also set while following a routine), or a month's or year's
      // recap in the training summary. Opened directly, back to Home's view of that day.
      back: {
        parents: ["/", "/favorites", "/recent", "/day/:date", "/summary"],
        fallback: (route) => (isDay(route.query.day) ? `/?day=${route.query.day}` : "/"),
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
    path: "/day/:date",
    component: () => import("./views/DayView.vue"),
    props: (route) => ({ date: String(route.params.date) }),
    // From Home (a day), a day in the week summary, or a finished routine's exercise.
    meta: { screen: "Day summary", back: { parents: ["/", "/summary"] } },
  },
  {
    // Workout pages became day summaries (2026-12-10): old links open the run's day.
    path: "/workout/:id",
    component: () => import("./views/DayView.vue"),
    beforeEnter: async (to) => {
      try {
        const [{ api }, { workoutDay }] = await Promise.all([import("./lib/api"), import("./lib/workout")]);
        return `/day/${workoutDay(await api.workout(Number(to.params.id)))}`;
      } catch {
        return "/";
      }
    },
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
    // A routine shared by link; anyone can see it.
    path: "/r/:token",
    component: () => import("./views/SharedRoutineView.vue"),
    props: (route) => ({ token: String(route.params.token) }),
    meta: { public: true, screen: "Shared routine", back: { parents: ["/"] } },
  },
  {
    path: "/summary",
    component: () => import("./views/SummaryView.vue"),
    // Week, or a month's or year's recap (?view=month&day=2026-11-30).
    meta: { screen: "Training summary", back: { parents: ["/"] } },
  },
  {
    path: "/settings",
    component: () => import("./views/SettingsView.vue"),
    meta: { screen: "Settings", back: { parents: ["/"] } },
  },
  {
    // From Settings > Your data.
    path: "/import",
    component: () => import("./views/ImportView.vue"),
    meta: { screen: "Import history", back: { parents: ["/settings"] } },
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
        parents: ["/settings", "/", "/routines", "/exercise/:id/progress"],
      },
    },
  },
  { path: "/:pathMatch(.*)*", redirect: "/" },
];
