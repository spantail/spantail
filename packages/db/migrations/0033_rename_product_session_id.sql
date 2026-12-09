-- The id a product (Claude Code, Codex) gives a session is productSessionId
-- everywhere: rename its column in place. RENAME COLUMN rewrites only the
-- schema (no table rebuild, so nothing cascades); SQLite has no RENAME INDEX,
-- so the unique index is recreated under the matching name.
ALTER TABLE `agent_sessions` RENAME COLUMN `external_session_id` TO `product_session_id`;--> statement-breakpoint
DROP INDEX `agent_sessions_external_uq`;--> statement-breakpoint
CREATE UNIQUE INDEX `agent_sessions_product_session_uq` ON `agent_sessions` (`user_id`,`product`,`product_session_id`);
