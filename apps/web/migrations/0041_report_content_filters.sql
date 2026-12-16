ALTER TABLE `report_content` ADD `filters` text;--> statement-breakpoint
-- A report's current version was rendered with its current filters. Older
-- versions may have been broader, so they stay unknown (null): only a caller
-- with access to everything reaches them.
UPDATE `report_content` SET `filters` = (SELECT `filters` FROM `reports` WHERE `reports`.`id` = `report_content`.`report_id` AND `reports`.`version` = `report_content`.`version`);
