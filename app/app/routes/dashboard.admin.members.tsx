import { Form, Link, redirect, useNavigation, useSubmit } from "react-router";
import { formatDateForDisplay } from "../lib/dateUtils";
import { useEffect, useRef, useState } from "react";
import type { Route } from "./+types/dashboard.admin.members";
import { requireAdmin } from "../lib/auth.server";
import { sendInviteEmail } from "../lib/email.server";
import { forceUserReauth } from "../lib/db.server";
import { Alert, Badge, Button, Card, PageHeader, UserAvatar } from "../components/ui";
import type { Member } from "../lib/types";
import { AdminLayout } from "../components/AdminLayout";
import { confirmAction } from "../lib/confirm.client";
import { logErrorEvent } from "../lib/observability.server";
import { normalizePhoneNumber } from "../lib/sms.server";
import { MeatFactField } from "~/components/MeatFactField";
import { parseMeatFact } from "~/lib/meat-fact";
import { getCloudflareContext } from "~/lib/router-context";

type MemberSmsStatus = {
  label: string;
  detail: string;
  variant: "success" | "warning" | "muted";
  title: string;
};

function getMemberSmsStatus(member: Member): MemberSmsStatus {
  if (member.status === 'inactive') {
    return { label: 'Inactive', detail: 'Not eligible', variant: 'muted', title: 'Inactive members do not receive SMS reminders.' };
  }

  if (!member.phone_number) {
    return {
      label: "No number",
      detail: "Not eligible",
      variant: "muted",
      title: "This member has not added a mobile number.",
    };
  }

  if (member.sms_opt_out_at) {
    const detail = member.sms_opt_out_source === "sms"
      ? "By text"
      : member.sms_opt_out_source === "profile"
        ? "In profile"
        : "Source unknown";
    const title = member.sms_opt_out_source === "sms"
      ? "This member opted out by text and must reply START to re-enable SMS."
      : member.sms_opt_out_source === "profile"
        ? "This member disabled SMS reminders in their profile."
        : "This member is opted out, but the original opt-out source was not recorded.";
    return {
      label: "Opted out",
      detail,
      variant: "warning",
      title,
    };
  }

  if (member.sms_opt_in === 1) {
    return {
      label: "Enabled",
      detail: "Eligible",
      variant: "success",
      title: "This member is eligible to receive SMS reminders.",
    };
  }

  return {
    label: "Not enabled",
    detail: "No consent",
    variant: "muted",
    title: "This member has a mobile number but has not enabled SMS reminders.",
  };
}

function MemberSmsStatusCell({ member }: { member: Member }) {
  const smsStatus = getMemberSmsStatus(member);

  return (
    <div role="cell" data-label="SMS" className="px-6 py-4 whitespace-nowrap">
      <div
        className="flex flex-col items-start gap-1"
        title={smsStatus.title}
        aria-label={`SMS: ${smsStatus.label}. ${smsStatus.detail}.`}
      >
        <Badge variant={smsStatus.variant}>{smsStatus.label}</Badge>
        <span className="text-xs text-muted-foreground">{smsStatus.detail}</span>
      </div>
    </div>
  );
}

export async function loader({ request, context }: Route.LoaderArgs) {
  await requireAdmin(request, context);
  const db = getCloudflareContext(context).env.DB;

  // Fetch all members
  const membersResult = await db
    .prepare('SELECT * FROM users ORDER BY created_at DESC')
    .all<Member>();

  // Fetch email templates for invite form
  const templatesResult = await db
    .prepare('SELECT id, name, is_default FROM email_templates ORDER BY is_default DESC, name ASC')
    .all();

  return {
    members: membersResult.results || [],
    templates: templatesResult.results || []
  };
}

// Check inside the write so concurrent requests cannot remove the last active admin.
const canRemoveAdmin = `AND (
  is_admin IS NOT 1 OR status IS NOT 'active' OR EXISTS (
    SELECT 1 FROM users AS other
    WHERE other.id != users.id AND other.is_admin = 1 AND other.status = 'active'
  )
)`;

function isValidMemberId(value: FormDataEntryValue | null): value is string {
  return typeof value === 'string' && /^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value));
}

export async function action({ request, context }: Route.ActionArgs) {
  const admin = await requireAdmin(request, context);
  const db = getCloudflareContext(context).env.DB;
  const formData = await request.formData();
  const actionType = formData.get('_action');

  if (actionType === 'invite') {
    const rawEmail = formData.get('email');
    const email = typeof rawEmail === 'string' ? rawEmail.trim().toLowerCase() : '';
    const rawName = formData.get('name');
    const name = typeof rawName === 'string' ? rawName.trim() || null : null;
    const templateId = formData.get('template_id');
    const rawPhone = String(formData.get('phone_number') || '').trim();
    const normalizedPhone = rawPhone ? normalizePhoneNumber(rawPhone) : null;

    if (!email) {
      return { error: 'Email is required' };
    }

    if (rawPhone && !normalizedPhone) {
      return { error: 'Please enter a valid US phone number (e.g. 555-123-4567).' };
    }

    try {
      // Check if user already exists
      const existingUser = await db
        .prepare('SELECT id, status FROM users WHERE email = ?')
        .bind(email)
        .first<{ id: number; status: string }>();

      if (existingUser && existingUser.status !== 'pending') {
        return { error: 'User with this email already exists' };
      }

      if (normalizedPhone) {
        const existingPhoneUser = await db
            .prepare('SELECT id FROM users WHERE phone_number = ? AND id != ?')
            .bind(normalizedPhone, existingUser?.id ?? 0)
          .first();
        if (existingPhoneUser) {
          return { error: 'That phone number is already linked to another account.' };
        }
      }

      // Validate email configuration before creating or promoting the member.
      const resendApiKey = getCloudflareContext(context).env.RESEND_API_KEY?.trim();

      let template;
      if (resendApiKey) {
        // Fetch the selected template (or default if none selected)
        if (templateId) {
          template = await db
            .prepare('SELECT * FROM email_templates WHERE id = ?')
            .bind(templateId)
            .first();
        } else {
          template = await db
            .prepare('SELECT * FROM email_templates WHERE is_default = 1 LIMIT 1')
            .first();
        }

        if (!template) {
          return { error: 'Email template not found' };
        }
      }

      // A person may have signed in before their invitation was issued.
      if (existingUser) {
        const result = await db
          .prepare(`
            UPDATE users
            SET status = 'invited', name = COALESCE(?1, name),
                name_set_by_admin = CASE WHEN ?1 IS NULL THEN name_set_by_admin ELSE 1 END,
                phone_number = COALESCE(?2, phone_number)
            WHERE id = ?3 AND status = 'pending'
          `)
          .bind(name, normalizedPhone, existingUser.id)
          .run();
        if (result.meta.changes === 0) {
          return { error: 'Member status changed. Please refresh and try again.' };
        }
      } else {
        await db
          .prepare('INSERT INTO users (email, name, name_set_by_admin, status, phone_number, sms_opt_in) VALUES (?, ?, ?, ?, ?, 0)')
          .bind(email, name, name ? 1 : 0, 'invited', normalizedPhone)
          .run();
      }

      const acceptLink = `${new URL(request.url).origin}/accept-invite?email=${encodeURIComponent(email)}`;
      if (!resendApiKey) {
        return {
          warning: 'Invitation saved. Email delivery is not configured. Share the invite link manually.',
          inviteLink: acceptLink,
        };
      }

      if (template) {
        const emailResult = await sendInviteEmail({
          to: email,
          inviteeName: name,
          inviterName: admin.name || admin.email,
          acceptLink,
          resendApiKey,
          template: {
            subject: template.subject as string,
            html: template.html_body as string,
            text: template.text_body as string,
          },
        });

        if (!emailResult.success) {
          logErrorEvent("member_invitation_email_failed");
          // Still continue - user was created, just email failed
          return {
            success: true,
            warning: 'User invited but email failed to send. Share the invite link manually.',
            inviteLink: acceptLink
          };
        }
      }

      return redirect('/dashboard/admin/members');
    } catch (err) {
      logErrorEvent("member_invitation_failed", err);
      return { error: 'Failed to invite member' };
    }
  }

  if (actionType === 'update') {
    const user_id = formData.get('user_id');
    const rawName = formData.get('name');
    const name = typeof rawName === 'string' ? rawName.trim() || null : null;
    const is_admin = formData.get('is_admin') === 'true';
    const rawFact = formData.get('meat_fact');
    const factChanged = rawFact !== null && rawFact !== formData.get('original_meat_fact');
    const parsed = parseMeatFact(rawFact ?? '');
    if ('error' in parsed) return { error: parsed.error };
    const phoneFieldPresent = formData.has('phone_number');
    const rawPhone = String(formData.get('phone_number') || '').trim();
    const normalizedPhone = rawPhone ? normalizePhoneNumber(rawPhone) : null;

    if (!user_id) {
      return { error: 'User ID is required' };
    }

    if (rawPhone && !normalizedPhone) {
      return { error: 'Please enter a valid US phone number (e.g. 555-123-4567).' };
    }

    try {
      const currentMember = await db
        .prepare('SELECT phone_number FROM users WHERE id = ?')
        .bind(user_id)
        .first<{ phone_number: string | null }>();

      if (!currentMember) {
        return { error: 'Member not found' };
      }

      const desiredPhone = phoneFieldPresent ? normalizedPhone : currentMember.phone_number;

      if (desiredPhone) {
        const existingPhoneUser = await db
          .prepare('SELECT id FROM users WHERE phone_number = ? AND id != ?')
          .bind(desiredPhone, user_id)
          .first();
        if (existingPhoneUser) {
          return { error: 'That phone number is already linked to another account.' };
        }
      }

      const phoneChanged = desiredPhone !== currentMember.phone_number;
      const guard = is_admin ? '' : canRemoveAdmin;
      // Saving unrelated fields must not turn a Google-synced name into an override.
      const profileFields = `
        name = ?1,
        name_set_by_admin = CASE
          WHEN ?1 IS NULL THEN 0
          WHEN name IS ?1 THEN name_set_by_admin
          ELSE 1
        END,
        is_admin = ?2,
        meat_fact = CASE WHEN ?3 THEN ?4 ELSE meat_fact END`;
      const profileArgs = [name, is_admin ? 1 : 0, factChanged ? 1 : 0, parsed.fact];
      const update = phoneChanged
        ? db.prepare(`
            UPDATE users
            SET ${profileFields}, phone_number = ?5, sms_opt_in = 0,
                sms_opt_out_at = NULL, sms_opt_out_source = NULL
            WHERE id = ?6 ${guard}
          `).bind(...profileArgs, desiredPhone, user_id)
        : db.prepare(`UPDATE users SET ${profileFields} WHERE id = ?5 ${guard}`)
            .bind(...profileArgs, user_id);

      const result = await update.run();
      if (result.meta.changes === 0) {
        return { error: 'Member could not be updated. At least one active admin must remain.' };
      }

      return redirect('/dashboard/admin/members');
    } catch (err) {
      return { error: 'Failed to update member' };
    }
  }

  if (actionType === 'delete') {
    const userId = formData.get('user_id');

    if (!isValidMemberId(userId)) {
      return { error: 'A valid user ID is required' };
    }
    if (Number(userId) === admin.id) {
      return { error: 'You cannot deactivate your own account' };
    }

    try {
      // Preserve participation and authorship while revoking access and cookies.
      const result = await db.prepare(`
        UPDATE users SET status = 'inactive', is_admin = 0,
          session_version = session_version + 1
        WHERE id = ? AND status != 'inactive' ${canRemoveAdmin}
      `).bind(userId).run();
      if (result.meta.changes === 0) {
        return { error: 'Member not found, already inactive, or the last active admin' };
      }
      return redirect('/dashboard/admin/members');
    } catch (err) {
      logErrorEvent('member_deactivation_failed', err);
      return { error: 'Failed to deactivate member. No changes were saved.' };
    }
  }

  if (actionType === 'force_reauth') {
    const userId = formData.get('user_id');
    if (!isValidMemberId(userId)) {
      return { error: 'A valid user ID is required' };
    }

    try {
      const updated = await forceUserReauth(db, Number(userId));
      if (!updated) {
        return { error: 'Member not found' };
      }
      return { success: 'User will be forced to re-login on their next page load' };
    } catch (err) {
      return { error: 'Failed to force re-authentication' };
    }
  }

  return { error: 'Invalid action' };
}

export default function AdminMembersPage({ loaderData, actionData }: Route.ComponentProps) {
  const { members, templates } = loaderData;
  const [showAddForm, setShowAddForm] = useState(false);
  const [showInactive, setShowInactive] = useState(false);
  const visibleMembers = members.filter(member => showInactive || member.status !== 'inactive');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editData, setEditData] = useState({
    user_id: 0,
    originalFact: '',
    name: '',
    is_admin: false,
    phone_number: '',
  });
  const submit = useSubmit();
  const navigation = useNavigation();
  const submittedActionRef = useRef<string | null>(null);

  function startEditing(member: Member) {
    setEditingId(member.id);
    setEditData({
      user_id: member.id,
      originalFact: member.meat_fact ?? '',
      name: member.name || '',
      is_admin: member.is_admin === 1,
      phone_number: member.phone_number || '',
    });
  }

  function cancelEditing() {
    setEditingId(null);
    setEditData({
      user_id: 0,
      originalFact: '',
      name: '',
      is_admin: false,
      phone_number: '',
    });
  }

  useEffect(() => {
    if (navigation.state === 'submitting' && navigation.formData) {
      const action = navigation.formData.get('_action');
      if (action === 'update') {
        submittedActionRef.current = 'update';
      }
    }
  }, [navigation.state, navigation.formData]);

  useEffect(() => {
    if (navigation.state === 'idle' && submittedActionRef.current === 'update') {
      submittedActionRef.current = null;
      if (!actionData?.error) {
        cancelEditing();
      }
    }
  }, [actionData, navigation.state]);

  function handleDelete(memberId: number) {
    if (!confirmAction('Deactivate this member? They will lose access to the club. Their history, votes, and RSVPs will be preserved.')) {
      return;
    }

    const formData = new FormData();
    formData.append('_action', 'delete');
    formData.append('user_id', memberId.toString());
    submit(formData, { method: 'post' });
  }

  function handleForceReauth(memberId: number, memberName: string) {
    if (!confirmAction(`Force ${memberName} to re-login? Their session will be invalidated and they'll need to sign in again with Google OAuth.`)) {
      return;
    }

    const formData = new FormData();
    formData.append('_action', 'force_reauth');
    formData.append('user_id', memberId.toString());
    submit(formData, { method: 'post' });
  }

  return (
    <AdminLayout>
    <main className="page-main page-main-wide">
      <PageHeader
        title="Member Management"
        description={`${visibleMembers.length} ${visibleMembers.length === 1 ? 'member' : 'members'}`}
        actions={
          <Button
            onClick={() => setShowAddForm(!showAddForm)}
          >
            {showAddForm ? 'Cancel' : '+ Invite User'}
          </Button>
        }
      />

      {actionData?.error && (
        <Alert variant="error" className="mb-6">
          {actionData.error}
        </Alert>
      )}

      {actionData?.success && (
        <Alert variant="success" className="mb-6">
          {actionData.success}
        </Alert>
      )}

      {actionData?.warning && (
        <Alert variant="warning" className="mb-6">
          <p className="font-semibold mb-2">{actionData.warning}</p>
          {actionData.inviteLink && (
            <div className="mt-2">
              <p className="text-sm mb-1">Share this link with the invitee:</p>
              <code className="bg-amber-500/10 px-2 py-1 rounded-sm text-xs break-all">
                {actionData.inviteLink}
              </code>
            </div>
          )}
        </Alert>
      )}

      {/* Invite User Form */}
      {showAddForm && (
        <Card className="mb-8">
          <h2 className="text-xl font-semibold mb-4">Invite New User</h2>
          <Form method="post" className="space-y-4">
            <input type="hidden" name="_action" value="invite" />

            <div>
              <label
                htmlFor="email"
                className="block text-sm font-medium text-foreground mb-1"
              >
                Email *
              </label>
              <input
                id="email"
                name="email"
                type="email"
                required
                placeholder="member@example.com"
                className="w-full px-3 py-2 border border-border rounded-md focus:outline-hidden focus:ring-2 focus:ring-accent"
              />
            </div>

            <div>
              <label
                htmlFor="name"
                className="block text-sm font-medium text-foreground mb-1"
              >
                Name (Optional)
              </label>
              <input
                id="name"
                name="name"
                type="text"
                placeholder="John Doe"
                className="w-full px-3 py-2 border border-border rounded-md focus:outline-hidden focus:ring-2 focus:ring-accent"
              />
            </div>

            <div>
              <label
                htmlFor="invite_phone_number"
                className="block text-sm font-medium text-foreground mb-1"
              >
                Mobile Number (Optional)
              </label>
              <input
                id="invite_phone_number"
                name="phone_number"
                type="tel"
                inputMode="tel"
                placeholder="555-123-4567"
                className="w-full px-3 py-2 border border-border rounded-md focus:outline-hidden focus:ring-2 focus:ring-accent"
              />
              <p className="text-xs text-muted-foreground mt-1">
                This only links the number. The member must opt in from their profile or text START
                to 888-857-MEAT.
              </p>
            </div>

            <div>
              <label
                htmlFor="template_id"
                className="block text-sm font-medium text-foreground mb-1"
              >
                Email Template
              </label>
              <select
                id="template_id"
                name="template_id"
                className="w-full px-3 py-2 border border-border rounded-md focus:outline-hidden focus:ring-2 focus:ring-accent"
              >
                {templates.map((template: any) => (
                  <option
                    key={template.id}
                    value={template.id}
                    selected={template.is_default === 1}
                  >
                    {template.name}{template.is_default === 1 ? ' (Default)' : ''}
                  </option>
                ))}
              </select>
              <p className="text-xs text-muted-foreground mt-1">
                Choose which email template to send. <Link to="/dashboard/admin/email-templates" className="text-accent hover:underline">Manage templates</Link>
              </p>
            </div>

            <Button type="submit">
              Send Invite
            </Button>
          </Form>
        </Card>
      )}

      <label className="mb-4 flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={showInactive}
          onChange={event => setShowInactive(event.target.checked)}
          className="h-4 w-4 accent-accent"
        />
        Show inactive members
      </label>

      {/* Members List */}
      <Card className="sm:overflow-x-auto p-0">
        <div role="table" aria-label="Members" aria-describedby="member-table-description" className="admin-members-table w-full divide-y divide-border">
          <div id="member-table-description" className="sr-only">
            Member roles, account status, SMS reminder eligibility, join date, and actions
          </div>
          <div role="rowgroup" className="member-column-headers bg-muted">
            <div role="row">
              <div role="columnheader" className="px-6 py-3 text-left text-xs font-medium text-muted-foreground uppercase tracking-wider">
                Member
              </div>
              <div role="columnheader" className="px-6 py-3 text-left text-xs font-medium text-muted-foreground uppercase tracking-wider">
                Email
              </div>
              <div role="columnheader" className="px-6 py-3 text-left text-xs font-medium text-muted-foreground uppercase tracking-wider">
                Role
              </div>
              <div role="columnheader" className="px-6 py-3 text-left text-xs font-medium text-muted-foreground uppercase tracking-wider">
                Status
              </div>
              <div role="columnheader" className="px-6 py-3 text-left text-xs font-medium text-muted-foreground uppercase tracking-wider">
                SMS
              </div>
              <div role="columnheader" className="px-6 py-3 text-left text-xs font-medium text-muted-foreground uppercase tracking-wider">
                Joined
              </div>
              <div role="columnheader" className="px-6 py-3 text-right text-xs font-medium text-muted-foreground uppercase tracking-wider">
                Actions
              </div>
            </div>
          </div>
          <div role="rowgroup" className="bg-card divide-y divide-border">
            {visibleMembers.map((member: Member) => (
              <div role="row" key={member.id}>
                {editingId === member.id ? (
                  <div role="cell" aria-colspan={7} className="member-edit-cell px-6 py-4">
                    <Form method="post" className="space-y-4">
                      <input type="hidden" name="_action" value="update" />
                      <input type="hidden" name="user_id" value={editData.user_id} />

                      <div className="grid gap-4 md:grid-cols-3">
                        <div>
                          <label
                            htmlFor={`edit_name_${member.id}`}
                            className="block text-sm font-medium text-foreground mb-1"
                          >
                            Name
                          </label>
                          <input
                            id={`edit_name_${member.id}`}
                            name="name"
                            type="text"
                            value={editData.name}
                            onChange={(e) =>
                              setEditData({ ...editData, name: e.target.value })
                            }
                            className="w-full px-3 py-2 border border-border rounded-md focus:outline-hidden focus:ring-2 focus:ring-accent"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor={`edit_phone_number_${member.id}`}
                            className="block text-sm font-medium text-foreground mb-1"
                          >
                            Mobile Number
                          </label>
                          <input
                            id={`edit_phone_number_${member.id}`}
                            name="phone_number"
                            type="tel"
                            inputMode="tel"
                            placeholder="555-123-4567"
                            value={editData.phone_number}
                            onChange={(e) =>
                              setEditData({ ...editData, phone_number: e.target.value })
                            }
                            className="w-full px-3 py-2 border border-border rounded-md focus:outline-hidden focus:ring-2 focus:ring-accent"
                          />
                          <p className="text-xs text-muted-foreground mt-1">
                            Changing this disables SMS until the member explicitly opts in again.
                          </p>
                        </div>

                        <div>
                          <label
                            htmlFor={`edit_role_${member.id}`}
                            className="block text-sm font-medium text-foreground mb-1"
                          >
                            Role
                          </label>
                          <select
                            id={`edit_role_${member.id}`}
                            name="is_admin"
                            value={editData.is_admin ? 'true' : 'false'}
                            onChange={(e) =>
                              setEditData({ ...editData, is_admin: e.target.value === 'true' })
                            }
                            className="w-full px-3 py-2 border border-border rounded-md focus:outline-hidden focus:ring-2 focus:ring-accent"
                          >
                            <option value="false">Member</option>
                            <option value="true">Admin</option>
                          </select>
                        </div>
                      </div>

                      <input type="hidden" name="original_meat_fact" value={editData.originalFact} />
                      <MeatFactField fact={editData.originalFact} />

                      <div className="flex flex-wrap gap-3">
                        <Button type="submit">
                          Save Changes
                        </Button>
                        <Button
                          type="button"
                          variant="secondary"
                          onClick={cancelEditing}
                        >
                          Cancel
                        </Button>
                      </div>
                    </Form>
                  </div>
                ) : (
                  <>
                    <div role="cell" className="px-6 py-4 whitespace-nowrap">
                      <div className="flex items-center">
                        <UserAvatar
                          src={member.picture}
                          name={member.name}
                          email={member.email}
                          className="mr-3"
                        />
                        <div className="font-medium text-foreground">
                          {member.name || 'No name'}
                        </div>
                      </div>
                    </div>
                    <div role="cell" data-label="Email" className="px-6 py-4 whitespace-nowrap text-sm text-muted-foreground">
                      {member.email}
                    </div>
                    <div role="cell" data-label="Role" className="px-6 py-4 whitespace-nowrap">
                      {member.is_admin ? (
                        <Badge variant="accent">Admin</Badge>
                      ) : (
                        <Badge variant="muted">Member</Badge>
                      )}
                    </div>
                    <div role="cell" data-label="Status" className="px-6 py-4 whitespace-nowrap">
                      {member.status === 'active' ? (
                        <Badge variant="success">Active</Badge>
                      ) : member.status === 'inactive' ? (
                        <Badge variant="muted">Inactive</Badge>
                      ) : (
                        <Badge variant="warning">{member.status === 'invited' ? 'Invited' : 'Pending'}</Badge>
                      )}
                    </div>
                    <MemberSmsStatusCell member={member} />
                    <div role="cell" data-label="Joined" className="px-6 py-4 whitespace-nowrap text-sm text-muted-foreground">
                      {formatDateForDisplay(member.created_at)}
                    </div>
                    <div role="cell" className="member-actions px-6 py-4 whitespace-nowrap text-right text-sm">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => startEditing(member)}
                        className="mr-2"
                      >
                        Edit
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleForceReauth(member.id, member.name || member.email)}
                        title="Force user to re-login with OAuth"
                        className="mr-2"
                      >
                        Re-login
                      </Button>
                      <Button
                        variant="danger"
                        size="sm"
                        onClick={() => handleDelete(member.id)}
                        disabled={member.status === 'inactive'}
                      >
                        Deactivate
                      </Button>
                    </div>
                  </>
                )}
              </div>
            ))}
          </div>
        </div>
      </Card>
    </main>
    </AdminLayout>
  );
}
