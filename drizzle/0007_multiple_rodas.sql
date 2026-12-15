-- Rebuild the table to remove the original UNIQUE constraint on owner.
CREATE TABLE rodas_new (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  name TEXT NOT NULL,
  host TEXT NOT NULL,
  expires INTEGER NOT NULL,
  welcomed INTEGER NOT NULL DEFAULT 0,
  name_key TEXT
);
--> statement-breakpoint
INSERT INTO rodas_new(rowid,id,owner,name,host,expires,welcomed,name_key)
SELECT rowid,id,owner,name,host,expires,welcomed,name_key FROM rodas;
--> statement-breakpoint
DROP TABLE rodas;
--> statement-breakpoint
ALTER TABLE rodas_new RENAME TO rodas;
--> statement-breakpoint
CREATE INDEX rodas_expiration ON rodas(expires);
--> statement-breakpoint
CREATE INDEX rodas_owner ON rodas(owner,expires);
--> statement-breakpoint
CREATE UNIQUE INDEX rodas_name_key ON rodas(name_key);
--> statement-breakpoint
CREATE TRIGGER clean_closed_roda AFTER DELETE ON rodas
BEGIN
  DELETE FROM messages WHERE room=OLD.id;
  DELETE FROM presence WHERE room=OLD.id;
  DELETE FROM room_departures WHERE room=OLD.id;
  DELETE FROM room_events WHERE room=OLD.id;
END;
--> statement-breakpoint
-- Each heartbeat reserves 35 seconds of presence followed by 30 minutes empty.
CREATE TRIGGER roda_on_entry AFTER INSERT ON presence
BEGIN
  UPDATE rodas SET expires=MAX(expires,NEW.seen+35000+1800000),
    welcomed=MAX(welcomed,owner<>NEW.guest) WHERE id=NEW.room;
END;
--> statement-breakpoint
CREATE TRIGGER roda_on_heartbeat AFTER UPDATE ON presence
BEGIN
  UPDATE rodas SET expires=MAX(expires,NEW.seen+35000+1800000),
    welcomed=MAX(welcomed,owner<>NEW.guest) WHERE id=NEW.room;
  UPDATE rodas SET expires=1800000+MAX(NEW.seen,
    COALESCE((SELECT MAX(seen)+35000 FROM presence WHERE room=OLD.room),0))
  WHERE id=OLD.room AND OLD.room<>NEW.room AND OLD.seen+35000>NEW.seen;
END;
--> statement-breakpoint
CREATE TRIGGER roda_on_leave AFTER DELETE ON presence
BEGIN
  UPDATE rodas SET expires=1800000+MAX(CAST(unixepoch('subsec')*1000 AS INTEGER),
    COALESCE((SELECT MAX(seen)+35000 FROM presence WHERE room=OLD.room),0))
  WHERE id=OLD.room AND OLD.seen+35000>unixepoch('subsec')*1000;
END;
