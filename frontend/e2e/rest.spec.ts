import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

// Playwright's clock (page.clock) fast-forwards the countdown instead of waiting minutes.

async function openExercise(page: Page, name: string) {
  await page.goto("/");
  await page.getByLabel("Find an exercise").fill(name);
  await page.getByRole("link", { name: new RegExp(`^${name}`) }).first().click();
  await expect(page.getByRole("heading", { name })).toBeVisible();
}

test("rest timer: interval from Settings, +30 s, follows you to other screens", async ({ page, signIn }) => {
  await page.clock.install();
  await signIn();

  await page.goto("/settings");
  const saved = page.waitForResponse((r) => r.url().endsWith("/api/me") && r.request().method() === "PATCH");
  await page.getByRole("button", { name: "1:30, muscle size" }).click();
  await saved;
  await expect(page.getByRole("button", { name: "1:30, muscle size" })).toHaveAttribute("aria-pressed", "true");

  await openExercise(page, "Bench Press");
  const timer = page.getByRole("group", { name: "Rest timer" });
  await timer.getByRole("button", { name: "Rest 1:30" }).click();
  await expect(timer.getByRole("timer")).toHaveText(/1:(30|29)/);

  await page.clock.fastForward("00:30");
  await expect(timer.getByRole("timer")).toHaveText(/1:00|0:59/);
  await timer.getByRole("button", { name: "Add 30 seconds" }).click();
  await expect(timer.getByRole("timer")).toHaveText(/1:(30|29)/);

  // Leaving the exercise: the same countdown is a pill at the top of the next screen.
  await page.goto("/");
  const pill = page.getByRole("group", { name: "Rest timer" });
  await expect(pill.getByRole("timer")).toBeVisible();

  await page.clock.fastForward("01:31");
  await expect(pill).toContainText("Rest done");
  await pill.getByRole("button", { name: "Clear the rest timer" }).click();
  await expect(pill).toHaveCount(0);
});

test("logging a set leaves the rest timer for the Rest button", async ({ page, signIn }) => {
  await signIn();
  await openExercise(page, "Bench Press");
  await page.getByLabel("Weight (lb)", { exact: true }).fill("135");
  await page.getByRole("button", { name: "Log it" }).click();
  await expect(page.getByRole("status")).toHaveText("Logged");
  await expect(page.getByRole("button", { name: "Rest 2:00" })).toBeVisible();
  await expect(page.getByRole("timer")).toHaveCount(0);
});

test("locked-phone alert: on in Settings, then the API follows each rest", async ({ page, signIn }) => {
  // Vite's dev server has no service worker and a test browser no push service, so the browser's
  // half is a stand-in; the API is real. (Its address is never called: the rest is cleared.)
  await page.addInitScript(() => {
    let made: object | null = null;
    const pushManager = {
      getSubscription: async () => made,
      subscribe: async (options: PushSubscriptionOptionsInit) =>
        (made = {
          endpoint: `https://fcm.googleapis.com/fcm/send/e2e-${Math.random()}`,
          options,
          unsubscribe: async () => !(made = null),
        }),
    };
    navigator.serviceWorker.getRegistration = async () =>
      ({ active: {}, pushManager, getNotifications: async () => [] }) as unknown as ServiceWorkerRegistration;
    Object.defineProperty(Notification, "permission", { get: () => "granted" });
    Notification.requestPermission = async () => "granted";
  });
  await signIn();
  const toRest = () =>
    page.waitForResponse((r) => r.url().endsWith("/api/push/rest") && r.request().method() === "POST");

  // Off: a running rest says the alert exists, and its link lands on the switch.
  await openExercise(page, "Bench Press");
  await page.getByRole("button", { name: "Rest 2:00" }).click();
  await page.getByRole("link", { name: "Turn on rest alerts in Settings" }).click();
  const toggle = page.getByRole("switch", { name: /Alert when your phone is locked/ });
  await expect(toggle).toBeInViewport();
  await page.getByRole("button", { name: "Clear the rest timer" }).click();
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "true");

  await openExercise(page, "Bench Press");
  const timer = page.getByRole("group", { name: "Rest timer" });
  let told = toRest();
  await timer.getByRole("button", { name: "Rest 2:00" }).click();
  let response = await told;
  await expect(page.getByRole("link", { name: "Turn on rest alerts in Settings" })).toHaveCount(0);
  expect(response.status()).toBe(204);
  expect(response.request().postDataJSON().seconds).toBeGreaterThan(115);

  told = toRest();
  await timer.getByRole("button", { name: "Clear the rest timer" }).click();
  response = await told;
  expect(response.status()).toBe(204);
  expect(response.request().postDataJSON().seconds).toBeNull();

  // Still on after a reload; off drops the device from the API.
  await page.goto("/settings");
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  const removed = page.waitForResponse((r) => r.request().method() === "DELETE");
  await toggle.click();
  expect((await removed).status()).toBe(204);
  await expect(toggle).toHaveAttribute("aria-checked", "false");
});
