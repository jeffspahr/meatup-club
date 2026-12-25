// D1 Database helpers for Cloudflare
// In React Router/Remix on Cloudflare, the DB binding comes from context

export type D1Database = any; // Cloudflare D1 type

// Helper function to ensure user exists in database
export async function ensureUser(
  db: D1Database,
  email: string,
  name?: string,
  picture?: string
) {
  // Check if user exists
  const existing = await db
    .prepare("SELECT id FROM users WHERE email = ?")
    .bind(email)
    .first();

  if (existing) {
    // Keep Google profile sync unless an admin has supplied a club name.
    await db
      .prepare(`
        UPDATE users
        SET name = CASE WHEN name_set_by_admin = 1 THEN name ELSE ? END,
            picture = ?, requires_reauth = 0 WHERE id = ?
      `)
      .bind(name || null, picture || null, existing.id)
      .run();

    return existing.id;
  }

  // OAuth proves identity, not membership. Never inherit the schema's active default.
  const result = await db
    .prepare("INSERT INTO users (email, name, picture, status) VALUES (?, ?, ?, 'pending')")
    .bind(email, name || null, picture || null)
    .run();

  return result.meta.last_row_id;
}

// Helper function to get user by email
export async function getUserByEmail(db: D1Database, email: string) {
  return await db
    .prepare("SELECT * FROM users WHERE email = ?")
    .bind(email)
    .first();
}

// Helper function to check if user is active
export async function isUserActive(
  db: D1Database,
  email: string
): Promise<boolean> {
  const user = await getUserByEmail(db, email);
  return user?.status === "active";
}

// Helper function to force user re-authentication
export async function forceUserReauth(
  db: D1Database,
  userId: number
): Promise<boolean> {
  const result = await db
    .prepare("UPDATE users SET requires_reauth = 1, session_version = session_version + 1 WHERE id = ?")
    .bind(userId)
    .run();
  return result.meta.changes === 1;
}
