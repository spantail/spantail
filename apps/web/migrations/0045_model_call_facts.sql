ALTER TABLE `agent_session_events` ADD `reasoning_output_tokens` integer;--> statement-breakpoint
ALTER TABLE `agent_session_events` ADD `effort` text;--> statement-breakpoint
ALTER TABLE `agent_session_events` ADD `service_tier` text;--> statement-breakpoint
ALTER TABLE `agent_session_events` ADD `speed` text;--> statement-breakpoint
ALTER TABLE `agent_session_events` ADD `subagent_id` text;--> statement-breakpoint
ALTER TABLE `agent_session_events` ADD `duration_ms` integer;--> statement-breakpoint
ALTER TABLE `agent_session_events` ADD `time_to_first_chunk_ms` integer;--> statement-breakpoint
ALTER TABLE `agent_session_events` ADD `otel_timestamp` integer;--> statement-breakpoint
CREATE INDEX `agent_session_events_time_idx` ON `agent_session_events` (`agent_session_id`,`timestamp`);