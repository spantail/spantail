-- Spantail's API moved to /api/v2 (main's V1 /api/v1 answers 410), so the
-- stored logo and icon URLs, which point at the API, move with it.
UPDATE `workspaces` SET `logo_url` = '/api/v2/' || substr(`logo_url`, 9) WHERE `logo_url` LIKE '/api/v1/%';
--> statement-breakpoint
UPDATE `projects` SET `icon_url` = '/api/v2/' || substr(`icon_url`, 9) WHERE `icon_url` LIKE '/api/v1/%';
