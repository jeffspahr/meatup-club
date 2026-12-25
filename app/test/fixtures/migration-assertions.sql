CREATE TABLE migration_verification (
  passed INTEGER NOT NULL CHECK (passed = 1)
);

INSERT INTO migration_verification (passed)
SELECT CASE WHEN COUNT(*) = 1 THEN 1 ELSE 0 END
FROM pragma_table_info('users')
WHERE name = 'meat_fact' AND type = 'TEXT' AND "notnull" = 0;

INSERT INTO migration_verification (passed)
SELECT CASE WHEN COUNT(*) = 2 THEN 1 ELSE 0 END FROM users
WHERE (id = 1 AND length(trim(meat_fact)) > 0) OR (id = 2 AND meat_fact IS NULL);

INSERT INTO migration_verification (passed)
SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM pragma_foreign_key_check) THEN 1 ELSE 0 END;

INSERT INTO migration_verification (passed)
SELECT CASE WHEN created_by = 1 THEN 1 ELSE 0 END
FROM events
WHERE id = 1;

INSERT INTO migration_verification (passed)
SELECT CASE WHEN COUNT(*) = 1 THEN 1 ELSE 0 END
FROM pragma_index_list('restaurant_votes')
WHERE origin = 'u' AND "unique" = 1;

INSERT INTO migration_verification (passed)
SELECT CASE WHEN COUNT(*) = 1 THEN 1 ELSE 0 END
FROM pragma_index_list('users')
WHERE name = 'idx_users_phone_number' AND "unique" = 1;

INSERT INTO migration_verification (passed)
SELECT CASE WHEN COUNT(*) = 6 THEN 1 ELSE 0 END
FROM sqlite_schema
WHERE type = 'table'
  AND name IN (
    'event_email_deliveries',
    'poll_sms_deliveries',
    'provider_webhooks',
    'sms_consent_events',
    'sms_deliveries',
    'sms_provider_health'
  );

INSERT INTO migration_verification (passed)
SELECT CASE WHEN COUNT(*) = 1 THEN 1 ELSE 0 END
FROM pragma_table_info('users')
WHERE name = 'sms_opt_out_source';

INSERT INTO migration_verification (passed)
SELECT CASE WHEN COUNT(*) = 1 THEN 1 ELSE 0 END
FROM pragma_table_info('sms_consent_events')
WHERE name = 'provider_message_sid';

INSERT INTO migration_verification (passed)
SELECT CASE WHEN COUNT(*) = 1 THEN 1 ELSE 0 END
FROM pragma_index_list('sms_consent_events')
WHERE name = 'idx_sms_consent_events_provider_message_sid' AND "unique" = 1;

INSERT INTO migration_verification (passed)
SELECT CASE WHEN COUNT(*) = 1 THEN 1 ELSE 0 END
FROM pragma_index_list('poll_sms_deliveries')
WHERE name = 'idx_poll_sms_deliveries_provider_sid' AND "unique" = 1;

INSERT INTO migration_verification (passed)
SELECT CASE WHEN COUNT(*) = __MIGRATION_COUNT__ THEN 1 ELSE 0 END
FROM d1_migrations;

INSERT INTO migration_verification (passed)
SELECT CASE WHEN COUNT(*) = 1 THEN 1 ELSE 0 END
FROM pragma_table_info('users')
WHERE name = 'session_version' AND "notnull" = 1 AND dflt_value = '0';

INSERT INTO migration_verification (passed)
SELECT CASE WHEN COUNT(*) = 0 THEN 1 ELSE 0 END
FROM users WHERE session_version != 0 OR session_version IS NULL;

INSERT INTO migration_verification (passed)
SELECT CASE WHEN COUNT(*) = 1 THEN 1 ELSE 0 END
FROM pragma_table_info('users')
WHERE name = 'name_set_by_admin' AND "notnull" = 1 AND dflt_value = '0';

INSERT INTO migration_verification (passed)
SELECT CASE WHEN COUNT(*) = 1 THEN 1 ELSE 0 END
FROM pragma_table_info('restaurants')
WHERE name = 'menu_highlights' AND type = 'TEXT' AND "notnull" = 0;

DROP TABLE migration_verification;
