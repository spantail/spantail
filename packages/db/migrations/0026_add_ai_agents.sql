-- V2 agents (#321): one per (user, product, AI provider account). No table is
-- rebuilt: agent_sessions is the parent of agent_session_events,
-- agent_session_time_samples, and the work-entry links, and dropping it would
-- cascade to them (D1 runs migrations with foreign keys on). The column is
-- renamed and the agent reference added in place instead.
CREATE TABLE `ai_agents` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`product` text NOT NULL,
	`account_key` text NOT NULL,
	`name` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ai_agents_account_uq` ON `ai_agents` (`user_id`,`product`,`account_key`);
--> statement-breakpoint
-- The AI coding tool is the session's product (`agent` until now). The rename
-- carries the unique index along.
ALTER TABLE `agent_sessions` RENAME COLUMN `agent` TO `product`;
--> statement-breakpoint
ALTER TABLE `agent_sessions` ADD `agent_id` text REFERENCES ai_agents(id);
--> statement-breakpoint
CREATE INDEX `agent_sessions_agent_idx` ON `agent_sessions` (`agent_id`,`started_at`);
--> statement-breakpoint
-- Register an agent for every stored session, keyed as `aiAgentAccountKey` in
-- @spantail/core keys it: a seat by its account id, API-key use per product,
-- and the unknown-account agent for a session with no account facts — every session
-- carried over from V1 (migration 0020 left them none) goes to its user's
-- Claude Code unknown-account agent. A session without a user has no agent. The keys
-- are staged in a scratch table (dropped below) so they are computed once.
CREATE TABLE `_session_agent_keys` AS
	SELECT `id` AS `session_id`, `user_id`, `product`, `created_at`,
		CASE
			WHEN `product` = 'claude_code' THEN CASE
				WHEN json_extract(`provider_account`, '$.accountUuid') IS NOT NULL
					THEN 'seat:' || json_extract(`provider_account`, '$.accountUuid')
				WHEN EXISTS (
					SELECT 1 FROM json_each(`provider_account`) WHERE `key` <> 'plan'
				) THEN 'api_key'
				ELSE 'unknown'
			END
			ELSE CASE
				WHEN lower(coalesce(json_extract(`provider_account`, '$.authMode'), '')) LIKE '%api%'
					THEN 'api_key'
				WHEN json_extract(`provider_account`, '$.accountId') IS NOT NULL
					THEN 'seat:' || json_extract(`provider_account`, '$.accountId')
				ELSE 'unknown'
			END
		END AS `account_key`
	FROM `agent_sessions`
	WHERE `user_id` IS NOT NULL;
--> statement-breakpoint
-- Looked up once per session below; without it the backfill is quadratic.
CREATE UNIQUE INDEX `_session_agent_keys_session` ON `_session_agent_keys` (`session_id`);
--> statement-breakpoint
INSERT INTO `ai_agents` (`id`, `user_id`, `product`, `account_key`, `created_at`)
	SELECT
		lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' ||
			substr(hex(randomblob(2)), 2) || '-' ||
			substr('89ab', 1 + (abs(random()) % 4), 1) ||
			substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6))),
		`user_id`, `product`, `account_key`, min(`created_at`)
	FROM `_session_agent_keys`
	GROUP BY `user_id`, `product`, `account_key`;
--> statement-breakpoint
UPDATE `agent_sessions` SET `agent_id` = (
	SELECT a.`id` FROM `_session_agent_keys` k
	JOIN `ai_agents` a ON a.`user_id` = k.`user_id`
		AND a.`product` = k.`product` AND a.`account_key` = k.`account_key`
	WHERE k.`session_id` = `agent_sessions`.`id`
)
WHERE `user_id` IS NOT NULL;
--> statement-breakpoint
DROP TABLE `_session_agent_keys`;
