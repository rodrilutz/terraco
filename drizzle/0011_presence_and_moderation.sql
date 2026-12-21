CREATE INDEX IF NOT EXISTS presence_room_seen ON presence(room, seen);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS presence_seen ON presence(seen);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS message_reviews_decision ON message_reviews(decision, reviewed);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS room_reports_reported ON room_reports(reported);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS room_reviews (
  room TEXT PRIMARY KEY,
  decision TEXT NOT NULL CHECK (decision IN ('arquivar', 'encerrar')),
  reviewed INTEGER NOT NULL
);
--> statement-breakpoint
CREATE VIEW IF NOT EXISTS room_moderation_queue AS
SELECT r.room, MAX(r.name) AS name, COUNT(*) AS reports,
       MIN(r.reported) AS first_report, d.host,
       (d.id IS NOT NULL AND d.expires > CAST(unixepoch('subsec') * 1000 AS INTEGER)) AS active
FROM room_reports r
LEFT JOIN room_reviews v ON v.room = r.room
LEFT JOIN rodas d ON d.id = r.room
WHERE v.room IS NULL
GROUP BY r.room;
--> statement-breakpoint
DROP TRIGGER IF EXISTS close_reviewed_roda;
--> statement-breakpoint
CREATE TRIGGER close_reviewed_roda AFTER INSERT ON room_reviews
WHEN NEW.decision = 'encerrar'
BEGIN
  DELETE FROM rodas WHERE id = NEW.room;
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS close_updated_roda;
--> statement-breakpoint
CREATE TRIGGER close_updated_roda AFTER UPDATE ON room_reviews
WHEN NEW.decision = 'encerrar'
BEGIN
  DELETE FROM rodas WHERE id = NEW.room;
END;
