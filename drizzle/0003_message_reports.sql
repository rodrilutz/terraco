CREATE TABLE IF NOT EXISTS message_reports (
  message_id INTEGER NOT NULL,
  room TEXT NOT NULL,
  reporter TEXT NOT NULL,
  reason TEXT NOT NULL CHECK (reason IN ('assédio ou ofensa','spam','outro')),
  reported INTEGER NOT NULL,
  PRIMARY KEY (message_id, reporter)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS reports_by_room ON message_reports(room,message_id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS message_reviews (
  message_id INTEGER PRIMARY KEY,
  decision TEXT NOT NULL CHECK (decision IN ('arquivar','remover')),
  reviewed INTEGER NOT NULL
);
--> statement-breakpoint
CREATE VIEW IF NOT EXISTS moderation_queue AS
SELECT r.message_id, r.room, COUNT(*) AS reports, GROUP_CONCAT(DISTINCT r.reason) AS reasons,
       MIN(r.reported) AS first_report, m.nickname, m.body
FROM message_reports r
LEFT JOIN message_reviews v ON v.message_id=r.message_id
LEFT JOIN messages m ON m.id=r.message_id AND m.sent > unixepoch('subsec') * 1000 - 7200000
WHERE v.message_id IS NULL
GROUP BY r.message_id,r.room;
--> statement-breakpoint
DROP TRIGGER IF EXISTS remove_reviewed_message;
--> statement-breakpoint
CREATE TRIGGER remove_reviewed_message AFTER INSERT ON message_reviews
WHEN NEW.decision='remover'
BEGIN
  -- Keep the send receipt until its normal expiration so a retry cannot restore the text.
  UPDATE messages SET body='' WHERE id=NEW.message_id;
END;
