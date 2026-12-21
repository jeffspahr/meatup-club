// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSqliteD1Harness, type SqliteD1Harness } from "../../test/support/sqlite-d1";
import { createLoadContext } from "../lib/router-context";
import { commitSession, getSession } from "../lib/session.server";
import { requireActiveUser } from "../lib/auth.server";
import { loader as oauthCallback } from "./auth.google.callback";
import { action as manageMember } from "./dashboard.admin.members";
import { action as acceptInvite } from "./accept-invite";

async function sessionCookie(values: { userId?: number; email?: string; oauth_state?: string }) {
  const session = await getSession();
  if (values.userId !== undefined) session.set("userId", values.userId);
  if (values.email !== undefined) session.set("email", values.email);
  if (values.oauth_state !== undefined) session.set("oauth_state", values.oauth_state);
  return (await commitSession(session)).split(";")[0];
}

describe("membership admission with the canonical schema", () => {
  let harness: SqliteD1Harness;

  beforeEach(() => {
    harness = createSqliteD1Harness();
    harness.sqlite.exec("DELETE FROM email_templates");
    vi.stubGlobal("fetch", vi.fn(async (url: string) => Response.json(
      url.includes("api.resend.com") ? { id: "invite-message" } : url.includes("/token")
        ? { access_token: "test-token" }
        : { id: "google-member", email: "member@example.com", verified_email: true, hd: "example.com", name: "Member" }
    )));
  });

  afterEach(() => {
    harness.sqlite.close();
    vi.unstubAllGlobals();
  });

  function context(resendApiKey?: string) {
    return createLoadContext({ env: { DB: harness.db, RESEND_API_KEY: resendApiKey } } as never);
  }

  async function sendInvitation(email: string, options: { templateId?: string; resendApiKey?: string; name?: string } = {}) {
    const admin = harness.get<{ id: number }>("SELECT id FROM users WHERE email = 'admin@example.com'");
    const adminId = admin?.id ?? harness.insert("INSERT INTO users (email, status, is_admin) VALUES (?, 'active', 1)", "admin@example.com");
    return manageMember({
      request: new Request("https://meatup.club/dashboard/admin/members", {
        method: "POST",
        headers: { Cookie: await sessionCookie({ userId: adminId, email: "admin@example.com" }) },
        body: new URLSearchParams({ _action: "invite", email, name: options.name ?? "Invited Member", template_id: options.templateId ?? "" }),
      }),
      context: context(options.resendApiKey), params: {},
    } as never);
  }

  it.each([
    ["new", "default"], ["pending", "default"],
    ["new", "selected"], ["pending", "selected"],
  ])("does not mutate a %s account when its %s template is missing, and permits retry", async (account, template) => {
    if (account === "pending") {
      harness.insert("INSERT INTO users (email, status, name) VALUES (?, 'pending', 'Original name')", "member@example.com");
    }
    const before = harness.get("SELECT id, status, name FROM users WHERE email = 'member@example.com'");
    const options = { resendApiKey: "synthetic-invitation-key", templateId: template === "selected" ? "999" : undefined };
    expect(await sendInvitation("member@example.com", options)).toEqual({ error: "Email template not found" });
    expect(harness.get("SELECT id, status, name FROM users WHERE email = 'member@example.com'")).toEqual(before);
    expect(fetch).not.toHaveBeenCalled();

    harness.insert(`INSERT INTO email_templates (id, name, subject, html_body, text_body, is_default)
      VALUES (999, 'Invitation', 'Welcome', '<p>Welcome</p>', 'Welcome', 1)`);
    expect(await sendInvitation("member@example.com", options)).toBeInstanceOf(Response);
    expect(harness.get("SELECT status FROM users WHERE email = 'member@example.com'")).toEqual({ status: "invited" });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it.each(["new", "pending"])("normalizes the invitation address for a %s Google account", async (account) => {
    if (account === "pending") {
      harness.insert("INSERT INTO users (email, status) VALUES (?, 'pending')", "member@example.com");
    }
    // No provider key or template is required when email sending is disabled.
    expect(await sendInvitation("  Member@Example.COM  ")).toMatchObject({
      warning: expect.stringContaining("Email delivery is not configured"),
      inviteLink: "https://meatup.club/accept-invite?email=member%40example.com",
    });
    expect(fetch).not.toHaveBeenCalled();
    expect(harness.all("SELECT email, status FROM users WHERE email != 'admin@example.com'"))
      .toEqual([{ email: "member@example.com", status: "invited" }]);
    expect((await signIn()).headers.get("Location")).toBe("/accept-invite");
    expect(harness.get("SELECT name FROM users WHERE email = 'member@example.com'"))
      .toEqual({ name: "Invited Member" });
  });

  it("preserves a pending member's admin-set name when no invitation name is supplied", async () => {
    harness.insert(`INSERT INTO users (email, status, name, name_set_by_admin)
      VALUES ('member@example.com', 'pending', 'Club Name', 1)`);
    await sendInvitation("member@example.com", { name: "" });
    expect((await signIn()).headers.get("Location")).toBe("/accept-invite");
    expect(harness.get("SELECT name FROM users WHERE email = 'member@example.com'"))
      .toEqual({ name: "Club Name" });
  });

  it("keeps inactive accounts ineligible for manual invitations", async () => {
    harness.insert("INSERT INTO users (email, status) VALUES (?, 'inactive')", "member@example.com");
    expect(await sendInvitation("member@example.com")).toEqual({ error: "User with this email already exists" });
    expect(harness.get("SELECT status FROM users WHERE email = 'member@example.com'"))
      .toEqual({ status: "inactive" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("sends invitation email and links using the normalized address", async () => {
    harness.insert(`INSERT INTO email_templates (name, subject, html_body, text_body, is_default)
      VALUES ('Invitation', 'Welcome', '{{acceptLink}}', '{{acceptLink}}', 1)`);
    expect(await sendInvitation("  Member@Example.COM  ", { resendApiKey: "synthetic-invitation-key" }))
      .toBeInstanceOf(Response);
    const payload = JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]?.body));
    expect(payload.to).toEqual(["member@example.com"]);
    expect(payload.html).toContain("email=member%40example.com");
  });

  async function signIn() {
    return oauthCallback({
      request: new Request("https://meatup.club/auth/google/callback?code=test&state=test-state", {
        headers: { Cookie: await sessionCookie({ oauth_state: "test-state" }) },
      }),
      context: context(),
      params: {},
    } as never);
  }

  async function memberRequest(path: string, init: RequestInit = {}) {
    const member = harness.get<{ id: number }>("SELECT id FROM users WHERE email = ?", "member@example.com")!;
    return new Request(`https://meatup.club${path}`, {
      ...init,
      headers: { Cookie: await sessionCookie({ userId: member.id, email: "member@example.com" }) },
    });
  }

  it("keeps a first-time, uninvited Google user pending and blocks member access", async () => {
    const response = await signIn();
    expect(response.headers.get("Location")).toBe("/pending");
    expect(harness.get("SELECT status FROM users WHERE email = ?", "member@example.com"))
      .toEqual({ status: "pending" });
    await expect(requireActiveUser(await memberRequest("/dashboard"), context()))
      .rejects.toMatchObject({ status: 302, headers: expect.any(Headers) });
    const acceptance = await acceptInvite({
      request: await memberRequest("/accept-invite", { method: "POST" }),
      context: context(), params: {},
    } as never);
    expect(acceptance).toEqual({ error: "Only invited users can accept invitations" });
    expect(harness.get("SELECT status FROM users WHERE email = ?", "member@example.com"))
      .toEqual({ status: "pending" });
  });

  it("returns invited users to invitation acceptance after Google sign-in", async () => {
    harness.insert("INSERT INTO users (email, status) VALUES (?, 'invited')", "member@example.com");
    const response = await signIn();
    expect(response.headers.get("Location")).toBe("/accept-invite");
    expect(harness.get("SELECT status FROM users WHERE email = ?", "member@example.com"))
      .toEqual({ status: "invited" });

    const acceptance = await acceptInvite({
      request: await memberRequest("/accept-invite", { method: "POST" }),
      context: context(), params: {},
    } as never);
    expect(acceptance).toBeInstanceOf(Response);
    expect((acceptance as Response).headers.get("Location")).toBe("/dashboard");
    expect(await requireActiveUser(await memberRequest("/dashboard"), context()))
      .toMatchObject({ status: "active" });
  });

  it("allows an admin to invite an existing pending account without creating a duplicate", async () => {
    const memberId = harness.insert("INSERT INTO users (email, status) VALUES (?, 'pending')", "member@example.com");
    const adminId = harness.insert("INSERT INTO users (email, status, is_admin) VALUES (?, 'active', 1)", "admin@example.com");
    const response = await manageMember({
      request: new Request("https://meatup.club/dashboard/admin/members", {
        method: "POST",
        headers: { Cookie: await sessionCookie({ userId: adminId, email: "admin@example.com" }) },
        body: new URLSearchParams({ _action: "invite", email: "member@example.com", name: "Invited Member" }),
      }),
      context: context(), params: {},
    } as never);
    expect(response).toMatchObject({ warning: expect.any(String) });
    expect(harness.get("SELECT id, status FROM users WHERE email = ?", "member@example.com"))
      .toEqual({ id: memberId, status: "invited" });
    expect((await signIn()).headers.get("Location")).toBe("/accept-invite");
  });

  it("syncs unchanged names, preserves admin edits, and resumes sync after clearing", async () => {
    const memberId = harness.insert("INSERT INTO users (email, name) VALUES ('member@example.com', 'Original')");
    const adminId = harness.insert("INSERT INTO users (email, is_admin) VALUES ('admin@example.com', 1)");
    const cookie = await sessionCookie({ userId: adminId, email: "admin@example.com" });
    async function editAndSignIn(name: string, phone: string) {
      const result = await manageMember({
        request: new Request("https://meatup.club/dashboard/admin/members", {
          method: "POST",
          headers: { Cookie: cookie },
          body: new URLSearchParams({ _action: "update", user_id: String(memberId), name, phone_number: phone }),
        }),
        context: context(), params: {},
      } as never);
      expect(result).toBeInstanceOf(Response);
      expect((await signIn()).headers.get("Location")).toBe("/dashboard");
      return harness.get("SELECT name FROM users WHERE id = ?", memberId);
    }

    expect(await editAndSignIn("Original", "555-123-4567")).toEqual({ name: "Member" });
    expect(await editAndSignIn("Club Name", "555-123-4567")).toEqual({ name: "Club Name" });
    expect(await editAndSignIn("Club Name", "")).toEqual({ name: "Club Name" });
    expect(await editAndSignIn("  ", "")).toEqual({ name: "Member" });
  });

  it("preserves active membership on subsequent Google sign-ins", async () => {
    harness.insert("INSERT INTO users (email, status) VALUES (?, 'active')", "member@example.com");
    expect((await signIn()).headers.get("Location")).toBe("/dashboard");
    expect(harness.get("SELECT name FROM users WHERE email = 'member@example.com'"))
      .toEqual({ name: "Member" });
    expect(await requireActiveUser(await memberRequest("/dashboard"), context()))
      .toMatchObject({ status: "active" });
  });
});
