DROP TRIGGER IF EXISTS visit_on_leave;
--> statement-breakpoint
DROP TRIGGER IF EXISTS roda_on_leave;
--> statement-breakpoint
DROP TRIGGER IF EXISTS clean_closed_roda;
--> statement-breakpoint
CREATE TRIGGER clean_closed_roda AFTER DELETE ON rodas
BEGIN
  DELETE FROM messages WHERE room = OLD.id;
  DELETE FROM presence WHERE room = OLD.id;
  DELETE FROM room_departures WHERE room = OLD.id;
  DELETE FROM room_events WHERE room = OLD.id;
END;
