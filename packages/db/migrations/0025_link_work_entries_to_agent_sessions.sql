-- Repoints the links between work entries and agent sessions from V1's
-- agent_entries to V2's agent_sessions (docs/data-model.md, Domain: Agent
-- activity), and renames the session column to agent_session_id. A session
-- migrated from V1 kept its V1 id, so every link to it carries over as is.
--
-- SQLite cannot change a foreign key in place, so the link table is rebuilt.
-- It is a child table with no children of its own: dropping it cascades into
-- nothing, and work entries and sessions are never touched. On D1 the
-- statements run with foreign keys on, so only links whose session exists in
-- agent_sessions are copied — a link to a session its user has deleted since
-- the V1 migration would point nowhere, and its ON DELETE CASCADE would have
-- removed it anyway. `pnpm db:check-v1-migration` compares the link counts.
CREATE TABLE `__new_work_entry_agent_entries` (
	`work_entry_id` text NOT NULL,
	`agent_session_id` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	PRIMARY KEY(`work_entry_id`, `agent_session_id`),
	FOREIGN KEY (`work_entry_id`) REFERENCES `work_entries`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`agent_session_id`) REFERENCES `agent_sessions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_work_entry_agent_entries` (`work_entry_id`, `agent_session_id`, `created_at`)
SELECT `work_entry_id`, `agent_entry_id`, `created_at`
FROM `work_entry_agent_entries`
WHERE `agent_entry_id` IN (SELECT `id` FROM `agent_sessions`);
--> statement-breakpoint
DROP TABLE `work_entry_agent_entries`;
--> statement-breakpoint
ALTER TABLE `__new_work_entry_agent_entries` RENAME TO `work_entry_agent_entries`;
--> statement-breakpoint
CREATE INDEX `work_entry_agent_entries_agent_session_idx` ON `work_entry_agent_entries` (`agent_session_id`);
