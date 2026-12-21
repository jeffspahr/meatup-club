UPDATE users
SET picture = 'https://avatars.example.test/slow.png'
WHERE email = 'playwright@localhost';

INSERT INTO users (email, name, status, picture) VALUES
  ('slow-one@example.test', 'Slow One', 'active', 'https://avatars.example.test/slow.png'),
  ('slow-two@example.test', 'Slow Two', 'active', 'https://avatars.example.test/slow.png'),
  ('slow-3@example.test', 'Slow Member 3', 'active', 'https://avatars.example.test/slow.png'),
  ('slow-4@example.test', 'Slow Member 4', 'active', 'https://avatars.example.test/slow.png'),
  ('slow-5@example.test', 'Slow Member 5', 'active', 'https://avatars.example.test/slow.png'),
  ('slow-6@example.test', 'Slow Member 6', 'active', 'https://avatars.example.test/slow.png'),
  ('slow-7@example.test', 'Slow Member 7', 'active', 'https://avatars.example.test/slow.png'),
  ('slow-8@example.test', 'Slow Member 8', 'active', 'https://avatars.example.test/slow.png'),
  ('slow-9@example.test', 'Slow Member 9', 'active', 'https://avatars.example.test/slow.png');
