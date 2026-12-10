import { expect, test } from "vitest";
import { requireTestDatabase } from "./test-db.ts";

test.each([
  "postgresql://postgres:postgres@127.0.0.1:5432/pumpmap_test",
  "postgres://u:p@postgres:5432/pumpmap_e2e",
  "postgresql://u:p@host/pumpmap_test?sslmode=require",
])("accepts a test database: %s", (url) => {
  expect(requireTestDatabase(url)).toBe(url);
});

test.each([
  "postgresql://u:sekrit@host/pumpmap", // production's name
  "postgresql://u:sekrit@host/neondb?sslmode=require", // the Neon dev branch's
  "postgresql://u:sekrit@host/pumpmap?application_name=x_test",
  "postgresql://u:sekrit@host/pumpmap_test?dbname=pumpmap",
  "postgresql://u:sekrit@host/pumpmap_test_copy",
  "postgresql://u:sekrit@host_test",
  "sekrit",
])("refuses anything else, without showing the password: %s", (url) => {
  let message = "";
  try {
    requireTestDatabase(url);
  } catch (e) {
    message = (e as Error).message;
  }
  expect(message).toContain("TEST_DATABASE_URL");
  expect(message).not.toContain("sekrit");
});
