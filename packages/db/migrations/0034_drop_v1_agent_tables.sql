-- V1's agent tables (#346): every reader moved to the V2 tables, and nothing
-- writes them since V1 ingest stopped. No other table references them, so the
-- drops cascade nowhere; the children go before `agents`, which they reference.
-- The V1-to-V2 carry-over (0019-0025) must be checked before this runs.
DROP TABLE `agent_entries`;--> statement-breakpoint
DROP TABLE `agent_events`;--> statement-breakpoint
DROP TABLE `agents`;