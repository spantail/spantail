-- The projects' legacy shape marker (#312): the app shows a project's icon
-- instead, and V2's API drops the field. SQLite drops the column in place,
-- without rebuilding `projects`, so no row of it or of any table referencing
-- it is touched.
ALTER TABLE `projects` DROP COLUMN `symbol`;
