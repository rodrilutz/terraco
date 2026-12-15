ALTER TABLE rodas ADD COLUMN name_key TEXT;
--> statement-breakpoint
CREATE UNIQUE INDEX rodas_name_key ON rodas(name_key);
