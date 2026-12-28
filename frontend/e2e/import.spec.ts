import { expect, test } from "./fixtures";

const csv = (rows: string[]) => ({
  name: "strong.csv",
  mimeType: "text/csv",
  buffer: Buffer.from(
    ["Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,RPE", ...rows].join("\n"),
  ),
});
const FILE = csv([
  '2025-02-24 15:10:32,"Legs",1h,"Bench Press (Barbell)",1,100,5,0,0,"","",',
  '2025-02-24 15:10:32,"Legs",1h,"Bench Press (Barbell)",2,105,5,0,0,"","",8',
  '2025-02-24 15:10:32,"Legs",1h,"Bench Press (Barbell)",Rest Timer,0,0,0,90,"","",',
  '2025-02-24 15:10:32,"Legs",1h,"Zercher Shuffle",1,40,8,0,0,"","",',
  '2025-02-26 15:10:32,"Legs",1h,"Pendlay Row (Barbell)",1,60,8,0,0,"","",',
]);

test("import a Strong log, import it again, then undo it", async ({ page, signIn }) => {
  await signIn();
  await page.getByRole("link", { name: "Settings" }).click();
  await page.getByRole("link", { name: "Import from another app" }).click();
  await expect(page).toHaveURL("/import");

  // The preview, before anything is saved. Strong's file has no unit, so it's asked for.
  await page.getByLabel("Choose file").setInputFiles(FILE);
  await expect(page.getByText("Strong: 2 workouts")).toBeVisible();
  await expect(page.getByText("4 sets of 3 exercises")).toBeVisible();
  await expect(page.getByRole("button", { name: "Pick a unit first" })).toBeDisabled();
  await page.getByRole("button", { name: "Kilograms (kg)" }).click();
  await expect(page.getByRole("list", { name: "Matched", exact: true })).toContainText("Bench Press");

  // One we don't have is matched by hand, the other stays the person's own.
  const missing = page.getByRole("list", { name: "Not in our list yet" });
  await expect(missing.getByRole("listitem")).toHaveCount(2);
  await missing.getByRole("button", { name: /Pendlay Row/ }).click();
  const dialog = page.getByRole("dialog", { name: "Pendlay Row (Barbell)" });
  await dialog.getByLabel("Which exercise is this?").fill("Barbell Row");
  await dialog.getByRole("button", { name: /^Barbell Row/ }).click();
  await expect(missing.getByRole("listitem")).toHaveCount(1);

  await page.getByRole("button", { name: "Import 4 sets" }).click();
  await expect(page.getByRole("status")).toContainText("Your history is in");
  await expect(page.getByRole("status")).toContainText("Added 3 entries.");

  // The same file again adds nothing.
  await page.getByLabel("Import another file").setInputFiles(FILE);
  await page.getByRole("button", { name: "Kilograms (kg)" }).click();
  await page.getByRole("button", { name: "Import 4 sets" }).click();
  await expect(page.getByRole("status")).toContainText("Nothing new to add");

  // It's in the log, on its own day, with no celebration.
  await page.goto("/day/2025-02-24");
  await expect(page.getByRole("link", { name: "Zercher Shuffle 40 kg" })).toBeVisible();
  await expect(page.getByText("New PR!")).toHaveCount(0);

  // Undo takes it all back, the new exercise included.
  await page.goto("/import");
  await page.getByRole("button", { name: /^Undo the Strong import/ }).click();
  const confirm = page.getByRole("dialog", { name: "Undo this import?" });
  await expect(confirm).toContainText("the 3 entries it added");
  await confirm.getByRole("button", { name: "Undo import" }).click();
  await expect(page.getByRole("button", { name: /^Undo the Strong import/ })).toHaveCount(0);
  await page.goto("/");
  await page.getByLabel("Find an exercise").fill("Zercher Shuffle");
  await expect(page.getByRole("link", { name: /Zercher Shuffle/ })).toHaveCount(0);
});

test("a file from somewhere else is refused in plain words", async ({ page, signIn }) => {
  await signIn();
  await page.goto("/import");
  await page.getByLabel("Choose file").setInputFiles({ name: "x.csv", mimeType: "text/csv", buffer: Buffer.from("name,age\nA,1") });
  await expect(page.getByRole("alert")).toContainText("doesn't look like a workout export");
});
