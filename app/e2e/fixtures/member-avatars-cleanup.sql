DELETE FROM users WHERE email IN (
  'slow-one@example.test', 'slow-two@example.test', 'slow-3@example.test',
  'slow-4@example.test', 'slow-5@example.test', 'slow-6@example.test',
  'slow-7@example.test', 'slow-8@example.test', 'slow-9@example.test'
);
UPDATE users SET picture = NULL WHERE email = 'playwright@localhost';
