CREATE TABLE IF NOT EXISTS room_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  room TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('join','leave')),
  nickname TEXT NOT NULL,
  sent INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS room_events_history ON room_events(room,id);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS room_events_sent ON room_events(sent);
--> statement-breakpoint
-- Keep the last heartbeat until its departure is recorded, even between polls.
CREATE TABLE IF NOT EXISTS room_departures (
  guest TEXT PRIMARY KEY, room TEXT NOT NULL, nickname TEXT NOT NULL, due INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS room_departures_due ON room_departures(due);
--> statement-breakpoint
INSERT OR IGNORE INTO room_departures(guest,room,nickname,due)
SELECT guest,room,nickname,seen+35000 FROM presence WHERE seen>unixepoch('subsec')*1000-35000;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS visit_on_entry AFTER INSERT ON presence
BEGIN
  INSERT INTO room_events(room,kind,nickname,sent) VALUES(NEW.room,'join',NEW.nickname,NEW.seen);
  INSERT INTO room_departures(guest,room,nickname,due) VALUES(NEW.guest,NEW.room,NEW.nickname,NEW.seen+35000);
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS visit_on_heartbeat AFTER UPDATE ON presence
BEGIN
  UPDATE room_departures SET due=MIN(due,NEW.seen)
  WHERE guest=NEW.guest AND (room<>NEW.room OR due<=NEW.seen);
  DELETE FROM room_departures WHERE guest=NEW.guest AND due<=NEW.seen;
  INSERT INTO room_events(room,kind,nickname,sent)
  SELECT NEW.room,'join',NEW.nickname,NEW.seen WHERE NOT EXISTS(SELECT 1 FROM room_departures WHERE guest=NEW.guest);
  INSERT INTO room_departures(guest,room,nickname,due) VALUES(NEW.guest,NEW.room,NEW.nickname,NEW.seen+35000)
  ON CONFLICT(guest) DO UPDATE SET nickname=excluded.nickname,due=excluded.due;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS visit_on_leave AFTER DELETE ON presence
BEGIN
  UPDATE room_departures SET due=MIN(due,MAX(OLD.seen,CAST(unixepoch('subsec')*1000 AS INTEGER)))
  WHERE guest=OLD.guest AND room=OLD.room;
  DELETE FROM room_departures WHERE guest=OLD.guest AND room=OLD.room;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS record_departure AFTER DELETE ON room_departures
BEGIN
  INSERT INTO room_events(room,kind,nickname,sent) VALUES(OLD.room,'leave',OLD.nickname,OLD.due);
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS clean_roda_visits AFTER DELETE ON rodas
BEGIN
  DELETE FROM room_departures WHERE room=OLD.id;
  DELETE FROM room_events WHERE room=OLD.id;
END;
