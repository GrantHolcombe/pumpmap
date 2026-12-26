// Every screen opens at the top, and nothing moves the page while the screens swap.
//
// iPhone bug (Grant, 2026-12-25): pick an exercise from the lists low on Home, open its
// instructions, press Back, and the top of Home (the first 512pt, one of Safari's paint tiles, or
// the whole screen) stays blank until you scroll. Exercises near the top of Home were fine. The
// likely cause: on Back the browser restores Home's old, far-down position while Home is still a
// short "Loading…", and iOS goes on painting for a position the page no longer has. So
// router.ts turns that restoring off. Leaving a scrolled screen has the same shape (the page
// jumps to the top in the same step as the swap; see WebKit bug 310087), so the guard here
// scrolls up first. Only an iPhone shows the bug: the tests check the setup, not the paint.

/** iOS runs no frames while the app is hidden, so never wait on them for longer than this. */
const MAX_WAIT_MS = 100;

/** Two frames: one to draw the page at the top, one for the browser to have taken it in. */
function framesDrawn(): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, MAX_WAIT_MS);
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        clearTimeout(timer);
        resolve();
      }),
    );
  });
}

/** Router guard: going to another screen, scroll to the top and let it draw first. */
export async function scrollUpBeforeLeaving(to: { path: string }, from: { path: string }) {
  if (to.path === from.path || window.scrollY <= 0) return;
  window.scrollTo(0, 0);
  await framesDrawn();
}
