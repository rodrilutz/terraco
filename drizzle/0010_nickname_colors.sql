ALTER TABLE presence ADD COLUMN color TEXT NOT NULL DEFAULT 'azul';
--> statement-breakpoint
ALTER TABLE messages ADD COLUMN recipient_color TEXT;
