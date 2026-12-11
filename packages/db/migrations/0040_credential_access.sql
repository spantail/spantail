CREATE TABLE `device_access` (
	`device_id` text NOT NULL,
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`project_id` text,
	FOREIGN KEY (`device_id`) REFERENCES `user_ingest_tokens`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `device_access_device_idx` ON `device_access` (`device_id`);--> statement-breakpoint
CREATE TABLE `oauth_consent_access` (
	`consent_id` text NOT NULL,
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`project_id` text,
	FOREIGN KEY (`consent_id`) REFERENCES `oauth_consent`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `oauth_consent_access_consent_idx` ON `oauth_consent_access` (`consent_id`);--> statement-breakpoint
ALTER TABLE `oauth_consent` ADD `access` text DEFAULT 'selected' NOT NULL;--> statement-breakpoint
ALTER TABLE `connect_requests` ADD `scopes` text;--> statement-breakpoint
ALTER TABLE `connect_requests` ADD `access` text;--> statement-breakpoint
ALTER TABLE `user_ingest_tokens` ADD `scopes` text;--> statement-breakpoint
ALTER TABLE `user_ingest_tokens` ADD `access` text;--> statement-breakpoint
-- Grants and signed-in machines approved before access could be chosen keep
-- what they reached: everything their person can, with a machine's former
-- fixed `read` + `write`.
UPDATE `oauth_consent` SET `access` = 'all';--> statement-breakpoint
UPDATE `user_ingest_tokens` SET `scopes` = '["read","write"]', `access` = 'all' WHERE `api_token_hash` IS NOT NULL;
