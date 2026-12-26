// Every screen opens at the top, and the scroll there happens before the screens swap, not with
// it. Swapping a long, scrolled screen for a short "Loading…" one makes the browser jump to the
// top in the same step as the page change, and iOS seems to go on painting for the old position:
// Back from a scrolled exercise left exactly the first 512pt of Home (one of Safari's paint
// tiles) blank until a scroll (Grant, 2026-12-25). WebKit bug 310087 describes the same stale
// position. Only an iPhone shows it, so the tests check the order, not the paint.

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
