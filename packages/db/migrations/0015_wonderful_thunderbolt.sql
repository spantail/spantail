CREATE TABLE `connect_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`device_code_hash` text NOT NULL,
	`user_code` text NOT NULL,
	`machine_name` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`replaces_token_id` text,
	`user_id` text,
	`expires_at` integer NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`replaces_token_id`) REFERENCES `user_ingest_tokens`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `connect_requests_device_code_hash_unique` ON `connect_requests` (`device_code_hash`);--> statement-breakpoint
CREATE UNIQUE INDEX `connect_requests_user_code_unique` ON `connect_requests` (`user_code`);--> statement-breakpoint
CREATE INDEX `connect_requests_expires_idx` ON `connect_requests` (`expires_at`);--> statement-breakpoint
CREATE TABLE `user_ingest_tokens` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`machine_name` text NOT NULL,
	`token_hash` text NOT NULL,
	`last_used_at` integer,
	`revoked_at` integer,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `user_ingest_tokens_token_hash_unique` ON `user_ingest_tokens` (`token_hash`);--> statement-breakpoint
CREATE INDEX `user_ingest_tokens_user_idx` ON `user_ingest_tokens` (`user_id`);