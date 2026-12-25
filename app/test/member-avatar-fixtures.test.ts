// @vitest-environment node
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { createSqliteD1Harness } from "./support/sqlite-d1";

it("preserves the seeded admin when SQLite reuses the former avatar fixture range", () => {
  const { sqlite, all } = createSqliteD1Harness();
  const runFixture = (name: string) => sqlite.exec(readFileSync(`e2e/fixtures/${name}.sql`, "utf8"));
  try {
    sqlite.exec("INSERT INTO users (id, email) VALUES (910002, 'previous@example.test'); DELETE FROM users;");
    runFixture("seed");
    runFixture("admin-poll");
    const before = all("SELECT * FROM users");
    expect(before).toMatchObject([{ id: 910003, is_admin: 1 }]);
    runFixture("member-avatars-cleanup");
    runFixture("member-avatars");
    expect(all("SELECT id FROM users")).toHaveLength(10);
    runFixture("member-avatars-cleanup");
    expect(all("SELECT * FROM users")).toEqual(before);
  } finally {
    sqlite.close();
  }
});
