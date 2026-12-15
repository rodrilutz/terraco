ALTER TABLE rodas ADD COLUMN creation_network TEXT;
--> statement-breakpoint
CREATE INDEX rodas_creation_network ON rodas(creation_network,expires);
--> statement-breakpoint
CREATE TABLE room_quota_secret (
  id INTEGER PRIMARY KEY CHECK(id=1),
  secret TEXT NOT NULL
);
--> statement-breakpoint
INSERT INTO room_quota_secret(id,secret) VALUES (1,hex(randomblob(32)));
