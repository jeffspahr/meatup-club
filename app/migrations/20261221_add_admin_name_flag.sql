-- Existing names have no recorded source. Keep Google sync until an admin edits the name.
ALTER TABLE users ADD COLUMN name_set_by_admin INTEGER NOT NULL DEFAULT 0 CHECK (name_set_by_admin IN (0, 1));
