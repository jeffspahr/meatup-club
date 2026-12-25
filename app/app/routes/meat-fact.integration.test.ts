// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createSqliteD1Harness, type SqliteD1Harness } from "../../test/support/sqlite-d1";
import { createLoadContext } from "../lib/router-context";
import { commitSession, getSession } from "../lib/session.server";
import { action as profile } from "./dashboard.profile";
import { action as admin } from "./dashboard.admin.members";

describe("member meat facts", () => {
  let harness: SqliteD1Harness;
  beforeEach(() => {
    harness = createSqliteD1Harness();
    harness.sqlite.exec(`INSERT INTO users (id, email, name, is_admin) VALUES
      (1, 'admin@example.com', 'Admin', 1), (2, 'member@example.com', 'Member', 0)`);
  });
  afterEach(() => harness.sqlite.close());

  async function submit(route: typeof profile | typeof admin, fact: string, extra = {}, asAdmin = false) {
    const session = await getSession();
    session.set("userId", asAdmin ? 1 : 2);
    session.set("email", asAdmin ? "admin@example.com" : "member@example.com");
    return route({
      request: new Request("https://meatup.club/dashboard", {
        method: "POST",
        headers: { Cookie: (await commitSession(session)).split(";")[0] },
        body: new URLSearchParams({
          _action: route === profile ? "update_meat_fact" : "update",
          user_id: "2", name: "Member", meat_fact: fact, ...extra,
        }),
      }),
      context: createLoadContext({ env: { DB: harness.db } } as never), params: {},
    } as never);
  }

  function facts() {
    return harness.all("SELECT meat_fact FROM users ORDER BY id");
  }

  it("only edits the signed-in member and clears blank facts", async () => {
    expect(await submit(profile, "  Steak night! ", { user_id: "1" })).toHaveProperty("success");
    expect(facts()).toEqual([{ meat_fact: null }, { meat_fact: "Steak night!" }]);
    await submit(profile, "   ");
    expect(facts()).toEqual([{ meat_fact: null }, { meat_fact: null }]);
  });

  it("allows admin overrides but preserves a newer member edit on unrelated admin saves", async () => {
    await expect(submit(admin, "Ribs")).rejects.toMatchObject({ status: 302 });
    expect(await submit(admin, "Ribs", { phone_number: "555-123-4567" }, true)).toBeInstanceOf(Response);
    expect(facts()[1]).toEqual({ meat_fact: "Ribs" });
    await submit(profile, "Brisket");
    expect(await submit(admin, "Ribs", { original_meat_fact: "Ribs" }, true)).toBeInstanceOf(Response);
    expect(facts()[1]).toEqual({ meat_fact: "Brisket" });
    await submit(admin, "", { original_meat_fact: "Brisket" }, true);
    expect(facts()[1]).toEqual({ meat_fact: null });
  });

  it("rejects oversized facts on both routes and reports write failures", async () => {
    expect(await submit(profile, "a".repeat(161))).toHaveProperty("error");
    expect(await submit(admin, "b".repeat(161), {}, true)).toHaveProperty("error");
    harness.sqlite.exec("CREATE TRIGGER fail_fact BEFORE UPDATE ON users BEGIN SELECT RAISE(ABORT, 'failed'); END");
    expect(await submit(profile, "Ribs")).toHaveProperty("error");
    expect(await submit(admin, "Ribs", {}, true)).toHaveProperty("error");
    expect(facts()).toEqual([{ meat_fact: null }, { meat_fact: null }]);
  });
});
