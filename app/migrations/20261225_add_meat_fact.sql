ALTER TABLE users ADD COLUMN meat_fact TEXT;

-- Give the current roster a rotating set of steakhouse one-liners.
-- New members start with an empty field and cleared facts stay cleared.
WITH roster AS (
  SELECT id, (ROW_NUMBER() OVER (ORDER BY id) - 1) % 12 AS slot
  FROM users WHERE status = 'active'
)
UPDATE users
SET meat_fact = CASE roster.slot
  WHEN 0 THEN 'The steaks are high, but the reservation is confirmed.'
  WHEN 1 THEN 'A good steak pun is a rare medium well done.'
  WHEN 2 THEN 'Brisket takes its time. The burnt ends disappear in seconds.'
  WHEN 3 THEN 'The first rule of steak night is to order fries for the table.'
  WHEN 4 THEN 'Every ribeye has a silver lining. Around here, we call it marbling.'
  WHEN 5 THEN 'A porterhouse is two steaks in a trench coat.'
  WHEN 6 THEN 'The best seat in the house is next to the short ribs.'
  WHEN 7 THEN 'The steak needs to rest. The dinner rolls are on their own.'
  WHEN 8 THEN 'A steak knife is a perfectly good excuse to dress up.'
  WHEN 9 THEN 'Leftover steak is just a breakfast sandwich waiting to happen.'
  WHEN 10 THEN 'The only beef at this table comes with a side of potatoes.'
  ELSE 'A mixed grill is what happens when everyone gets a vote.'
END
FROM roster WHERE users.id = roster.id;
