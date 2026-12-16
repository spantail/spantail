ALTER TABLE `user_ingest_tokens` ADD `kind` text DEFAULT 'machine' NOT NULL;--> statement-breakpoint
ALTER TABLE `user_ingest_tokens` ADD `expires_at` integer;