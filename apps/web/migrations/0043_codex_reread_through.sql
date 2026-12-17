ALTER TABLE `agent_sessions` ADD `reread_through` integer;--> statement-breakpoint
-- The latest re-read call of each Codex session so far: ingest no longer reads
-- a session's calls to find it. `otel:` calls are the provisional ones.
UPDATE `agent_sessions` SET `reread_through` = (
	SELECT max(`e`.`timestamp`) FROM `agent_session_events` `e`
	WHERE `e`.`agent_session_id` = `agent_sessions`.`id`
		AND `e`.`request_id` NOT LIKE 'otel:%'
) WHERE `product` = 'codex';
