// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSqliteD1Harness } from "../../test/support/sqlite-d1";
import { requireActiveUser } from "../lib/auth.server";
import { createLoadContext } from "../lib/router-context";
import { action } from "./dashboard._index";

vi.mock("../lib/auth.server", () => ({ requireActiveUser: vi.fn() }));

describe("restaurant menu highlights", () => {
  let harness: ReturnType<typeof createSqliteD1Harness>;

  beforeEach(() => {
    harness = createSqliteD1Harness();
    harness.sqlite.exec(`
      INSERT INTO users (id, email) VALUES (1, 'owner@example.test'), (2, 'member@example.test');
      INSERT INTO restaurants (id, name, created_by) VALUES (1, 'Chophouse', 1);
    `);
    vi.mocked(requireActiveUser).mockResolvedValue({ id: 1, is_admin: 0 } as never);
  });
  afterEach(() => {
    harness.sqlite.close();
    vi.clearAllMocks();
  });

  function save(value?: string, id = "1") {
    const body = new URLSearchParams({ _action: "update_menu_highlights", restaurant_id: id });
    if (value !== undefined) body.set("menu_highlights", value);
    return action({
      request: new Request("https://example.test/dashboard", { method: "POST", body }),
      context: createLoadContext({ env: { DB: harness.db } } as never), params: {},
    } as never);
  }

  function highlights() {
    return harness.get("SELECT menu_highlights FROM restaurants WHERE id = 1")?.menu_highlights;
  }

  it("allows the suggester to save and an admin to clear highlights without an active poll", async () => {
    expect(await save("  Bone-in ribeye  ")).toEqual({ ok: true });
    expect(highlights()).toBe("Bone-in ribeye");
    vi.mocked(requireActiveUser).mockResolvedValue({ id: 2, is_admin: 1 } as never);
    expect(await save("  ")).toEqual({ ok: true });
    expect(highlights()).toBeNull();
  });

  it("rejects unrelated members, missing restaurants, unsafe IDs and invalid text", async () => {
    const error = { error: expect.any(String) };
    expect(await save("Special", "99")).toEqual(error);
    expect(await save("Special", "1e0")).toEqual(error);
    expect(await save("x".repeat(281))).toEqual(error);
    expect(await save()).toEqual(error);
    vi.mocked(requireActiveUser).mockResolvedValue({ id: 2, is_admin: 0 } as never);
    expect(await save("Special")).toEqual(error);
    expect(highlights()).toBeNull();
  });

  it("reports a failed write and preserves the previous text", async () => {
    await save("Original");
    harness.sqlite.exec("CREATE TRIGGER fail BEFORE UPDATE ON restaurants BEGIN SELECT RAISE(ABORT, 'failed'); END");
    expect(await save("Replacement")).toEqual({ error: expect.stringContaining("try again") });
    expect(highlights()).toBe("Original");
  });
});
