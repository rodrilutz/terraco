CREATE TABLE IF NOT EXISTS room_activity (
  day INTEGER NOT NULL,
  room TEXT NOT NULL,
  visits INTEGER NOT NULL DEFAULT 0,
  messages INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, room)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS messages_sent ON messages(sent);
--> statement-breakpoint
-- Earlier messages establish a lower bound for visits before entry counts were recorded.
INSERT INTO room_activity (day, room, visits, messages)
SELECT sent / 86400000, room, COUNT(DISTINCT guest), COUNT(*)
FROM messages WHERE sent >= (unixepoch() / 86400 - 6) * 86400000
GROUP BY sent / 86400000, room
ON CONFLICT(day, room) DO NOTHING;
--> statement-breakpoint
DELETE FROM messages WHERE sent <= (unixepoch('subsec') * 1000 - 7200000);
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS activity_on_entry AFTER INSERT ON presence
BEGIN
  INSERT INTO room_activity (day,room,visits) VALUES (NEW.seen / 86400000,NEW.room,1)
  ON CONFLICT(day,room) DO UPDATE SET visits=visits+1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS activity_on_return AFTER UPDATE ON presence
WHEN NEW.room <> OLD.room OR NEW.seen - OLD.seen >= 35000 OR NEW.seen / 86400000 > OLD.seen / 86400000
BEGIN
  INSERT INTO room_activity (day,room,visits) VALUES (NEW.seen / 86400000,NEW.room,1)
  ON CONFLICT(day,room) DO UPDATE SET visits=visits+1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS activity_on_message AFTER INSERT ON messages
BEGIN
  INSERT INTO room_activity (day,room,messages) VALUES (NEW.sent / 86400000,NEW.room,1)
  ON CONFLICT(day,room) DO UPDATE SET messages=messages+1;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS activity_expiration AFTER INSERT ON room_activity
BEGIN
  DELETE FROM room_activity WHERE day < NEW.day - 6;
END;
