CREATE TABLE IF NOT EXISTS rodas (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  host TEXT NOT NULL,
  expires INTEGER NOT NULL,
  welcomed INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS rodas_expiration ON rodas(expires);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS room_reports (
  room TEXT NOT NULL,
  name TEXT NOT NULL,
  guest TEXT NOT NULL,
  reported INTEGER NOT NULL,
  PRIMARY KEY (room, guest)
);
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS clean_closed_roda AFTER DELETE ON rodas
BEGIN
  DELETE FROM messages WHERE room = OLD.id;
  DELETE FROM presence WHERE room = OLD.id;
END;
