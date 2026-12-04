-- V1 agent migration, step 2 of 4: model calls, first half of the V1 session ids
-- (see 0019_migrate_v1_agent_sessions.sql; split so each file stays under
-- D1's 100 KB statement limit).

-- Model calls, so a session's tokens survive V2 recomputing them from its
-- calls when the same session goes on after the upgrade. A call is keyed by
-- Claude Code's request id, the key V2 ingest uses, so a re-read of the same
-- call is not counted twice; a call without one, or a later call reusing one,
-- is keyed by its V1 message id instead. Only the allowlisted app.version
-- attribute is kept, and costUsd is dropped. Calls with no V1 session row are
-- not carried over.
INSERT INTO `agent_session_events` (
	`id`, `agent_session_id`, `workspace_id`, `ingest_token_id`, `request_id`,
	`timestamp`, `model`, `input_tokens`, `output_tokens`, `cache_read_tokens`,
	`cache_creation_tokens`, `attributes`, `created_at`
)
SELECT
	`id`, `session`, `workspace`, NULL,
	CASE WHEN `request` IS NOT NULL AND `nth` = 1 THEN `request` ELSE 'v1:' || `source_id` END,
	`timestamp`, coalesce(`model`, 'unknown'),
	coalesce(CAST(json_extract(`usage`, '$.input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.output_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_read_input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_creation_input_tokens') AS INTEGER), 0),
	CASE WHEN json_type(`attributes`, '$."app.version"') = 'text'
		THEN json_object('app.version', json_extract(`attributes`, '$."app.version"')) END,
	`created_at`
FROM (
	SELECT `ev`.*, `e`.`id` AS `session`, `e`.`workspace_id` AS `workspace`,
		json_extract(`ev`.`attributes`, '$."request.id"') AS `request`,
		row_number() OVER (
			PARTITION BY `e`.`id`, json_extract(`ev`.`attributes`, '$."request.id"')
			ORDER BY `ev`.`timestamp`, `ev`.`id`
		) AS `nth`
	FROM `agent_entries` `e`
	JOIN `agent_events` `ev`
		ON `ev`.`agent_id` = `e`.`agent_id` AND `ev`.`session_id` = `e`.`session_id`
	WHERE `e`.`id` < '04'
);
--> statement-breakpoint
INSERT INTO `agent_session_events` (
	`id`, `agent_session_id`, `workspace_id`, `ingest_token_id`, `request_id`,
	`timestamp`, `model`, `input_tokens`, `output_tokens`, `cache_read_tokens`,
	`cache_creation_tokens`, `attributes`, `created_at`
)
SELECT
	`id`, `session`, `workspace`, NULL,
	CASE WHEN `request` IS NOT NULL AND `nth` = 1 THEN `request` ELSE 'v1:' || `source_id` END,
	`timestamp`, coalesce(`model`, 'unknown'),
	coalesce(CAST(json_extract(`usage`, '$.input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.output_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_read_input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_creation_input_tokens') AS INTEGER), 0),
	CASE WHEN json_type(`attributes`, '$."app.version"') = 'text'
		THEN json_object('app.version', json_extract(`attributes`, '$."app.version"')) END,
	`created_at`
FROM (
	SELECT `ev`.*, `e`.`id` AS `session`, `e`.`workspace_id` AS `workspace`,
		json_extract(`ev`.`attributes`, '$."request.id"') AS `request`,
		row_number() OVER (
			PARTITION BY `e`.`id`, json_extract(`ev`.`attributes`, '$."request.id"')
			ORDER BY `ev`.`timestamp`, `ev`.`id`
		) AS `nth`
	FROM `agent_entries` `e`
	JOIN `agent_events` `ev`
		ON `ev`.`agent_id` = `e`.`agent_id` AND `ev`.`session_id` = `e`.`session_id`
	WHERE `e`.`id` >= '04' AND `e`.`id` < '08'
);
--> statement-breakpoint
INSERT INTO `agent_session_events` (
	`id`, `agent_session_id`, `workspace_id`, `ingest_token_id`, `request_id`,
	`timestamp`, `model`, `input_tokens`, `output_tokens`, `cache_read_tokens`,
	`cache_creation_tokens`, `attributes`, `created_at`
)
SELECT
	`id`, `session`, `workspace`, NULL,
	CASE WHEN `request` IS NOT NULL AND `nth` = 1 THEN `request` ELSE 'v1:' || `source_id` END,
	`timestamp`, coalesce(`model`, 'unknown'),
	coalesce(CAST(json_extract(`usage`, '$.input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.output_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_read_input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_creation_input_tokens') AS INTEGER), 0),
	CASE WHEN json_type(`attributes`, '$."app.version"') = 'text'
		THEN json_object('app.version', json_extract(`attributes`, '$."app.version"')) END,
	`created_at`
FROM (
	SELECT `ev`.*, `e`.`id` AS `session`, `e`.`workspace_id` AS `workspace`,
		json_extract(`ev`.`attributes`, '$."request.id"') AS `request`,
		row_number() OVER (
			PARTITION BY `e`.`id`, json_extract(`ev`.`attributes`, '$."request.id"')
			ORDER BY `ev`.`timestamp`, `ev`.`id`
		) AS `nth`
	FROM `agent_entries` `e`
	JOIN `agent_events` `ev`
		ON `ev`.`agent_id` = `e`.`agent_id` AND `ev`.`session_id` = `e`.`session_id`
	WHERE `e`.`id` >= '08' AND `e`.`id` < '0c'
);
--> statement-breakpoint
INSERT INTO `agent_session_events` (
	`id`, `agent_session_id`, `workspace_id`, `ingest_token_id`, `request_id`,
	`timestamp`, `model`, `input_tokens`, `output_tokens`, `cache_read_tokens`,
	`cache_creation_tokens`, `attributes`, `created_at`
)
SELECT
	`id`, `session`, `workspace`, NULL,
	CASE WHEN `request` IS NOT NULL AND `nth` = 1 THEN `request` ELSE 'v1:' || `source_id` END,
	`timestamp`, coalesce(`model`, 'unknown'),
	coalesce(CAST(json_extract(`usage`, '$.input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.output_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_read_input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_creation_input_tokens') AS INTEGER), 0),
	CASE WHEN json_type(`attributes`, '$."app.version"') = 'text'
		THEN json_object('app.version', json_extract(`attributes`, '$."app.version"')) END,
	`created_at`
FROM (
	SELECT `ev`.*, `e`.`id` AS `session`, `e`.`workspace_id` AS `workspace`,
		json_extract(`ev`.`attributes`, '$."request.id"') AS `request`,
		row_number() OVER (
			PARTITION BY `e`.`id`, json_extract(`ev`.`attributes`, '$."request.id"')
			ORDER BY `ev`.`timestamp`, `ev`.`id`
		) AS `nth`
	FROM `agent_entries` `e`
	JOIN `agent_events` `ev`
		ON `ev`.`agent_id` = `e`.`agent_id` AND `ev`.`session_id` = `e`.`session_id`
	WHERE `e`.`id` >= '0c' AND `e`.`id` < '10'
);
--> statement-breakpoint
INSERT INTO `agent_session_events` (
	`id`, `agent_session_id`, `workspace_id`, `ingest_token_id`, `request_id`,
	`timestamp`, `model`, `input_tokens`, `output_tokens`, `cache_read_tokens`,
	`cache_creation_tokens`, `attributes`, `created_at`
)
SELECT
	`id`, `session`, `workspace`, NULL,
	CASE WHEN `request` IS NOT NULL AND `nth` = 1 THEN `request` ELSE 'v1:' || `source_id` END,
	`timestamp`, coalesce(`model`, 'unknown'),
	coalesce(CAST(json_extract(`usage`, '$.input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.output_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_read_input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_creation_input_tokens') AS INTEGER), 0),
	CASE WHEN json_type(`attributes`, '$."app.version"') = 'text'
		THEN json_object('app.version', json_extract(`attributes`, '$."app.version"')) END,
	`created_at`
FROM (
	SELECT `ev`.*, `e`.`id` AS `session`, `e`.`workspace_id` AS `workspace`,
		json_extract(`ev`.`attributes`, '$."request.id"') AS `request`,
		row_number() OVER (
			PARTITION BY `e`.`id`, json_extract(`ev`.`attributes`, '$."request.id"')
			ORDER BY `ev`.`timestamp`, `ev`.`id`
		) AS `nth`
	FROM `agent_entries` `e`
	JOIN `agent_events` `ev`
		ON `ev`.`agent_id` = `e`.`agent_id` AND `ev`.`session_id` = `e`.`session_id`
	WHERE `e`.`id` >= '10' AND `e`.`id` < '14'
);
--> statement-breakpoint
INSERT INTO `agent_session_events` (
	`id`, `agent_session_id`, `workspace_id`, `ingest_token_id`, `request_id`,
	`timestamp`, `model`, `input_tokens`, `output_tokens`, `cache_read_tokens`,
	`cache_creation_tokens`, `attributes`, `created_at`
)
SELECT
	`id`, `session`, `workspace`, NULL,
	CASE WHEN `request` IS NOT NULL AND `nth` = 1 THEN `request` ELSE 'v1:' || `source_id` END,
	`timestamp`, coalesce(`model`, 'unknown'),
	coalesce(CAST(json_extract(`usage`, '$.input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.output_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_read_input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_creation_input_tokens') AS INTEGER), 0),
	CASE WHEN json_type(`attributes`, '$."app.version"') = 'text'
		THEN json_object('app.version', json_extract(`attributes`, '$."app.version"')) END,
	`created_at`
FROM (
	SELECT `ev`.*, `e`.`id` AS `session`, `e`.`workspace_id` AS `workspace`,
		json_extract(`ev`.`attributes`, '$."request.id"') AS `request`,
		row_number() OVER (
			PARTITION BY `e`.`id`, json_extract(`ev`.`attributes`, '$."request.id"')
			ORDER BY `ev`.`timestamp`, `ev`.`id`
		) AS `nth`
	FROM `agent_entries` `e`
	JOIN `agent_events` `ev`
		ON `ev`.`agent_id` = `e`.`agent_id` AND `ev`.`session_id` = `e`.`session_id`
	WHERE `e`.`id` >= '14' AND `e`.`id` < '18'
);
--> statement-breakpoint
INSERT INTO `agent_session_events` (
	`id`, `agent_session_id`, `workspace_id`, `ingest_token_id`, `request_id`,
	`timestamp`, `model`, `input_tokens`, `output_tokens`, `cache_read_tokens`,
	`cache_creation_tokens`, `attributes`, `created_at`
)
SELECT
	`id`, `session`, `workspace`, NULL,
	CASE WHEN `request` IS NOT NULL AND `nth` = 1 THEN `request` ELSE 'v1:' || `source_id` END,
	`timestamp`, coalesce(`model`, 'unknown'),
	coalesce(CAST(json_extract(`usage`, '$.input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.output_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_read_input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_creation_input_tokens') AS INTEGER), 0),
	CASE WHEN json_type(`attributes`, '$."app.version"') = 'text'
		THEN json_object('app.version', json_extract(`attributes`, '$."app.version"')) END,
	`created_at`
FROM (
	SELECT `ev`.*, `e`.`id` AS `session`, `e`.`workspace_id` AS `workspace`,
		json_extract(`ev`.`attributes`, '$."request.id"') AS `request`,
		row_number() OVER (
			PARTITION BY `e`.`id`, json_extract(`ev`.`attributes`, '$."request.id"')
			ORDER BY `ev`.`timestamp`, `ev`.`id`
		) AS `nth`
	FROM `agent_entries` `e`
	JOIN `agent_events` `ev`
		ON `ev`.`agent_id` = `e`.`agent_id` AND `ev`.`session_id` = `e`.`session_id`
	WHERE `e`.`id` >= '18' AND `e`.`id` < '1c'
);
--> statement-breakpoint
INSERT INTO `agent_session_events` (
	`id`, `agent_session_id`, `workspace_id`, `ingest_token_id`, `request_id`,
	`timestamp`, `model`, `input_tokens`, `output_tokens`, `cache_read_tokens`,
	`cache_creation_tokens`, `attributes`, `created_at`
)
SELECT
	`id`, `session`, `workspace`, NULL,
	CASE WHEN `request` IS NOT NULL AND `nth` = 1 THEN `request` ELSE 'v1:' || `source_id` END,
	`timestamp`, coalesce(`model`, 'unknown'),
	coalesce(CAST(json_extract(`usage`, '$.input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.output_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_read_input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_creation_input_tokens') AS INTEGER), 0),
	CASE WHEN json_type(`attributes`, '$."app.version"') = 'text'
		THEN json_object('app.version', json_extract(`attributes`, '$."app.version"')) END,
	`created_at`
FROM (
	SELECT `ev`.*, `e`.`id` AS `session`, `e`.`workspace_id` AS `workspace`,
		json_extract(`ev`.`attributes`, '$."request.id"') AS `request`,
		row_number() OVER (
			PARTITION BY `e`.`id`, json_extract(`ev`.`attributes`, '$."request.id"')
			ORDER BY `ev`.`timestamp`, `ev`.`id`
		) AS `nth`
	FROM `agent_entries` `e`
	JOIN `agent_events` `ev`
		ON `ev`.`agent_id` = `e`.`agent_id` AND `ev`.`session_id` = `e`.`session_id`
	WHERE `e`.`id` >= '1c' AND `e`.`id` < '20'
);
--> statement-breakpoint
INSERT INTO `agent_session_events` (
	`id`, `agent_session_id`, `workspace_id`, `ingest_token_id`, `request_id`,
	`timestamp`, `model`, `input_tokens`, `output_tokens`, `cache_read_tokens`,
	`cache_creation_tokens`, `attributes`, `created_at`
)
SELECT
	`id`, `session`, `workspace`, NULL,
	CASE WHEN `request` IS NOT NULL AND `nth` = 1 THEN `request` ELSE 'v1:' || `source_id` END,
	`timestamp`, coalesce(`model`, 'unknown'),
	coalesce(CAST(json_extract(`usage`, '$.input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.output_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_read_input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_creation_input_tokens') AS INTEGER), 0),
	CASE WHEN json_type(`attributes`, '$."app.version"') = 'text'
		THEN json_object('app.version', json_extract(`attributes`, '$."app.version"')) END,
	`created_at`
FROM (
	SELECT `ev`.*, `e`.`id` AS `session`, `e`.`workspace_id` AS `workspace`,
		json_extract(`ev`.`attributes`, '$."request.id"') AS `request`,
		row_number() OVER (
			PARTITION BY `e`.`id`, json_extract(`ev`.`attributes`, '$."request.id"')
			ORDER BY `ev`.`timestamp`, `ev`.`id`
		) AS `nth`
	FROM `agent_entries` `e`
	JOIN `agent_events` `ev`
		ON `ev`.`agent_id` = `e`.`agent_id` AND `ev`.`session_id` = `e`.`session_id`
	WHERE `e`.`id` >= '20' AND `e`.`id` < '24'
);
--> statement-breakpoint
INSERT INTO `agent_session_events` (
	`id`, `agent_session_id`, `workspace_id`, `ingest_token_id`, `request_id`,
	`timestamp`, `model`, `input_tokens`, `output_tokens`, `cache_read_tokens`,
	`cache_creation_tokens`, `attributes`, `created_at`
)
SELECT
	`id`, `session`, `workspace`, NULL,
	CASE WHEN `request` IS NOT NULL AND `nth` = 1 THEN `request` ELSE 'v1:' || `source_id` END,
	`timestamp`, coalesce(`model`, 'unknown'),
	coalesce(CAST(json_extract(`usage`, '$.input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.output_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_read_input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_creation_input_tokens') AS INTEGER), 0),
	CASE WHEN json_type(`attributes`, '$."app.version"') = 'text'
		THEN json_object('app.version', json_extract(`attributes`, '$."app.version"')) END,
	`created_at`
FROM (
	SELECT `ev`.*, `e`.`id` AS `session`, `e`.`workspace_id` AS `workspace`,
		json_extract(`ev`.`attributes`, '$."request.id"') AS `request`,
		row_number() OVER (
			PARTITION BY `e`.`id`, json_extract(`ev`.`attributes`, '$."request.id"')
			ORDER BY `ev`.`timestamp`, `ev`.`id`
		) AS `nth`
	FROM `agent_entries` `e`
	JOIN `agent_events` `ev`
		ON `ev`.`agent_id` = `e`.`agent_id` AND `ev`.`session_id` = `e`.`session_id`
	WHERE `e`.`id` >= '24' AND `e`.`id` < '28'
);
--> statement-breakpoint
INSERT INTO `agent_session_events` (
	`id`, `agent_session_id`, `workspace_id`, `ingest_token_id`, `request_id`,
	`timestamp`, `model`, `input_tokens`, `output_tokens`, `cache_read_tokens`,
	`cache_creation_tokens`, `attributes`, `created_at`
)
SELECT
	`id`, `session`, `workspace`, NULL,
	CASE WHEN `request` IS NOT NULL AND `nth` = 1 THEN `request` ELSE 'v1:' || `source_id` END,
	`timestamp`, coalesce(`model`, 'unknown'),
	coalesce(CAST(json_extract(`usage`, '$.input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.output_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_read_input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_creation_input_tokens') AS INTEGER), 0),
	CASE WHEN json_type(`attributes`, '$."app.version"') = 'text'
		THEN json_object('app.version', json_extract(`attributes`, '$."app.version"')) END,
	`created_at`
FROM (
	SELECT `ev`.*, `e`.`id` AS `session`, `e`.`workspace_id` AS `workspace`,
		json_extract(`ev`.`attributes`, '$."request.id"') AS `request`,
		row_number() OVER (
			PARTITION BY `e`.`id`, json_extract(`ev`.`attributes`, '$."request.id"')
			ORDER BY `ev`.`timestamp`, `ev`.`id`
		) AS `nth`
	FROM `agent_entries` `e`
	JOIN `agent_events` `ev`
		ON `ev`.`agent_id` = `e`.`agent_id` AND `ev`.`session_id` = `e`.`session_id`
	WHERE `e`.`id` >= '28' AND `e`.`id` < '2c'
);
--> statement-breakpoint
INSERT INTO `agent_session_events` (
	`id`, `agent_session_id`, `workspace_id`, `ingest_token_id`, `request_id`,
	`timestamp`, `model`, `input_tokens`, `output_tokens`, `cache_read_tokens`,
	`cache_creation_tokens`, `attributes`, `created_at`
)
SELECT
	`id`, `session`, `workspace`, NULL,
	CASE WHEN `request` IS NOT NULL AND `nth` = 1 THEN `request` ELSE 'v1:' || `source_id` END,
	`timestamp`, coalesce(`model`, 'unknown'),
	coalesce(CAST(json_extract(`usage`, '$.input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.output_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_read_input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_creation_input_tokens') AS INTEGER), 0),
	CASE WHEN json_type(`attributes`, '$."app.version"') = 'text'
		THEN json_object('app.version', json_extract(`attributes`, '$."app.version"')) END,
	`created_at`
FROM (
	SELECT `ev`.*, `e`.`id` AS `session`, `e`.`workspace_id` AS `workspace`,
		json_extract(`ev`.`attributes`, '$."request.id"') AS `request`,
		row_number() OVER (
			PARTITION BY `e`.`id`, json_extract(`ev`.`attributes`, '$."request.id"')
			ORDER BY `ev`.`timestamp`, `ev`.`id`
		) AS `nth`
	FROM `agent_entries` `e`
	JOIN `agent_events` `ev`
		ON `ev`.`agent_id` = `e`.`agent_id` AND `ev`.`session_id` = `e`.`session_id`
	WHERE `e`.`id` >= '2c' AND `e`.`id` < '30'
);
--> statement-breakpoint
INSERT INTO `agent_session_events` (
	`id`, `agent_session_id`, `workspace_id`, `ingest_token_id`, `request_id`,
	`timestamp`, `model`, `input_tokens`, `output_tokens`, `cache_read_tokens`,
	`cache_creation_tokens`, `attributes`, `created_at`
)
SELECT
	`id`, `session`, `workspace`, NULL,
	CASE WHEN `request` IS NOT NULL AND `nth` = 1 THEN `request` ELSE 'v1:' || `source_id` END,
	`timestamp`, coalesce(`model`, 'unknown'),
	coalesce(CAST(json_extract(`usage`, '$.input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.output_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_read_input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_creation_input_tokens') AS INTEGER), 0),
	CASE WHEN json_type(`attributes`, '$."app.version"') = 'text'
		THEN json_object('app.version', json_extract(`attributes`, '$."app.version"')) END,
	`created_at`
FROM (
	SELECT `ev`.*, `e`.`id` AS `session`, `e`.`workspace_id` AS `workspace`,
		json_extract(`ev`.`attributes`, '$."request.id"') AS `request`,
		row_number() OVER (
			PARTITION BY `e`.`id`, json_extract(`ev`.`attributes`, '$."request.id"')
			ORDER BY `ev`.`timestamp`, `ev`.`id`
		) AS `nth`
	FROM `agent_entries` `e`
	JOIN `agent_events` `ev`
		ON `ev`.`agent_id` = `e`.`agent_id` AND `ev`.`session_id` = `e`.`session_id`
	WHERE `e`.`id` >= '30' AND `e`.`id` < '34'
);
--> statement-breakpoint
INSERT INTO `agent_session_events` (
	`id`, `agent_session_id`, `workspace_id`, `ingest_token_id`, `request_id`,
	`timestamp`, `model`, `input_tokens`, `output_tokens`, `cache_read_tokens`,
	`cache_creation_tokens`, `attributes`, `created_at`
)
SELECT
	`id`, `session`, `workspace`, NULL,
	CASE WHEN `request` IS NOT NULL AND `nth` = 1 THEN `request` ELSE 'v1:' || `source_id` END,
	`timestamp`, coalesce(`model`, 'unknown'),
	coalesce(CAST(json_extract(`usage`, '$.input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.output_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_read_input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_creation_input_tokens') AS INTEGER), 0),
	CASE WHEN json_type(`attributes`, '$."app.version"') = 'text'
		THEN json_object('app.version', json_extract(`attributes`, '$."app.version"')) END,
	`created_at`
FROM (
	SELECT `ev`.*, `e`.`id` AS `session`, `e`.`workspace_id` AS `workspace`,
		json_extract(`ev`.`attributes`, '$."request.id"') AS `request`,
		row_number() OVER (
			PARTITION BY `e`.`id`, json_extract(`ev`.`attributes`, '$."request.id"')
			ORDER BY `ev`.`timestamp`, `ev`.`id`
		) AS `nth`
	FROM `agent_entries` `e`
	JOIN `agent_events` `ev`
		ON `ev`.`agent_id` = `e`.`agent_id` AND `ev`.`session_id` = `e`.`session_id`
	WHERE `e`.`id` >= '34' AND `e`.`id` < '38'
);
--> statement-breakpoint
INSERT INTO `agent_session_events` (
	`id`, `agent_session_id`, `workspace_id`, `ingest_token_id`, `request_id`,
	`timestamp`, `model`, `input_tokens`, `output_tokens`, `cache_read_tokens`,
	`cache_creation_tokens`, `attributes`, `created_at`
)
SELECT
	`id`, `session`, `workspace`, NULL,
	CASE WHEN `request` IS NOT NULL AND `nth` = 1 THEN `request` ELSE 'v1:' || `source_id` END,
	`timestamp`, coalesce(`model`, 'unknown'),
	coalesce(CAST(json_extract(`usage`, '$.input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.output_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_read_input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_creation_input_tokens') AS INTEGER), 0),
	CASE WHEN json_type(`attributes`, '$."app.version"') = 'text'
		THEN json_object('app.version', json_extract(`attributes`, '$."app.version"')) END,
	`created_at`
FROM (
	SELECT `ev`.*, `e`.`id` AS `session`, `e`.`workspace_id` AS `workspace`,
		json_extract(`ev`.`attributes`, '$."request.id"') AS `request`,
		row_number() OVER (
			PARTITION BY `e`.`id`, json_extract(`ev`.`attributes`, '$."request.id"')
			ORDER BY `ev`.`timestamp`, `ev`.`id`
		) AS `nth`
	FROM `agent_entries` `e`
	JOIN `agent_events` `ev`
		ON `ev`.`agent_id` = `e`.`agent_id` AND `ev`.`session_id` = `e`.`session_id`
	WHERE `e`.`id` >= '38' AND `e`.`id` < '3c'
);
--> statement-breakpoint
INSERT INTO `agent_session_events` (
	`id`, `agent_session_id`, `workspace_id`, `ingest_token_id`, `request_id`,
	`timestamp`, `model`, `input_tokens`, `output_tokens`, `cache_read_tokens`,
	`cache_creation_tokens`, `attributes`, `created_at`
)
SELECT
	`id`, `session`, `workspace`, NULL,
	CASE WHEN `request` IS NOT NULL AND `nth` = 1 THEN `request` ELSE 'v1:' || `source_id` END,
	`timestamp`, coalesce(`model`, 'unknown'),
	coalesce(CAST(json_extract(`usage`, '$.input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.output_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_read_input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_creation_input_tokens') AS INTEGER), 0),
	CASE WHEN json_type(`attributes`, '$."app.version"') = 'text'
		THEN json_object('app.version', json_extract(`attributes`, '$."app.version"')) END,
	`created_at`
FROM (
	SELECT `ev`.*, `e`.`id` AS `session`, `e`.`workspace_id` AS `workspace`,
		json_extract(`ev`.`attributes`, '$."request.id"') AS `request`,
		row_number() OVER (
			PARTITION BY `e`.`id`, json_extract(`ev`.`attributes`, '$."request.id"')
			ORDER BY `ev`.`timestamp`, `ev`.`id`
		) AS `nth`
	FROM `agent_entries` `e`
	JOIN `agent_events` `ev`
		ON `ev`.`agent_id` = `e`.`agent_id` AND `ev`.`session_id` = `e`.`session_id`
	WHERE `e`.`id` >= '3c' AND `e`.`id` < '40'
);
--> statement-breakpoint
INSERT INTO `agent_session_events` (
	`id`, `agent_session_id`, `workspace_id`, `ingest_token_id`, `request_id`,
	`timestamp`, `model`, `input_tokens`, `output_tokens`, `cache_read_tokens`,
	`cache_creation_tokens`, `attributes`, `created_at`
)
SELECT
	`id`, `session`, `workspace`, NULL,
	CASE WHEN `request` IS NOT NULL AND `nth` = 1 THEN `request` ELSE 'v1:' || `source_id` END,
	`timestamp`, coalesce(`model`, 'unknown'),
	coalesce(CAST(json_extract(`usage`, '$.input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.output_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_read_input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_creation_input_tokens') AS INTEGER), 0),
	CASE WHEN json_type(`attributes`, '$."app.version"') = 'text'
		THEN json_object('app.version', json_extract(`attributes`, '$."app.version"')) END,
	`created_at`
FROM (
	SELECT `ev`.*, `e`.`id` AS `session`, `e`.`workspace_id` AS `workspace`,
		json_extract(`ev`.`attributes`, '$."request.id"') AS `request`,
		row_number() OVER (
			PARTITION BY `e`.`id`, json_extract(`ev`.`attributes`, '$."request.id"')
			ORDER BY `ev`.`timestamp`, `ev`.`id`
		) AS `nth`
	FROM `agent_entries` `e`
	JOIN `agent_events` `ev`
		ON `ev`.`agent_id` = `e`.`agent_id` AND `ev`.`session_id` = `e`.`session_id`
	WHERE `e`.`id` >= '40' AND `e`.`id` < '44'
);
--> statement-breakpoint
INSERT INTO `agent_session_events` (
	`id`, `agent_session_id`, `workspace_id`, `ingest_token_id`, `request_id`,
	`timestamp`, `model`, `input_tokens`, `output_tokens`, `cache_read_tokens`,
	`cache_creation_tokens`, `attributes`, `created_at`
)
SELECT
	`id`, `session`, `workspace`, NULL,
	CASE WHEN `request` IS NOT NULL AND `nth` = 1 THEN `request` ELSE 'v1:' || `source_id` END,
	`timestamp`, coalesce(`model`, 'unknown'),
	coalesce(CAST(json_extract(`usage`, '$.input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.output_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_read_input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_creation_input_tokens') AS INTEGER), 0),
	CASE WHEN json_type(`attributes`, '$."app.version"') = 'text'
		THEN json_object('app.version', json_extract(`attributes`, '$."app.version"')) END,
	`created_at`
FROM (
	SELECT `ev`.*, `e`.`id` AS `session`, `e`.`workspace_id` AS `workspace`,
		json_extract(`ev`.`attributes`, '$."request.id"') AS `request`,
		row_number() OVER (
			PARTITION BY `e`.`id`, json_extract(`ev`.`attributes`, '$."request.id"')
			ORDER BY `ev`.`timestamp`, `ev`.`id`
		) AS `nth`
	FROM `agent_entries` `e`
	JOIN `agent_events` `ev`
		ON `ev`.`agent_id` = `e`.`agent_id` AND `ev`.`session_id` = `e`.`session_id`
	WHERE `e`.`id` >= '44' AND `e`.`id` < '48'
);
--> statement-breakpoint
INSERT INTO `agent_session_events` (
	`id`, `agent_session_id`, `workspace_id`, `ingest_token_id`, `request_id`,
	`timestamp`, `model`, `input_tokens`, `output_tokens`, `cache_read_tokens`,
	`cache_creation_tokens`, `attributes`, `created_at`
)
SELECT
	`id`, `session`, `workspace`, NULL,
	CASE WHEN `request` IS NOT NULL AND `nth` = 1 THEN `request` ELSE 'v1:' || `source_id` END,
	`timestamp`, coalesce(`model`, 'unknown'),
	coalesce(CAST(json_extract(`usage`, '$.input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.output_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_read_input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_creation_input_tokens') AS INTEGER), 0),
	CASE WHEN json_type(`attributes`, '$."app.version"') = 'text'
		THEN json_object('app.version', json_extract(`attributes`, '$."app.version"')) END,
	`created_at`
FROM (
	SELECT `ev`.*, `e`.`id` AS `session`, `e`.`workspace_id` AS `workspace`,
		json_extract(`ev`.`attributes`, '$."request.id"') AS `request`,
		row_number() OVER (
			PARTITION BY `e`.`id`, json_extract(`ev`.`attributes`, '$."request.id"')
			ORDER BY `ev`.`timestamp`, `ev`.`id`
		) AS `nth`
	FROM `agent_entries` `e`
	JOIN `agent_events` `ev`
		ON `ev`.`agent_id` = `e`.`agent_id` AND `ev`.`session_id` = `e`.`session_id`
	WHERE `e`.`id` >= '48' AND `e`.`id` < '4c'
);
--> statement-breakpoint
INSERT INTO `agent_session_events` (
	`id`, `agent_session_id`, `workspace_id`, `ingest_token_id`, `request_id`,
	`timestamp`, `model`, `input_tokens`, `output_tokens`, `cache_read_tokens`,
	`cache_creation_tokens`, `attributes`, `created_at`
)
SELECT
	`id`, `session`, `workspace`, NULL,
	CASE WHEN `request` IS NOT NULL AND `nth` = 1 THEN `request` ELSE 'v1:' || `source_id` END,
	`timestamp`, coalesce(`model`, 'unknown'),
	coalesce(CAST(json_extract(`usage`, '$.input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.output_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_read_input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_creation_input_tokens') AS INTEGER), 0),
	CASE WHEN json_type(`attributes`, '$."app.version"') = 'text'
		THEN json_object('app.version', json_extract(`attributes`, '$."app.version"')) END,
	`created_at`
FROM (
	SELECT `ev`.*, `e`.`id` AS `session`, `e`.`workspace_id` AS `workspace`,
		json_extract(`ev`.`attributes`, '$."request.id"') AS `request`,
		row_number() OVER (
			PARTITION BY `e`.`id`, json_extract(`ev`.`attributes`, '$."request.id"')
			ORDER BY `ev`.`timestamp`, `ev`.`id`
		) AS `nth`
	FROM `agent_entries` `e`
	JOIN `agent_events` `ev`
		ON `ev`.`agent_id` = `e`.`agent_id` AND `ev`.`session_id` = `e`.`session_id`
	WHERE `e`.`id` >= '4c' AND `e`.`id` < '50'
);
--> statement-breakpoint
INSERT INTO `agent_session_events` (
	`id`, `agent_session_id`, `workspace_id`, `ingest_token_id`, `request_id`,
	`timestamp`, `model`, `input_tokens`, `output_tokens`, `cache_read_tokens`,
	`cache_creation_tokens`, `attributes`, `created_at`
)
SELECT
	`id`, `session`, `workspace`, NULL,
	CASE WHEN `request` IS NOT NULL AND `nth` = 1 THEN `request` ELSE 'v1:' || `source_id` END,
	`timestamp`, coalesce(`model`, 'unknown'),
	coalesce(CAST(json_extract(`usage`, '$.input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.output_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_read_input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_creation_input_tokens') AS INTEGER), 0),
	CASE WHEN json_type(`attributes`, '$."app.version"') = 'text'
		THEN json_object('app.version', json_extract(`attributes`, '$."app.version"')) END,
	`created_at`
FROM (
	SELECT `ev`.*, `e`.`id` AS `session`, `e`.`workspace_id` AS `workspace`,
		json_extract(`ev`.`attributes`, '$."request.id"') AS `request`,
		row_number() OVER (
			PARTITION BY `e`.`id`, json_extract(`ev`.`attributes`, '$."request.id"')
			ORDER BY `ev`.`timestamp`, `ev`.`id`
		) AS `nth`
	FROM `agent_entries` `e`
	JOIN `agent_events` `ev`
		ON `ev`.`agent_id` = `e`.`agent_id` AND `ev`.`session_id` = `e`.`session_id`
	WHERE `e`.`id` >= '50' AND `e`.`id` < '54'
);
--> statement-breakpoint
INSERT INTO `agent_session_events` (
	`id`, `agent_session_id`, `workspace_id`, `ingest_token_id`, `request_id`,
	`timestamp`, `model`, `input_tokens`, `output_tokens`, `cache_read_tokens`,
	`cache_creation_tokens`, `attributes`, `created_at`
)
SELECT
	`id`, `session`, `workspace`, NULL,
	CASE WHEN `request` IS NOT NULL AND `nth` = 1 THEN `request` ELSE 'v1:' || `source_id` END,
	`timestamp`, coalesce(`model`, 'unknown'),
	coalesce(CAST(json_extract(`usage`, '$.input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.output_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_read_input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_creation_input_tokens') AS INTEGER), 0),
	CASE WHEN json_type(`attributes`, '$."app.version"') = 'text'
		THEN json_object('app.version', json_extract(`attributes`, '$."app.version"')) END,
	`created_at`
FROM (
	SELECT `ev`.*, `e`.`id` AS `session`, `e`.`workspace_id` AS `workspace`,
		json_extract(`ev`.`attributes`, '$."request.id"') AS `request`,
		row_number() OVER (
			PARTITION BY `e`.`id`, json_extract(`ev`.`attributes`, '$."request.id"')
			ORDER BY `ev`.`timestamp`, `ev`.`id`
		) AS `nth`
	FROM `agent_entries` `e`
	JOIN `agent_events` `ev`
		ON `ev`.`agent_id` = `e`.`agent_id` AND `ev`.`session_id` = `e`.`session_id`
	WHERE `e`.`id` >= '54' AND `e`.`id` < '58'
);
--> statement-breakpoint
INSERT INTO `agent_session_events` (
	`id`, `agent_session_id`, `workspace_id`, `ingest_token_id`, `request_id`,
	`timestamp`, `model`, `input_tokens`, `output_tokens`, `cache_read_tokens`,
	`cache_creation_tokens`, `attributes`, `created_at`
)
SELECT
	`id`, `session`, `workspace`, NULL,
	CASE WHEN `request` IS NOT NULL AND `nth` = 1 THEN `request` ELSE 'v1:' || `source_id` END,
	`timestamp`, coalesce(`model`, 'unknown'),
	coalesce(CAST(json_extract(`usage`, '$.input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.output_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_read_input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_creation_input_tokens') AS INTEGER), 0),
	CASE WHEN json_type(`attributes`, '$."app.version"') = 'text'
		THEN json_object('app.version', json_extract(`attributes`, '$."app.version"')) END,
	`created_at`
FROM (
	SELECT `ev`.*, `e`.`id` AS `session`, `e`.`workspace_id` AS `workspace`,
		json_extract(`ev`.`attributes`, '$."request.id"') AS `request`,
		row_number() OVER (
			PARTITION BY `e`.`id`, json_extract(`ev`.`attributes`, '$."request.id"')
			ORDER BY `ev`.`timestamp`, `ev`.`id`
		) AS `nth`
	FROM `agent_entries` `e`
	JOIN `agent_events` `ev`
		ON `ev`.`agent_id` = `e`.`agent_id` AND `ev`.`session_id` = `e`.`session_id`
	WHERE `e`.`id` >= '58' AND `e`.`id` < '5c'
);
--> statement-breakpoint
INSERT INTO `agent_session_events` (
	`id`, `agent_session_id`, `workspace_id`, `ingest_token_id`, `request_id`,
	`timestamp`, `model`, `input_tokens`, `output_tokens`, `cache_read_tokens`,
	`cache_creation_tokens`, `attributes`, `created_at`
)
SELECT
	`id`, `session`, `workspace`, NULL,
	CASE WHEN `request` IS NOT NULL AND `nth` = 1 THEN `request` ELSE 'v1:' || `source_id` END,
	`timestamp`, coalesce(`model`, 'unknown'),
	coalesce(CAST(json_extract(`usage`, '$.input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.output_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_read_input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_creation_input_tokens') AS INTEGER), 0),
	CASE WHEN json_type(`attributes`, '$."app.version"') = 'text'
		THEN json_object('app.version', json_extract(`attributes`, '$."app.version"')) END,
	`created_at`
FROM (
	SELECT `ev`.*, `e`.`id` AS `session`, `e`.`workspace_id` AS `workspace`,
		json_extract(`ev`.`attributes`, '$."request.id"') AS `request`,
		row_number() OVER (
			PARTITION BY `e`.`id`, json_extract(`ev`.`attributes`, '$."request.id"')
			ORDER BY `ev`.`timestamp`, `ev`.`id`
		) AS `nth`
	FROM `agent_entries` `e`
	JOIN `agent_events` `ev`
		ON `ev`.`agent_id` = `e`.`agent_id` AND `ev`.`session_id` = `e`.`session_id`
	WHERE `e`.`id` >= '5c' AND `e`.`id` < '60'
);
--> statement-breakpoint
INSERT INTO `agent_session_events` (
	`id`, `agent_session_id`, `workspace_id`, `ingest_token_id`, `request_id`,
	`timestamp`, `model`, `input_tokens`, `output_tokens`, `cache_read_tokens`,
	`cache_creation_tokens`, `attributes`, `created_at`
)
SELECT
	`id`, `session`, `workspace`, NULL,
	CASE WHEN `request` IS NOT NULL AND `nth` = 1 THEN `request` ELSE 'v1:' || `source_id` END,
	`timestamp`, coalesce(`model`, 'unknown'),
	coalesce(CAST(json_extract(`usage`, '$.input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.output_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_read_input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_creation_input_tokens') AS INTEGER), 0),
	CASE WHEN json_type(`attributes`, '$."app.version"') = 'text'
		THEN json_object('app.version', json_extract(`attributes`, '$."app.version"')) END,
	`created_at`
FROM (
	SELECT `ev`.*, `e`.`id` AS `session`, `e`.`workspace_id` AS `workspace`,
		json_extract(`ev`.`attributes`, '$."request.id"') AS `request`,
		row_number() OVER (
			PARTITION BY `e`.`id`, json_extract(`ev`.`attributes`, '$."request.id"')
			ORDER BY `ev`.`timestamp`, `ev`.`id`
		) AS `nth`
	FROM `agent_entries` `e`
	JOIN `agent_events` `ev`
		ON `ev`.`agent_id` = `e`.`agent_id` AND `ev`.`session_id` = `e`.`session_id`
	WHERE `e`.`id` >= '60' AND `e`.`id` < '64'
);
--> statement-breakpoint
INSERT INTO `agent_session_events` (
	`id`, `agent_session_id`, `workspace_id`, `ingest_token_id`, `request_id`,
	`timestamp`, `model`, `input_tokens`, `output_tokens`, `cache_read_tokens`,
	`cache_creation_tokens`, `attributes`, `created_at`
)
SELECT
	`id`, `session`, `workspace`, NULL,
	CASE WHEN `request` IS NOT NULL AND `nth` = 1 THEN `request` ELSE 'v1:' || `source_id` END,
	`timestamp`, coalesce(`model`, 'unknown'),
	coalesce(CAST(json_extract(`usage`, '$.input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.output_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_read_input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_creation_input_tokens') AS INTEGER), 0),
	CASE WHEN json_type(`attributes`, '$."app.version"') = 'text'
		THEN json_object('app.version', json_extract(`attributes`, '$."app.version"')) END,
	`created_at`
FROM (
	SELECT `ev`.*, `e`.`id` AS `session`, `e`.`workspace_id` AS `workspace`,
		json_extract(`ev`.`attributes`, '$."request.id"') AS `request`,
		row_number() OVER (
			PARTITION BY `e`.`id`, json_extract(`ev`.`attributes`, '$."request.id"')
			ORDER BY `ev`.`timestamp`, `ev`.`id`
		) AS `nth`
	FROM `agent_entries` `e`
	JOIN `agent_events` `ev`
		ON `ev`.`agent_id` = `e`.`agent_id` AND `ev`.`session_id` = `e`.`session_id`
	WHERE `e`.`id` >= '64' AND `e`.`id` < '68'
);
--> statement-breakpoint
INSERT INTO `agent_session_events` (
	`id`, `agent_session_id`, `workspace_id`, `ingest_token_id`, `request_id`,
	`timestamp`, `model`, `input_tokens`, `output_tokens`, `cache_read_tokens`,
	`cache_creation_tokens`, `attributes`, `created_at`
)
SELECT
	`id`, `session`, `workspace`, NULL,
	CASE WHEN `request` IS NOT NULL AND `nth` = 1 THEN `request` ELSE 'v1:' || `source_id` END,
	`timestamp`, coalesce(`model`, 'unknown'),
	coalesce(CAST(json_extract(`usage`, '$.input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.output_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_read_input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_creation_input_tokens') AS INTEGER), 0),
	CASE WHEN json_type(`attributes`, '$."app.version"') = 'text'
		THEN json_object('app.version', json_extract(`attributes`, '$."app.version"')) END,
	`created_at`
FROM (
	SELECT `ev`.*, `e`.`id` AS `session`, `e`.`workspace_id` AS `workspace`,
		json_extract(`ev`.`attributes`, '$."request.id"') AS `request`,
		row_number() OVER (
			PARTITION BY `e`.`id`, json_extract(`ev`.`attributes`, '$."request.id"')
			ORDER BY `ev`.`timestamp`, `ev`.`id`
		) AS `nth`
	FROM `agent_entries` `e`
	JOIN `agent_events` `ev`
		ON `ev`.`agent_id` = `e`.`agent_id` AND `ev`.`session_id` = `e`.`session_id`
	WHERE `e`.`id` >= '68' AND `e`.`id` < '6c'
);
--> statement-breakpoint
INSERT INTO `agent_session_events` (
	`id`, `agent_session_id`, `workspace_id`, `ingest_token_id`, `request_id`,
	`timestamp`, `model`, `input_tokens`, `output_tokens`, `cache_read_tokens`,
	`cache_creation_tokens`, `attributes`, `created_at`
)
SELECT
	`id`, `session`, `workspace`, NULL,
	CASE WHEN `request` IS NOT NULL AND `nth` = 1 THEN `request` ELSE 'v1:' || `source_id` END,
	`timestamp`, coalesce(`model`, 'unknown'),
	coalesce(CAST(json_extract(`usage`, '$.input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.output_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_read_input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_creation_input_tokens') AS INTEGER), 0),
	CASE WHEN json_type(`attributes`, '$."app.version"') = 'text'
		THEN json_object('app.version', json_extract(`attributes`, '$."app.version"')) END,
	`created_at`
FROM (
	SELECT `ev`.*, `e`.`id` AS `session`, `e`.`workspace_id` AS `workspace`,
		json_extract(`ev`.`attributes`, '$."request.id"') AS `request`,
		row_number() OVER (
			PARTITION BY `e`.`id`, json_extract(`ev`.`attributes`, '$."request.id"')
			ORDER BY `ev`.`timestamp`, `ev`.`id`
		) AS `nth`
	FROM `agent_entries` `e`
	JOIN `agent_events` `ev`
		ON `ev`.`agent_id` = `e`.`agent_id` AND `ev`.`session_id` = `e`.`session_id`
	WHERE `e`.`id` >= '6c' AND `e`.`id` < '70'
);
--> statement-breakpoint
INSERT INTO `agent_session_events` (
	`id`, `agent_session_id`, `workspace_id`, `ingest_token_id`, `request_id`,
	`timestamp`, `model`, `input_tokens`, `output_tokens`, `cache_read_tokens`,
	`cache_creation_tokens`, `attributes`, `created_at`
)
SELECT
	`id`, `session`, `workspace`, NULL,
	CASE WHEN `request` IS NOT NULL AND `nth` = 1 THEN `request` ELSE 'v1:' || `source_id` END,
	`timestamp`, coalesce(`model`, 'unknown'),
	coalesce(CAST(json_extract(`usage`, '$.input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.output_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_read_input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_creation_input_tokens') AS INTEGER), 0),
	CASE WHEN json_type(`attributes`, '$."app.version"') = 'text'
		THEN json_object('app.version', json_extract(`attributes`, '$."app.version"')) END,
	`created_at`
FROM (
	SELECT `ev`.*, `e`.`id` AS `session`, `e`.`workspace_id` AS `workspace`,
		json_extract(`ev`.`attributes`, '$."request.id"') AS `request`,
		row_number() OVER (
			PARTITION BY `e`.`id`, json_extract(`ev`.`attributes`, '$."request.id"')
			ORDER BY `ev`.`timestamp`, `ev`.`id`
		) AS `nth`
	FROM `agent_entries` `e`
	JOIN `agent_events` `ev`
		ON `ev`.`agent_id` = `e`.`agent_id` AND `ev`.`session_id` = `e`.`session_id`
	WHERE `e`.`id` >= '70' AND `e`.`id` < '74'
);
--> statement-breakpoint
INSERT INTO `agent_session_events` (
	`id`, `agent_session_id`, `workspace_id`, `ingest_token_id`, `request_id`,
	`timestamp`, `model`, `input_tokens`, `output_tokens`, `cache_read_tokens`,
	`cache_creation_tokens`, `attributes`, `created_at`
)
SELECT
	`id`, `session`, `workspace`, NULL,
	CASE WHEN `request` IS NOT NULL AND `nth` = 1 THEN `request` ELSE 'v1:' || `source_id` END,
	`timestamp`, coalesce(`model`, 'unknown'),
	coalesce(CAST(json_extract(`usage`, '$.input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.output_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_read_input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_creation_input_tokens') AS INTEGER), 0),
	CASE WHEN json_type(`attributes`, '$."app.version"') = 'text'
		THEN json_object('app.version', json_extract(`attributes`, '$."app.version"')) END,
	`created_at`
FROM (
	SELECT `ev`.*, `e`.`id` AS `session`, `e`.`workspace_id` AS `workspace`,
		json_extract(`ev`.`attributes`, '$."request.id"') AS `request`,
		row_number() OVER (
			PARTITION BY `e`.`id`, json_extract(`ev`.`attributes`, '$."request.id"')
			ORDER BY `ev`.`timestamp`, `ev`.`id`
		) AS `nth`
	FROM `agent_entries` `e`
	JOIN `agent_events` `ev`
		ON `ev`.`agent_id` = `e`.`agent_id` AND `ev`.`session_id` = `e`.`session_id`
	WHERE `e`.`id` >= '74' AND `e`.`id` < '78'
);
--> statement-breakpoint
INSERT INTO `agent_session_events` (
	`id`, `agent_session_id`, `workspace_id`, `ingest_token_id`, `request_id`,
	`timestamp`, `model`, `input_tokens`, `output_tokens`, `cache_read_tokens`,
	`cache_creation_tokens`, `attributes`, `created_at`
)
SELECT
	`id`, `session`, `workspace`, NULL,
	CASE WHEN `request` IS NOT NULL AND `nth` = 1 THEN `request` ELSE 'v1:' || `source_id` END,
	`timestamp`, coalesce(`model`, 'unknown'),
	coalesce(CAST(json_extract(`usage`, '$.input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.output_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_read_input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_creation_input_tokens') AS INTEGER), 0),
	CASE WHEN json_type(`attributes`, '$."app.version"') = 'text'
		THEN json_object('app.version', json_extract(`attributes`, '$."app.version"')) END,
	`created_at`
FROM (
	SELECT `ev`.*, `e`.`id` AS `session`, `e`.`workspace_id` AS `workspace`,
		json_extract(`ev`.`attributes`, '$."request.id"') AS `request`,
		row_number() OVER (
			PARTITION BY `e`.`id`, json_extract(`ev`.`attributes`, '$."request.id"')
			ORDER BY `ev`.`timestamp`, `ev`.`id`
		) AS `nth`
	FROM `agent_entries` `e`
	JOIN `agent_events` `ev`
		ON `ev`.`agent_id` = `e`.`agent_id` AND `ev`.`session_id` = `e`.`session_id`
	WHERE `e`.`id` >= '78' AND `e`.`id` < '7c'
);
--> statement-breakpoint
INSERT INTO `agent_session_events` (
	`id`, `agent_session_id`, `workspace_id`, `ingest_token_id`, `request_id`,
	`timestamp`, `model`, `input_tokens`, `output_tokens`, `cache_read_tokens`,
	`cache_creation_tokens`, `attributes`, `created_at`
)
SELECT
	`id`, `session`, `workspace`, NULL,
	CASE WHEN `request` IS NOT NULL AND `nth` = 1 THEN `request` ELSE 'v1:' || `source_id` END,
	`timestamp`, coalesce(`model`, 'unknown'),
	coalesce(CAST(json_extract(`usage`, '$.input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.output_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_read_input_tokens') AS INTEGER), 0),
	coalesce(CAST(json_extract(`usage`, '$.cache_creation_input_tokens') AS INTEGER), 0),
	CASE WHEN json_type(`attributes`, '$."app.version"') = 'text'
		THEN json_object('app.version', json_extract(`attributes`, '$."app.version"')) END,
	`created_at`
FROM (
	SELECT `ev`.*, `e`.`id` AS `session`, `e`.`workspace_id` AS `workspace`,
		json_extract(`ev`.`attributes`, '$."request.id"') AS `request`,
		row_number() OVER (
			PARTITION BY `e`.`id`, json_extract(`ev`.`attributes`, '$."request.id"')
			ORDER BY `ev`.`timestamp`, `ev`.`id`
		) AS `nth`
	FROM `agent_entries` `e`
	JOIN `agent_events` `ev`
		ON `ev`.`agent_id` = `e`.`agent_id` AND `ev`.`session_id` = `e`.`session_id`
	WHERE `e`.`id` >= '7c' AND `e`.`id` < '80'
);
