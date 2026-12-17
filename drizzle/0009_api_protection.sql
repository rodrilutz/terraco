CREATE TABLE session_signing_key (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  secret TEXT NOT NULL
);
--> statement-breakpoint
INSERT INTO session_signing_key (id, secret) VALUES (1, hex(randomblob(32)));
--> statement-breakpoint
CREATE TABLE api_rate_windows (
  subject TEXT NOT NULL,
  operation TEXT NOT NULL,
  expires INTEGER NOT NULL,
  hits INTEGER NOT NULL,
  PRIMARY KEY (subject, operation)
) WITHOUT ROWID;
--> statement-breakpoint
CREATE INDEX api_rate_expiry ON api_rate_windows(expires);
