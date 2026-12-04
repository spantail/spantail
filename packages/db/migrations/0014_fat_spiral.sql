CREATE TABLE `user_ingest_tokens` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`machine_name` text NOT NULL,
	`token_hash` text NOT NULL,
	`last_used_at` integer,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `user_ingest_tokens_token_hash_unique` ON `user_ingest_tokens` (`token_hash`);--> statement-breakpoint
CREATE INDEX `user_ingest_tokens_user_idx` ON `user_ingest_tokens` (`user_id`);