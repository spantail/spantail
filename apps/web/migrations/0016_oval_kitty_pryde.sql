CREATE TABLE `agent_session_events` (
	`id` text PRIMARY KEY NOT NULL,
	`agent_session_id` text NOT NULL,
	`workspace_id` text,
	`ingest_token_id` text,
	`request_id` text NOT NULL,
	`timestamp` integer NOT NULL,
	`model` text NOT NULL,
	`input_tokens` integer NOT NULL,
	`output_tokens` integer NOT NULL,
	`cache_read_tokens` integer NOT NULL,
	`cache_creation_tokens` integer NOT NULL,
	`attributes` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`agent_session_id`) REFERENCES `agent_sessions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`ingest_token_id`) REFERENCES `user_ingest_tokens`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `agent_session_events_request_uq` ON `agent_session_events` (`agent_session_id`,`request_id`);--> statement-breakpoint
CREATE INDEX `agent_session_events_ingest_token_idx` ON `agent_session_events` (`ingest_token_id`);--> statement-breakpoint
CREATE TABLE `agent_session_time_samples` (
	`agent_session_id` text NOT NULL,
	`start_time_unix_nano` text NOT NULL,
	`time_unix_nano` text NOT NULL,
	`duration_ms` integer NOT NULL,
	PRIMARY KEY(`agent_session_id`, `start_time_unix_nano`, `time_unix_nano`),
	FOREIGN KEY (`agent_session_id`) REFERENCES `agent_sessions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `agent_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text,
	`ingest_token_id` text,
	`agent` text NOT NULL,
	`external_session_id` text NOT NULL,
	`workspace_id` text,
	`project_id` text,
	`repository_url` text,
	`provider_account` text,
	`usage` text,
	`agent_time_ms` integer,
	`started_at` integer NOT NULL,
	`ended_at` integer,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`ingest_token_id`) REFERENCES `user_ingest_tokens`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `agent_sessions_external_uq` ON `agent_sessions` (`user_id`,`agent`,`external_session_id`);--> statement-breakpoint
CREATE INDEX `agent_sessions_user_idx` ON `agent_sessions` (`user_id`,`started_at`);--> statement-breakpoint
CREATE INDEX `agent_sessions_workspace_idx` ON `agent_sessions` (`workspace_id`,`started_at`);--> statement-breakpoint
CREATE INDEX `agent_sessions_ingest_token_idx` ON `agent_sessions` (`ingest_token_id`);