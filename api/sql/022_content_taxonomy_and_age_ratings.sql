UPDATE content SET rating = 'P12' WHERE rating = 'P13';
ALTER TABLE content ALTER COLUMN rating SET DEFAULT 'P12';
