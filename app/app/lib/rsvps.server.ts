export interface UpsertRsvpParams {
  db: any;
  eventId: number;
  userId: number;
  status: string;
  comments?: string | null;
  updatedViaCalendar?: boolean;
}

/**
 * Insert or update an RSVP for a user/event pair.
 * Returns `'created'` or `'updated'` so callers can log the right activity type.
 */
export async function upsertRsvp({
  db,
  eventId,
  userId,
  status,
  comments,
  updatedViaCalendar = false,
}: UpsertRsvpParams): Promise<"created" | "updated"> {
  // D1 runs the batch in one transaction. changes() reads the preceding
  // UPDATE, so the insert and activity label agree even for racing first RSVPs.
  const [update] = await db.batch([
    db.prepare(`
      UPDATE rsvps SET
        status = ?, admin_override = 0, admin_override_by = NULL, admin_override_at = NULL,
        updated_via_calendar = CASE WHEN ? THEN 1 ELSE updated_via_calendar END,
        comments = CASE WHEN ? THEN ? ELSE comments END
      WHERE event_id = ? AND user_id = ?
    `).bind(status, Number(updatedViaCalendar), Number(comments !== undefined), comments ?? null, eventId, userId),
    db.prepare(`
      INSERT INTO rsvps (event_id, user_id, status, comments, admin_override, updated_via_calendar)
      SELECT ?, ?, ?, ?, 0, ? WHERE changes() = 0
    `).bind(eventId, userId, status, comments ?? null, Number(updatedViaCalendar)),
  ]);

  return update.meta.changes ? "updated" : "created";
}
