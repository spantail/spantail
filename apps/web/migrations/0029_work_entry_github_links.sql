-- The GitHub issues and pull requests a work entry carries (#323), several per
-- entry. A new table, so no parent is rebuilt. Every entry logged from GitHub
-- carries the issue it was logged against: those refs are copied over, so the
-- links hold one row per existing work_entry_github_refs row.
CREATE TABLE `work_entry_github_links` (
	`work_entry_id` text NOT NULL,
	`repo_full_name` text NOT NULL,
	`number` integer NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	PRIMARY KEY(`work_entry_id`, `repo_full_name`, `number`),
	FOREIGN KEY (`work_entry_id`) REFERENCES `work_entries`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `work_entry_github_links_item_idx` ON `work_entry_github_links` (`repo_full_name`,`number`);
--> statement-breakpoint
INSERT INTO `work_entry_github_links` (`work_entry_id`, `repo_full_name`, `number`, `created_at`)
SELECT `work_entry_id`, lower(`repo_full_name`), `issue_number`, `created_at`
FROM `work_entry_github_refs`;
