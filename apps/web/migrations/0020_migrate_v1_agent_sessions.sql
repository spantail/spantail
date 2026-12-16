-- Carries V1 agent sessions over to the V2 shape (docs/data-model.md, Migration
-- from V1). The V1 tables are read, never changed: they stay as a frozen copy
-- until the remaining V1 readers move to agent_sessions. A migrated session
-- keeps its V1 id, so work_entry_agent_entries rows still name it.
--
-- D1 bounds each statement (30 seconds, and a statement may not change
-- hundreds of thousands of rows), so every bulk statement is repeated over
-- consecutive ranges of the V1 session id. The ranges cover every id, and each
-- statement stays small however many sessions and model calls an instance has.
--
-- It runs in four migrations, 0019 to 0022, each under D1's 100 KB limit
-- on one statement batch: sessions and their references here, the model calls
-- in 0020 and 0021, and the tokens per model in 0022.
-- `pnpm db:check-v1-migration` compares the two sides after they have run.

-- Sessions. The agent is Claude Code (V1 registered no other kind), the
-- destination the workspace the V1 client named, and bot, AI provider
-- account, title and agent time stay unknown. V1 active time includes human
-- time, so it is not agent time; costUsd and the description are dropped. A
-- session id one user sent through two agents keeps its id on the earliest
-- row; the others are told apart by their V1 id.
INSERT INTO `agent_sessions` (
	`id`, `user_id`, `ingest_token_id`, `agent`, `external_session_id`,
	`workspace_id`, `project_id`, `destination_source`, `claimed_bot_name`,
	`repository_url`, `title`, `branches`, `refs`, `provider_account`, `usage`,
	`agent_time_ms`, `started_at`, `ended_at`, `created_at`, `updated_at`
)
SELECT
	`id`, `owner_user_id`, NULL, 'claude_code',
	CASE WHEN `dup` = 1 THEN `session_id` ELSE `session_id` || '~v1:' || `id` END,
	`workspace_id`, `project_id`, 'explicit', NULL,
	trim(json_extract(`context`, '$.repositories[0]')), NULL,
	CASE WHEN json_type(`context`, '$.branches') = 'array'
		AND json_array_length(`context`, '$.branches') > 0
		THEN json_extract(`context`, '$.branches') END,
	CASE WHEN json_type(`context`, '$.refs') = 'array'
		AND json_array_length(`context`, '$.refs') > 0
		THEN json_extract(`context`, '$.refs') END,
	NULL, NULL, NULL,
	`started_at`,
	-- A summary-path session may have no end; its wall-clock span gives one.
	coalesce(`ended_at`, `started_at` + `duration_minutes` * 60000),
	`created_at`, `updated_at`
FROM (
	SELECT *, row_number() OVER (
		PARTITION BY `owner_user_id`, `session_id` ORDER BY `started_at`, `id`
	) AS `dup`
	FROM `agent_entries`
)
WHERE `id` < '1';
--> statement-breakpoint
INSERT INTO `agent_sessions` (
	`id`, `user_id`, `ingest_token_id`, `agent`, `external_session_id`,
	`workspace_id`, `project_id`, `destination_source`, `claimed_bot_name`,
	`repository_url`, `title`, `branches`, `refs`, `provider_account`, `usage`,
	`agent_time_ms`, `started_at`, `ended_at`, `created_at`, `updated_at`
)
SELECT
	`id`, `owner_user_id`, NULL, 'claude_code',
	CASE WHEN `dup` = 1 THEN `session_id` ELSE `session_id` || '~v1:' || `id` END,
	`workspace_id`, `project_id`, 'explicit', NULL,
	trim(json_extract(`context`, '$.repositories[0]')), NULL,
	CASE WHEN json_type(`context`, '$.branches') = 'array'
		AND json_array_length(`context`, '$.branches') > 0
		THEN json_extract(`context`, '$.branches') END,
	CASE WHEN json_type(`context`, '$.refs') = 'array'
		AND json_array_length(`context`, '$.refs') > 0
		THEN json_extract(`context`, '$.refs') END,
	NULL, NULL, NULL,
	`started_at`,
	-- A summary-path session may have no end; its wall-clock span gives one.
	coalesce(`ended_at`, `started_at` + `duration_minutes` * 60000),
	`created_at`, `updated_at`
FROM (
	SELECT *, row_number() OVER (
		PARTITION BY `owner_user_id`, `session_id` ORDER BY `started_at`, `id`
	) AS `dup`
	FROM `agent_entries`
)
WHERE `id` >= '1' AND `id` < '2';
--> statement-breakpoint
INSERT INTO `agent_sessions` (
	`id`, `user_id`, `ingest_token_id`, `agent`, `external_session_id`,
	`workspace_id`, `project_id`, `destination_source`, `claimed_bot_name`,
	`repository_url`, `title`, `branches`, `refs`, `provider_account`, `usage`,
	`agent_time_ms`, `started_at`, `ended_at`, `created_at`, `updated_at`
)
SELECT
	`id`, `owner_user_id`, NULL, 'claude_code',
	CASE WHEN `dup` = 1 THEN `session_id` ELSE `session_id` || '~v1:' || `id` END,
	`workspace_id`, `project_id`, 'explicit', NULL,
	trim(json_extract(`context`, '$.repositories[0]')), NULL,
	CASE WHEN json_type(`context`, '$.branches') = 'array'
		AND json_array_length(`context`, '$.branches') > 0
		THEN json_extract(`context`, '$.branches') END,
	CASE WHEN json_type(`context`, '$.refs') = 'array'
		AND json_array_length(`context`, '$.refs') > 0
		THEN json_extract(`context`, '$.refs') END,
	NULL, NULL, NULL,
	`started_at`,
	-- A summary-path session may have no end; its wall-clock span gives one.
	coalesce(`ended_at`, `started_at` + `duration_minutes` * 60000),
	`created_at`, `updated_at`
FROM (
	SELECT *, row_number() OVER (
		PARTITION BY `owner_user_id`, `session_id` ORDER BY `started_at`, `id`
	) AS `dup`
	FROM `agent_entries`
)
WHERE `id` >= '2' AND `id` < '3';
--> statement-breakpoint
INSERT INTO `agent_sessions` (
	`id`, `user_id`, `ingest_token_id`, `agent`, `external_session_id`,
	`workspace_id`, `project_id`, `destination_source`, `claimed_bot_name`,
	`repository_url`, `title`, `branches`, `refs`, `provider_account`, `usage`,
	`agent_time_ms`, `started_at`, `ended_at`, `created_at`, `updated_at`
)
SELECT
	`id`, `owner_user_id`, NULL, 'claude_code',
	CASE WHEN `dup` = 1 THEN `session_id` ELSE `session_id` || '~v1:' || `id` END,
	`workspace_id`, `project_id`, 'explicit', NULL,
	trim(json_extract(`context`, '$.repositories[0]')), NULL,
	CASE WHEN json_type(`context`, '$.branches') = 'array'
		AND json_array_length(`context`, '$.branches') > 0
		THEN json_extract(`context`, '$.branches') END,
	CASE WHEN json_type(`context`, '$.refs') = 'array'
		AND json_array_length(`context`, '$.refs') > 0
		THEN json_extract(`context`, '$.refs') END,
	NULL, NULL, NULL,
	`started_at`,
	-- A summary-path session may have no end; its wall-clock span gives one.
	coalesce(`ended_at`, `started_at` + `duration_minutes` * 60000),
	`created_at`, `updated_at`
FROM (
	SELECT *, row_number() OVER (
		PARTITION BY `owner_user_id`, `session_id` ORDER BY `started_at`, `id`
	) AS `dup`
	FROM `agent_entries`
)
WHERE `id` >= '3' AND `id` < '4';
--> statement-breakpoint
INSERT INTO `agent_sessions` (
	`id`, `user_id`, `ingest_token_id`, `agent`, `external_session_id`,
	`workspace_id`, `project_id`, `destination_source`, `claimed_bot_name`,
	`repository_url`, `title`, `branches`, `refs`, `provider_account`, `usage`,
	`agent_time_ms`, `started_at`, `ended_at`, `created_at`, `updated_at`
)
SELECT
	`id`, `owner_user_id`, NULL, 'claude_code',
	CASE WHEN `dup` = 1 THEN `session_id` ELSE `session_id` || '~v1:' || `id` END,
	`workspace_id`, `project_id`, 'explicit', NULL,
	trim(json_extract(`context`, '$.repositories[0]')), NULL,
	CASE WHEN json_type(`context`, '$.branches') = 'array'
		AND json_array_length(`context`, '$.branches') > 0
		THEN json_extract(`context`, '$.branches') END,
	CASE WHEN json_type(`context`, '$.refs') = 'array'
		AND json_array_length(`context`, '$.refs') > 0
		THEN json_extract(`context`, '$.refs') END,
	NULL, NULL, NULL,
	`started_at`,
	-- A summary-path session may have no end; its wall-clock span gives one.
	coalesce(`ended_at`, `started_at` + `duration_minutes` * 60000),
	`created_at`, `updated_at`
FROM (
	SELECT *, row_number() OVER (
		PARTITION BY `owner_user_id`, `session_id` ORDER BY `started_at`, `id`
	) AS `dup`
	FROM `agent_entries`
)
WHERE `id` >= '4' AND `id` < '5';
--> statement-breakpoint
INSERT INTO `agent_sessions` (
	`id`, `user_id`, `ingest_token_id`, `agent`, `external_session_id`,
	`workspace_id`, `project_id`, `destination_source`, `claimed_bot_name`,
	`repository_url`, `title`, `branches`, `refs`, `provider_account`, `usage`,
	`agent_time_ms`, `started_at`, `ended_at`, `created_at`, `updated_at`
)
SELECT
	`id`, `owner_user_id`, NULL, 'claude_code',
	CASE WHEN `dup` = 1 THEN `session_id` ELSE `session_id` || '~v1:' || `id` END,
	`workspace_id`, `project_id`, 'explicit', NULL,
	trim(json_extract(`context`, '$.repositories[0]')), NULL,
	CASE WHEN json_type(`context`, '$.branches') = 'array'
		AND json_array_length(`context`, '$.branches') > 0
		THEN json_extract(`context`, '$.branches') END,
	CASE WHEN json_type(`context`, '$.refs') = 'array'
		AND json_array_length(`context`, '$.refs') > 0
		THEN json_extract(`context`, '$.refs') END,
	NULL, NULL, NULL,
	`started_at`,
	-- A summary-path session may have no end; its wall-clock span gives one.
	coalesce(`ended_at`, `started_at` + `duration_minutes` * 60000),
	`created_at`, `updated_at`
FROM (
	SELECT *, row_number() OVER (
		PARTITION BY `owner_user_id`, `session_id` ORDER BY `started_at`, `id`
	) AS `dup`
	FROM `agent_entries`
)
WHERE `id` >= '5' AND `id` < '6';
--> statement-breakpoint
INSERT INTO `agent_sessions` (
	`id`, `user_id`, `ingest_token_id`, `agent`, `external_session_id`,
	`workspace_id`, `project_id`, `destination_source`, `claimed_bot_name`,
	`repository_url`, `title`, `branches`, `refs`, `provider_account`, `usage`,
	`agent_time_ms`, `started_at`, `ended_at`, `created_at`, `updated_at`
)
SELECT
	`id`, `owner_user_id`, NULL, 'claude_code',
	CASE WHEN `dup` = 1 THEN `session_id` ELSE `session_id` || '~v1:' || `id` END,
	`workspace_id`, `project_id`, 'explicit', NULL,
	trim(json_extract(`context`, '$.repositories[0]')), NULL,
	CASE WHEN json_type(`context`, '$.branches') = 'array'
		AND json_array_length(`context`, '$.branches') > 0
		THEN json_extract(`context`, '$.branches') END,
	CASE WHEN json_type(`context`, '$.refs') = 'array'
		AND json_array_length(`context`, '$.refs') > 0
		THEN json_extract(`context`, '$.refs') END,
	NULL, NULL, NULL,
	`started_at`,
	-- A summary-path session may have no end; its wall-clock span gives one.
	coalesce(`ended_at`, `started_at` + `duration_minutes` * 60000),
	`created_at`, `updated_at`
FROM (
	SELECT *, row_number() OVER (
		PARTITION BY `owner_user_id`, `session_id` ORDER BY `started_at`, `id`
	) AS `dup`
	FROM `agent_entries`
)
WHERE `id` >= '6' AND `id` < '7';
--> statement-breakpoint
INSERT INTO `agent_sessions` (
	`id`, `user_id`, `ingest_token_id`, `agent`, `external_session_id`,
	`workspace_id`, `project_id`, `destination_source`, `claimed_bot_name`,
	`repository_url`, `title`, `branches`, `refs`, `provider_account`, `usage`,
	`agent_time_ms`, `started_at`, `ended_at`, `created_at`, `updated_at`
)
SELECT
	`id`, `owner_user_id`, NULL, 'claude_code',
	CASE WHEN `dup` = 1 THEN `session_id` ELSE `session_id` || '~v1:' || `id` END,
	`workspace_id`, `project_id`, 'explicit', NULL,
	trim(json_extract(`context`, '$.repositories[0]')), NULL,
	CASE WHEN json_type(`context`, '$.branches') = 'array'
		AND json_array_length(`context`, '$.branches') > 0
		THEN json_extract(`context`, '$.branches') END,
	CASE WHEN json_type(`context`, '$.refs') = 'array'
		AND json_array_length(`context`, '$.refs') > 0
		THEN json_extract(`context`, '$.refs') END,
	NULL, NULL, NULL,
	`started_at`,
	-- A summary-path session may have no end; its wall-clock span gives one.
	coalesce(`ended_at`, `started_at` + `duration_minutes` * 60000),
	`created_at`, `updated_at`
FROM (
	SELECT *, row_number() OVER (
		PARTITION BY `owner_user_id`, `session_id` ORDER BY `started_at`, `id`
	) AS `dup`
	FROM `agent_entries`
)
WHERE `id` >= '7' AND `id` < '8';
--> statement-breakpoint
INSERT INTO `agent_sessions` (
	`id`, `user_id`, `ingest_token_id`, `agent`, `external_session_id`,
	`workspace_id`, `project_id`, `destination_source`, `claimed_bot_name`,
	`repository_url`, `title`, `branches`, `refs`, `provider_account`, `usage`,
	`agent_time_ms`, `started_at`, `ended_at`, `created_at`, `updated_at`
)
SELECT
	`id`, `owner_user_id`, NULL, 'claude_code',
	CASE WHEN `dup` = 1 THEN `session_id` ELSE `session_id` || '~v1:' || `id` END,
	`workspace_id`, `project_id`, 'explicit', NULL,
	trim(json_extract(`context`, '$.repositories[0]')), NULL,
	CASE WHEN json_type(`context`, '$.branches') = 'array'
		AND json_array_length(`context`, '$.branches') > 0
		THEN json_extract(`context`, '$.branches') END,
	CASE WHEN json_type(`context`, '$.refs') = 'array'
		AND json_array_length(`context`, '$.refs') > 0
		THEN json_extract(`context`, '$.refs') END,
	NULL, NULL, NULL,
	`started_at`,
	-- A summary-path session may have no end; its wall-clock span gives one.
	coalesce(`ended_at`, `started_at` + `duration_minutes` * 60000),
	`created_at`, `updated_at`
FROM (
	SELECT *, row_number() OVER (
		PARTITION BY `owner_user_id`, `session_id` ORDER BY `started_at`, `id`
	) AS `dup`
	FROM `agent_entries`
)
WHERE `id` >= '8' AND `id` < '9';
--> statement-breakpoint
INSERT INTO `agent_sessions` (
	`id`, `user_id`, `ingest_token_id`, `agent`, `external_session_id`,
	`workspace_id`, `project_id`, `destination_source`, `claimed_bot_name`,
	`repository_url`, `title`, `branches`, `refs`, `provider_account`, `usage`,
	`agent_time_ms`, `started_at`, `ended_at`, `created_at`, `updated_at`
)
SELECT
	`id`, `owner_user_id`, NULL, 'claude_code',
	CASE WHEN `dup` = 1 THEN `session_id` ELSE `session_id` || '~v1:' || `id` END,
	`workspace_id`, `project_id`, 'explicit', NULL,
	trim(json_extract(`context`, '$.repositories[0]')), NULL,
	CASE WHEN json_type(`context`, '$.branches') = 'array'
		AND json_array_length(`context`, '$.branches') > 0
		THEN json_extract(`context`, '$.branches') END,
	CASE WHEN json_type(`context`, '$.refs') = 'array'
		AND json_array_length(`context`, '$.refs') > 0
		THEN json_extract(`context`, '$.refs') END,
	NULL, NULL, NULL,
	`started_at`,
	-- A summary-path session may have no end; its wall-clock span gives one.
	coalesce(`ended_at`, `started_at` + `duration_minutes` * 60000),
	`created_at`, `updated_at`
FROM (
	SELECT *, row_number() OVER (
		PARTITION BY `owner_user_id`, `session_id` ORDER BY `started_at`, `id`
	) AS `dup`
	FROM `agent_entries`
)
WHERE `id` >= '9' AND `id` < 'a';
--> statement-breakpoint
INSERT INTO `agent_sessions` (
	`id`, `user_id`, `ingest_token_id`, `agent`, `external_session_id`,
	`workspace_id`, `project_id`, `destination_source`, `claimed_bot_name`,
	`repository_url`, `title`, `branches`, `refs`, `provider_account`, `usage`,
	`agent_time_ms`, `started_at`, `ended_at`, `created_at`, `updated_at`
)
SELECT
	`id`, `owner_user_id`, NULL, 'claude_code',
	CASE WHEN `dup` = 1 THEN `session_id` ELSE `session_id` || '~v1:' || `id` END,
	`workspace_id`, `project_id`, 'explicit', NULL,
	trim(json_extract(`context`, '$.repositories[0]')), NULL,
	CASE WHEN json_type(`context`, '$.branches') = 'array'
		AND json_array_length(`context`, '$.branches') > 0
		THEN json_extract(`context`, '$.branches') END,
	CASE WHEN json_type(`context`, '$.refs') = 'array'
		AND json_array_length(`context`, '$.refs') > 0
		THEN json_extract(`context`, '$.refs') END,
	NULL, NULL, NULL,
	`started_at`,
	-- A summary-path session may have no end; its wall-clock span gives one.
	coalesce(`ended_at`, `started_at` + `duration_minutes` * 60000),
	`created_at`, `updated_at`
FROM (
	SELECT *, row_number() OVER (
		PARTITION BY `owner_user_id`, `session_id` ORDER BY `started_at`, `id`
	) AS `dup`
	FROM `agent_entries`
)
WHERE `id` >= 'a' AND `id` < 'b';
--> statement-breakpoint
INSERT INTO `agent_sessions` (
	`id`, `user_id`, `ingest_token_id`, `agent`, `external_session_id`,
	`workspace_id`, `project_id`, `destination_source`, `claimed_bot_name`,
	`repository_url`, `title`, `branches`, `refs`, `provider_account`, `usage`,
	`agent_time_ms`, `started_at`, `ended_at`, `created_at`, `updated_at`
)
SELECT
	`id`, `owner_user_id`, NULL, 'claude_code',
	CASE WHEN `dup` = 1 THEN `session_id` ELSE `session_id` || '~v1:' || `id` END,
	`workspace_id`, `project_id`, 'explicit', NULL,
	trim(json_extract(`context`, '$.repositories[0]')), NULL,
	CASE WHEN json_type(`context`, '$.branches') = 'array'
		AND json_array_length(`context`, '$.branches') > 0
		THEN json_extract(`context`, '$.branches') END,
	CASE WHEN json_type(`context`, '$.refs') = 'array'
		AND json_array_length(`context`, '$.refs') > 0
		THEN json_extract(`context`, '$.refs') END,
	NULL, NULL, NULL,
	`started_at`,
	-- A summary-path session may have no end; its wall-clock span gives one.
	coalesce(`ended_at`, `started_at` + `duration_minutes` * 60000),
	`created_at`, `updated_at`
FROM (
	SELECT *, row_number() OVER (
		PARTITION BY `owner_user_id`, `session_id` ORDER BY `started_at`, `id`
	) AS `dup`
	FROM `agent_entries`
)
WHERE `id` >= 'b' AND `id` < 'c';
--> statement-breakpoint
INSERT INTO `agent_sessions` (
	`id`, `user_id`, `ingest_token_id`, `agent`, `external_session_id`,
	`workspace_id`, `project_id`, `destination_source`, `claimed_bot_name`,
	`repository_url`, `title`, `branches`, `refs`, `provider_account`, `usage`,
	`agent_time_ms`, `started_at`, `ended_at`, `created_at`, `updated_at`
)
SELECT
	`id`, `owner_user_id`, NULL, 'claude_code',
	CASE WHEN `dup` = 1 THEN `session_id` ELSE `session_id` || '~v1:' || `id` END,
	`workspace_id`, `project_id`, 'explicit', NULL,
	trim(json_extract(`context`, '$.repositories[0]')), NULL,
	CASE WHEN json_type(`context`, '$.branches') = 'array'
		AND json_array_length(`context`, '$.branches') > 0
		THEN json_extract(`context`, '$.branches') END,
	CASE WHEN json_type(`context`, '$.refs') = 'array'
		AND json_array_length(`context`, '$.refs') > 0
		THEN json_extract(`context`, '$.refs') END,
	NULL, NULL, NULL,
	`started_at`,
	-- A summary-path session may have no end; its wall-clock span gives one.
	coalesce(`ended_at`, `started_at` + `duration_minutes` * 60000),
	`created_at`, `updated_at`
FROM (
	SELECT *, row_number() OVER (
		PARTITION BY `owner_user_id`, `session_id` ORDER BY `started_at`, `id`
	) AS `dup`
	FROM `agent_entries`
)
WHERE `id` >= 'c' AND `id` < 'd';
--> statement-breakpoint
INSERT INTO `agent_sessions` (
	`id`, `user_id`, `ingest_token_id`, `agent`, `external_session_id`,
	`workspace_id`, `project_id`, `destination_source`, `claimed_bot_name`,
	`repository_url`, `title`, `branches`, `refs`, `provider_account`, `usage`,
	`agent_time_ms`, `started_at`, `ended_at`, `created_at`, `updated_at`
)
SELECT
	`id`, `owner_user_id`, NULL, 'claude_code',
	CASE WHEN `dup` = 1 THEN `session_id` ELSE `session_id` || '~v1:' || `id` END,
	`workspace_id`, `project_id`, 'explicit', NULL,
	trim(json_extract(`context`, '$.repositories[0]')), NULL,
	CASE WHEN json_type(`context`, '$.branches') = 'array'
		AND json_array_length(`context`, '$.branches') > 0
		THEN json_extract(`context`, '$.branches') END,
	CASE WHEN json_type(`context`, '$.refs') = 'array'
		AND json_array_length(`context`, '$.refs') > 0
		THEN json_extract(`context`, '$.refs') END,
	NULL, NULL, NULL,
	`started_at`,
	-- A summary-path session may have no end; its wall-clock span gives one.
	coalesce(`ended_at`, `started_at` + `duration_minutes` * 60000),
	`created_at`, `updated_at`
FROM (
	SELECT *, row_number() OVER (
		PARTITION BY `owner_user_id`, `session_id` ORDER BY `started_at`, `id`
	) AS `dup`
	FROM `agent_entries`
)
WHERE `id` >= 'd' AND `id` < 'e';
--> statement-breakpoint
INSERT INTO `agent_sessions` (
	`id`, `user_id`, `ingest_token_id`, `agent`, `external_session_id`,
	`workspace_id`, `project_id`, `destination_source`, `claimed_bot_name`,
	`repository_url`, `title`, `branches`, `refs`, `provider_account`, `usage`,
	`agent_time_ms`, `started_at`, `ended_at`, `created_at`, `updated_at`
)
SELECT
	`id`, `owner_user_id`, NULL, 'claude_code',
	CASE WHEN `dup` = 1 THEN `session_id` ELSE `session_id` || '~v1:' || `id` END,
	`workspace_id`, `project_id`, 'explicit', NULL,
	trim(json_extract(`context`, '$.repositories[0]')), NULL,
	CASE WHEN json_type(`context`, '$.branches') = 'array'
		AND json_array_length(`context`, '$.branches') > 0
		THEN json_extract(`context`, '$.branches') END,
	CASE WHEN json_type(`context`, '$.refs') = 'array'
		AND json_array_length(`context`, '$.refs') > 0
		THEN json_extract(`context`, '$.refs') END,
	NULL, NULL, NULL,
	`started_at`,
	-- A summary-path session may have no end; its wall-clock span gives one.
	coalesce(`ended_at`, `started_at` + `duration_minutes` * 60000),
	`created_at`, `updated_at`
FROM (
	SELECT *, row_number() OVER (
		PARTITION BY `owner_user_id`, `session_id` ORDER BY `started_at`, `id`
	) AS `dup`
	FROM `agent_entries`
)
WHERE `id` >= 'e' AND `id` < 'f';
--> statement-breakpoint
INSERT INTO `agent_sessions` (
	`id`, `user_id`, `ingest_token_id`, `agent`, `external_session_id`,
	`workspace_id`, `project_id`, `destination_source`, `claimed_bot_name`,
	`repository_url`, `title`, `branches`, `refs`, `provider_account`, `usage`,
	`agent_time_ms`, `started_at`, `ended_at`, `created_at`, `updated_at`
)
SELECT
	`id`, `owner_user_id`, NULL, 'claude_code',
	CASE WHEN `dup` = 1 THEN `session_id` ELSE `session_id` || '~v1:' || `id` END,
	`workspace_id`, `project_id`, 'explicit', NULL,
	trim(json_extract(`context`, '$.repositories[0]')), NULL,
	CASE WHEN json_type(`context`, '$.branches') = 'array'
		AND json_array_length(`context`, '$.branches') > 0
		THEN json_extract(`context`, '$.branches') END,
	CASE WHEN json_type(`context`, '$.refs') = 'array'
		AND json_array_length(`context`, '$.refs') > 0
		THEN json_extract(`context`, '$.refs') END,
	NULL, NULL, NULL,
	`started_at`,
	-- A summary-path session may have no end; its wall-clock span gives one.
	coalesce(`ended_at`, `started_at` + `duration_minutes` * 60000),
	`created_at`, `updated_at`
FROM (
	SELECT *, row_number() OVER (
		PARTITION BY `owner_user_id`, `session_id` ORDER BY `started_at`, `id`
	) AS `dup`
	FROM `agent_entries`
)
WHERE `id` >= 'f';
--> statement-breakpoint
-- The repository reference is normalized like a newly reported one
-- (normalizeRepositoryUrl in packages/core/src/github/repo.ts): an scp-like or
-- ssh remote becomes https, userinfo, query and fragment are dropped, a
-- trailing slash and `.git` are dropped, the host is lowercased, and anything
-- that is not an http(s) URL with a path becomes null. Only the first V1
-- repository is kept: a V2 session has one.
UPDATE `agent_sessions` SET `repository_url` = CASE
	WHEN `repository_url` GLOB 'git@*:*' AND instr(substr(`repository_url`, 5, instr(`repository_url`, ':') - 5), '/') = 0
		THEN 'https://' || substr(`repository_url`, 5, instr(`repository_url`, ':') - 5) || '/' || substr(`repository_url`, instr(`repository_url`, ':') + 1)
	WHEN `repository_url` GLOB 'ssh://*'
		THEN 'https://' || CASE
			WHEN instr(substr(`repository_url`, 7), '@') > 0
				AND instr(substr(`repository_url`, 7), '@') < instr(substr(`repository_url`, 7) || '/', '/')
			THEN substr(`repository_url`, 7 + instr(substr(`repository_url`, 7), '@'))
			ELSE substr(`repository_url`, 7) END
	ELSE `repository_url` END
WHERE `ingest_token_id` IS NULL AND `id` IN (SELECT `id` FROM `agent_entries`)
	AND `repository_url` IS NOT NULL;
--> statement-breakpoint
UPDATE `agent_sessions` SET `repository_url` = NULL
WHERE `ingest_token_id` IS NULL AND `id` IN (SELECT `id` FROM `agent_entries`)
	AND NOT (`repository_url` GLOB 'http://*' OR `repository_url` GLOB 'https://*');
--> statement-breakpoint
-- Split into scheme and the rest, dropping the fragment, the query and userinfo.
UPDATE `agent_sessions` SET `repository_url` = (
	SELECT `scheme` || CASE
		WHEN instr(`rest`, '@') > 0 AND instr(`rest`, '@') < instr(`rest` || '/', '/')
		THEN substr(`rest`, instr(`rest`, '@') + 1) ELSE `rest` END
	FROM (
		SELECT
			substr(`u`, 1, instr(`u`, '://') + 2) AS `scheme`,
			substr(`u`, instr(`u`, '://') + 3) AS `rest`
		FROM (
			SELECT CASE WHEN instr(`v`, '?') > 0 THEN substr(`v`, 1, instr(`v`, '?') - 1) ELSE `v` END AS `u`
			FROM (
				SELECT CASE WHEN instr(`repository_url`, '#') > 0 THEN substr(`repository_url`, 1, instr(`repository_url`, '#') - 1) ELSE `repository_url` END AS `v`
			)
		)
	)
)
WHERE `ingest_token_id` IS NULL AND `id` IN (SELECT `id` FROM `agent_entries`)
	AND `repository_url` IS NOT NULL;
--> statement-breakpoint
-- Drop trailing slashes, then `.git`, then lowercase the host; no path → null.
UPDATE `agent_sessions` SET `repository_url` = (
	SELECT CASE
		WHEN instr(`rest`, '/') = 0 THEN NULL
		ELSE `scheme` || lower(substr(`rest`, 1, instr(`rest`, '/') - 1)) || substr(`rest`, instr(`rest`, '/'))
	END
	FROM (
		SELECT
			substr(`u`, 1, instr(`u`, '://') + 2) AS `scheme`,
			substr(`u`, instr(`u`, '://') + 3) AS `rest`
		FROM (
			SELECT CASE WHEN `t` GLOB '*.git' THEN substr(`t`, 1, length(`t`) - 4) ELSE `t` END AS `u`
			FROM (SELECT rtrim(`repository_url`, '/') AS `t`)
		)
	)
)
WHERE `ingest_token_id` IS NULL AND `id` IN (SELECT `id` FROM `agent_entries`)
	AND `repository_url` IS NOT NULL;
