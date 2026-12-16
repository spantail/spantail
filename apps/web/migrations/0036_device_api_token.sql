ALTER TABLE `user_ingest_tokens` ADD `api_token_hash` text;--> statement-breakpoint
CREATE UNIQUE INDEX `user_ingest_tokens_api_token_hash_unique` ON `user_ingest_tokens` (`api_token_hash`);