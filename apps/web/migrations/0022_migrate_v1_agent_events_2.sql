-- V1 agent migration, step 3 of 4: model calls, second half of the V1 session ids
-- (see 0019_migrate_v1_agent_sessions.sql; split so each file stays under
-- D1's 100 KB statement limit).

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
	WHERE `e`.`id` >= '80' AND `e`.`id` < '84'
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
	WHERE `e`.`id` >= '84' AND `e`.`id` < '88'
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
	WHERE `e`.`id` >= '88' AND `e`.`id` < '8c'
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
	WHERE `e`.`id` >= '8c' AND `e`.`id` < '90'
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
	WHERE `e`.`id` >= '90' AND `e`.`id` < '94'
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
	WHERE `e`.`id` >= '94' AND `e`.`id` < '98'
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
	WHERE `e`.`id` >= '98' AND `e`.`id` < '9c'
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
	WHERE `e`.`id` >= '9c' AND `e`.`id` < 'a0'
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
	WHERE `e`.`id` >= 'a0' AND `e`.`id` < 'a4'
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
	WHERE `e`.`id` >= 'a4' AND `e`.`id` < 'a8'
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
	WHERE `e`.`id` >= 'a8' AND `e`.`id` < 'ac'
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
	WHERE `e`.`id` >= 'ac' AND `e`.`id` < 'b0'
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
	WHERE `e`.`id` >= 'b0' AND `e`.`id` < 'b4'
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
	WHERE `e`.`id` >= 'b4' AND `e`.`id` < 'b8'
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
	WHERE `e`.`id` >= 'b8' AND `e`.`id` < 'bc'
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
	WHERE `e`.`id` >= 'bc' AND `e`.`id` < 'c0'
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
	WHERE `e`.`id` >= 'c0' AND `e`.`id` < 'c4'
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
	WHERE `e`.`id` >= 'c4' AND `e`.`id` < 'c8'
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
	WHERE `e`.`id` >= 'c8' AND `e`.`id` < 'cc'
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
	WHERE `e`.`id` >= 'cc' AND `e`.`id` < 'd0'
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
	WHERE `e`.`id` >= 'd0' AND `e`.`id` < 'd4'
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
	WHERE `e`.`id` >= 'd4' AND `e`.`id` < 'd8'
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
	WHERE `e`.`id` >= 'd8' AND `e`.`id` < 'dc'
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
	WHERE `e`.`id` >= 'dc' AND `e`.`id` < 'e0'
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
	WHERE `e`.`id` >= 'e0' AND `e`.`id` < 'e4'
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
	WHERE `e`.`id` >= 'e4' AND `e`.`id` < 'e8'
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
	WHERE `e`.`id` >= 'e8' AND `e`.`id` < 'ec'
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
	WHERE `e`.`id` >= 'ec' AND `e`.`id` < 'f0'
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
	WHERE `e`.`id` >= 'f0' AND `e`.`id` < 'f4'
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
	WHERE `e`.`id` >= 'f4' AND `e`.`id` < 'f8'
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
	WHERE `e`.`id` >= 'f8' AND `e`.`id` < 'fc'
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
	WHERE `e`.`id` >= 'fc'
);
