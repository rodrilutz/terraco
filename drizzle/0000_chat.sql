CREATE TABLE IF NOT EXISTS messages (id INTEGER PRIMARY KEY AUTOINCREMENT, room TEXT NOT NULL, guest TEXT NOT NULL, nickname TEXT NOT NULL, body TEXT NOT NULL, sent INTEGER NOT NULL, nonce TEXT NOT NULL, UNIQUE(guest, nonce));
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS room_messages ON messages(room, id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS presence (guest TEXT PRIMARY KEY, room TEXT NOT NULL, nickname TEXT NOT NULL, seen INTEGER NOT NULL);
