ALTER TABLE `agent_sessions` ADD `claimed_bot_name` text;--> statement-breakpoint
ALTER TABLE `user` ADD `record_agent_session_titles` integer DEFAULT true NOT NULL;