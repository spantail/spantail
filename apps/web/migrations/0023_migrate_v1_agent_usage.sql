-- V1 agent migration, step 4 of 4 (see 0019_migrate_v1_agent_sessions.sql).

-- Tokens per model: from the carried-over calls, exactly as V2 ingest
-- recomputes them, or, for a summary-path session without calls, from its V1
-- totals. A V1 total without any per-kind count has no V2 shape (V2 has no
-- total of its own), so such a session's tokens stay unknown rather than 0.
UPDATE `agent_sessions` SET `usage` = coalesce(
	(
		SELECT json_group_array(json_object(
			'model', `model`,
			'inputTokens', `input_tokens`,
			'outputTokens', `output_tokens`,
			'cacheReadTokens', `cache_read_tokens`,
			'cacheCreationTokens', `cache_creation_tokens`
		))
		FROM (
			SELECT `model`,
				sum(`input_tokens`) AS `input_tokens`,
				sum(`output_tokens`) AS `output_tokens`,
				sum(`cache_read_tokens`) AS `cache_read_tokens`,
				sum(`cache_creation_tokens`) AS `cache_creation_tokens`
			FROM `agent_session_events`
			WHERE `agent_session_id` = `agent_sessions`.`id`
			GROUP BY `model`
			ORDER BY `model`
		)
		HAVING count(*) > 0
	),
	(
		SELECT json_array(json_object(
			'model', coalesce(
				json_extract(`e`.`usage`, '$.model'),
				json_extract(`e`.`context`, '$.models[0]'),
				'unknown'
			),
			'inputTokens', coalesce(json_extract(`e`.`usage`, '$.inputTokens'), 0),
			'outputTokens', coalesce(json_extract(`e`.`usage`, '$.outputTokens'), 0),
			'cacheReadTokens', coalesce(json_extract(`e`.`usage`, '$.cacheReadTokens'), 0),
			'cacheCreationTokens', coalesce(json_extract(`e`.`usage`, '$.cacheCreationTokens'), 0)
		))
		FROM `agent_entries` `e`
		WHERE `e`.`id` = `agent_sessions`.`id` AND coalesce(
			json_extract(`e`.`usage`, '$.inputTokens'),
			json_extract(`e`.`usage`, '$.outputTokens'),
			json_extract(`e`.`usage`, '$.cacheReadTokens'),
			json_extract(`e`.`usage`, '$.cacheCreationTokens')
		) IS NOT NULL
	)
)
WHERE `ingest_token_id` IS NULL AND `id` IN (SELECT `id` FROM `agent_entries`)
	AND `id` < '1';
--> statement-breakpoint
UPDATE `agent_sessions` SET `usage` = coalesce(
	(
		SELECT json_group_array(json_object(
			'model', `model`,
			'inputTokens', `input_tokens`,
			'outputTokens', `output_tokens`,
			'cacheReadTokens', `cache_read_tokens`,
			'cacheCreationTokens', `cache_creation_tokens`
		))
		FROM (
			SELECT `model`,
				sum(`input_tokens`) AS `input_tokens`,
				sum(`output_tokens`) AS `output_tokens`,
				sum(`cache_read_tokens`) AS `cache_read_tokens`,
				sum(`cache_creation_tokens`) AS `cache_creation_tokens`
			FROM `agent_session_events`
			WHERE `agent_session_id` = `agent_sessions`.`id`
			GROUP BY `model`
			ORDER BY `model`
		)
		HAVING count(*) > 0
	),
	(
		SELECT json_array(json_object(
			'model', coalesce(
				json_extract(`e`.`usage`, '$.model'),
				json_extract(`e`.`context`, '$.models[0]'),
				'unknown'
			),
			'inputTokens', coalesce(json_extract(`e`.`usage`, '$.inputTokens'), 0),
			'outputTokens', coalesce(json_extract(`e`.`usage`, '$.outputTokens'), 0),
			'cacheReadTokens', coalesce(json_extract(`e`.`usage`, '$.cacheReadTokens'), 0),
			'cacheCreationTokens', coalesce(json_extract(`e`.`usage`, '$.cacheCreationTokens'), 0)
		))
		FROM `agent_entries` `e`
		WHERE `e`.`id` = `agent_sessions`.`id` AND coalesce(
			json_extract(`e`.`usage`, '$.inputTokens'),
			json_extract(`e`.`usage`, '$.outputTokens'),
			json_extract(`e`.`usage`, '$.cacheReadTokens'),
			json_extract(`e`.`usage`, '$.cacheCreationTokens')
		) IS NOT NULL
	)
)
WHERE `ingest_token_id` IS NULL AND `id` IN (SELECT `id` FROM `agent_entries`)
	AND `id` >= '1' AND `id` < '2';
--> statement-breakpoint
UPDATE `agent_sessions` SET `usage` = coalesce(
	(
		SELECT json_group_array(json_object(
			'model', `model`,
			'inputTokens', `input_tokens`,
			'outputTokens', `output_tokens`,
			'cacheReadTokens', `cache_read_tokens`,
			'cacheCreationTokens', `cache_creation_tokens`
		))
		FROM (
			SELECT `model`,
				sum(`input_tokens`) AS `input_tokens`,
				sum(`output_tokens`) AS `output_tokens`,
				sum(`cache_read_tokens`) AS `cache_read_tokens`,
				sum(`cache_creation_tokens`) AS `cache_creation_tokens`
			FROM `agent_session_events`
			WHERE `agent_session_id` = `agent_sessions`.`id`
			GROUP BY `model`
			ORDER BY `model`
		)
		HAVING count(*) > 0
	),
	(
		SELECT json_array(json_object(
			'model', coalesce(
				json_extract(`e`.`usage`, '$.model'),
				json_extract(`e`.`context`, '$.models[0]'),
				'unknown'
			),
			'inputTokens', coalesce(json_extract(`e`.`usage`, '$.inputTokens'), 0),
			'outputTokens', coalesce(json_extract(`e`.`usage`, '$.outputTokens'), 0),
			'cacheReadTokens', coalesce(json_extract(`e`.`usage`, '$.cacheReadTokens'), 0),
			'cacheCreationTokens', coalesce(json_extract(`e`.`usage`, '$.cacheCreationTokens'), 0)
		))
		FROM `agent_entries` `e`
		WHERE `e`.`id` = `agent_sessions`.`id` AND coalesce(
			json_extract(`e`.`usage`, '$.inputTokens'),
			json_extract(`e`.`usage`, '$.outputTokens'),
			json_extract(`e`.`usage`, '$.cacheReadTokens'),
			json_extract(`e`.`usage`, '$.cacheCreationTokens')
		) IS NOT NULL
	)
)
WHERE `ingest_token_id` IS NULL AND `id` IN (SELECT `id` FROM `agent_entries`)
	AND `id` >= '2' AND `id` < '3';
--> statement-breakpoint
UPDATE `agent_sessions` SET `usage` = coalesce(
	(
		SELECT json_group_array(json_object(
			'model', `model`,
			'inputTokens', `input_tokens`,
			'outputTokens', `output_tokens`,
			'cacheReadTokens', `cache_read_tokens`,
			'cacheCreationTokens', `cache_creation_tokens`
		))
		FROM (
			SELECT `model`,
				sum(`input_tokens`) AS `input_tokens`,
				sum(`output_tokens`) AS `output_tokens`,
				sum(`cache_read_tokens`) AS `cache_read_tokens`,
				sum(`cache_creation_tokens`) AS `cache_creation_tokens`
			FROM `agent_session_events`
			WHERE `agent_session_id` = `agent_sessions`.`id`
			GROUP BY `model`
			ORDER BY `model`
		)
		HAVING count(*) > 0
	),
	(
		SELECT json_array(json_object(
			'model', coalesce(
				json_extract(`e`.`usage`, '$.model'),
				json_extract(`e`.`context`, '$.models[0]'),
				'unknown'
			),
			'inputTokens', coalesce(json_extract(`e`.`usage`, '$.inputTokens'), 0),
			'outputTokens', coalesce(json_extract(`e`.`usage`, '$.outputTokens'), 0),
			'cacheReadTokens', coalesce(json_extract(`e`.`usage`, '$.cacheReadTokens'), 0),
			'cacheCreationTokens', coalesce(json_extract(`e`.`usage`, '$.cacheCreationTokens'), 0)
		))
		FROM `agent_entries` `e`
		WHERE `e`.`id` = `agent_sessions`.`id` AND coalesce(
			json_extract(`e`.`usage`, '$.inputTokens'),
			json_extract(`e`.`usage`, '$.outputTokens'),
			json_extract(`e`.`usage`, '$.cacheReadTokens'),
			json_extract(`e`.`usage`, '$.cacheCreationTokens')
		) IS NOT NULL
	)
)
WHERE `ingest_token_id` IS NULL AND `id` IN (SELECT `id` FROM `agent_entries`)
	AND `id` >= '3' AND `id` < '4';
--> statement-breakpoint
UPDATE `agent_sessions` SET `usage` = coalesce(
	(
		SELECT json_group_array(json_object(
			'model', `model`,
			'inputTokens', `input_tokens`,
			'outputTokens', `output_tokens`,
			'cacheReadTokens', `cache_read_tokens`,
			'cacheCreationTokens', `cache_creation_tokens`
		))
		FROM (
			SELECT `model`,
				sum(`input_tokens`) AS `input_tokens`,
				sum(`output_tokens`) AS `output_tokens`,
				sum(`cache_read_tokens`) AS `cache_read_tokens`,
				sum(`cache_creation_tokens`) AS `cache_creation_tokens`
			FROM `agent_session_events`
			WHERE `agent_session_id` = `agent_sessions`.`id`
			GROUP BY `model`
			ORDER BY `model`
		)
		HAVING count(*) > 0
	),
	(
		SELECT json_array(json_object(
			'model', coalesce(
				json_extract(`e`.`usage`, '$.model'),
				json_extract(`e`.`context`, '$.models[0]'),
				'unknown'
			),
			'inputTokens', coalesce(json_extract(`e`.`usage`, '$.inputTokens'), 0),
			'outputTokens', coalesce(json_extract(`e`.`usage`, '$.outputTokens'), 0),
			'cacheReadTokens', coalesce(json_extract(`e`.`usage`, '$.cacheReadTokens'), 0),
			'cacheCreationTokens', coalesce(json_extract(`e`.`usage`, '$.cacheCreationTokens'), 0)
		))
		FROM `agent_entries` `e`
		WHERE `e`.`id` = `agent_sessions`.`id` AND coalesce(
			json_extract(`e`.`usage`, '$.inputTokens'),
			json_extract(`e`.`usage`, '$.outputTokens'),
			json_extract(`e`.`usage`, '$.cacheReadTokens'),
			json_extract(`e`.`usage`, '$.cacheCreationTokens')
		) IS NOT NULL
	)
)
WHERE `ingest_token_id` IS NULL AND `id` IN (SELECT `id` FROM `agent_entries`)
	AND `id` >= '4' AND `id` < '5';
--> statement-breakpoint
UPDATE `agent_sessions` SET `usage` = coalesce(
	(
		SELECT json_group_array(json_object(
			'model', `model`,
			'inputTokens', `input_tokens`,
			'outputTokens', `output_tokens`,
			'cacheReadTokens', `cache_read_tokens`,
			'cacheCreationTokens', `cache_creation_tokens`
		))
		FROM (
			SELECT `model`,
				sum(`input_tokens`) AS `input_tokens`,
				sum(`output_tokens`) AS `output_tokens`,
				sum(`cache_read_tokens`) AS `cache_read_tokens`,
				sum(`cache_creation_tokens`) AS `cache_creation_tokens`
			FROM `agent_session_events`
			WHERE `agent_session_id` = `agent_sessions`.`id`
			GROUP BY `model`
			ORDER BY `model`
		)
		HAVING count(*) > 0
	),
	(
		SELECT json_array(json_object(
			'model', coalesce(
				json_extract(`e`.`usage`, '$.model'),
				json_extract(`e`.`context`, '$.models[0]'),
				'unknown'
			),
			'inputTokens', coalesce(json_extract(`e`.`usage`, '$.inputTokens'), 0),
			'outputTokens', coalesce(json_extract(`e`.`usage`, '$.outputTokens'), 0),
			'cacheReadTokens', coalesce(json_extract(`e`.`usage`, '$.cacheReadTokens'), 0),
			'cacheCreationTokens', coalesce(json_extract(`e`.`usage`, '$.cacheCreationTokens'), 0)
		))
		FROM `agent_entries` `e`
		WHERE `e`.`id` = `agent_sessions`.`id` AND coalesce(
			json_extract(`e`.`usage`, '$.inputTokens'),
			json_extract(`e`.`usage`, '$.outputTokens'),
			json_extract(`e`.`usage`, '$.cacheReadTokens'),
			json_extract(`e`.`usage`, '$.cacheCreationTokens')
		) IS NOT NULL
	)
)
WHERE `ingest_token_id` IS NULL AND `id` IN (SELECT `id` FROM `agent_entries`)
	AND `id` >= '5' AND `id` < '6';
--> statement-breakpoint
UPDATE `agent_sessions` SET `usage` = coalesce(
	(
		SELECT json_group_array(json_object(
			'model', `model`,
			'inputTokens', `input_tokens`,
			'outputTokens', `output_tokens`,
			'cacheReadTokens', `cache_read_tokens`,
			'cacheCreationTokens', `cache_creation_tokens`
		))
		FROM (
			SELECT `model`,
				sum(`input_tokens`) AS `input_tokens`,
				sum(`output_tokens`) AS `output_tokens`,
				sum(`cache_read_tokens`) AS `cache_read_tokens`,
				sum(`cache_creation_tokens`) AS `cache_creation_tokens`
			FROM `agent_session_events`
			WHERE `agent_session_id` = `agent_sessions`.`id`
			GROUP BY `model`
			ORDER BY `model`
		)
		HAVING count(*) > 0
	),
	(
		SELECT json_array(json_object(
			'model', coalesce(
				json_extract(`e`.`usage`, '$.model'),
				json_extract(`e`.`context`, '$.models[0]'),
				'unknown'
			),
			'inputTokens', coalesce(json_extract(`e`.`usage`, '$.inputTokens'), 0),
			'outputTokens', coalesce(json_extract(`e`.`usage`, '$.outputTokens'), 0),
			'cacheReadTokens', coalesce(json_extract(`e`.`usage`, '$.cacheReadTokens'), 0),
			'cacheCreationTokens', coalesce(json_extract(`e`.`usage`, '$.cacheCreationTokens'), 0)
		))
		FROM `agent_entries` `e`
		WHERE `e`.`id` = `agent_sessions`.`id` AND coalesce(
			json_extract(`e`.`usage`, '$.inputTokens'),
			json_extract(`e`.`usage`, '$.outputTokens'),
			json_extract(`e`.`usage`, '$.cacheReadTokens'),
			json_extract(`e`.`usage`, '$.cacheCreationTokens')
		) IS NOT NULL
	)
)
WHERE `ingest_token_id` IS NULL AND `id` IN (SELECT `id` FROM `agent_entries`)
	AND `id` >= '6' AND `id` < '7';
--> statement-breakpoint
UPDATE `agent_sessions` SET `usage` = coalesce(
	(
		SELECT json_group_array(json_object(
			'model', `model`,
			'inputTokens', `input_tokens`,
			'outputTokens', `output_tokens`,
			'cacheReadTokens', `cache_read_tokens`,
			'cacheCreationTokens', `cache_creation_tokens`
		))
		FROM (
			SELECT `model`,
				sum(`input_tokens`) AS `input_tokens`,
				sum(`output_tokens`) AS `output_tokens`,
				sum(`cache_read_tokens`) AS `cache_read_tokens`,
				sum(`cache_creation_tokens`) AS `cache_creation_tokens`
			FROM `agent_session_events`
			WHERE `agent_session_id` = `agent_sessions`.`id`
			GROUP BY `model`
			ORDER BY `model`
		)
		HAVING count(*) > 0
	),
	(
		SELECT json_array(json_object(
			'model', coalesce(
				json_extract(`e`.`usage`, '$.model'),
				json_extract(`e`.`context`, '$.models[0]'),
				'unknown'
			),
			'inputTokens', coalesce(json_extract(`e`.`usage`, '$.inputTokens'), 0),
			'outputTokens', coalesce(json_extract(`e`.`usage`, '$.outputTokens'), 0),
			'cacheReadTokens', coalesce(json_extract(`e`.`usage`, '$.cacheReadTokens'), 0),
			'cacheCreationTokens', coalesce(json_extract(`e`.`usage`, '$.cacheCreationTokens'), 0)
		))
		FROM `agent_entries` `e`
		WHERE `e`.`id` = `agent_sessions`.`id` AND coalesce(
			json_extract(`e`.`usage`, '$.inputTokens'),
			json_extract(`e`.`usage`, '$.outputTokens'),
			json_extract(`e`.`usage`, '$.cacheReadTokens'),
			json_extract(`e`.`usage`, '$.cacheCreationTokens')
		) IS NOT NULL
	)
)
WHERE `ingest_token_id` IS NULL AND `id` IN (SELECT `id` FROM `agent_entries`)
	AND `id` >= '7' AND `id` < '8';
--> statement-breakpoint
UPDATE `agent_sessions` SET `usage` = coalesce(
	(
		SELECT json_group_array(json_object(
			'model', `model`,
			'inputTokens', `input_tokens`,
			'outputTokens', `output_tokens`,
			'cacheReadTokens', `cache_read_tokens`,
			'cacheCreationTokens', `cache_creation_tokens`
		))
		FROM (
			SELECT `model`,
				sum(`input_tokens`) AS `input_tokens`,
				sum(`output_tokens`) AS `output_tokens`,
				sum(`cache_read_tokens`) AS `cache_read_tokens`,
				sum(`cache_creation_tokens`) AS `cache_creation_tokens`
			FROM `agent_session_events`
			WHERE `agent_session_id` = `agent_sessions`.`id`
			GROUP BY `model`
			ORDER BY `model`
		)
		HAVING count(*) > 0
	),
	(
		SELECT json_array(json_object(
			'model', coalesce(
				json_extract(`e`.`usage`, '$.model'),
				json_extract(`e`.`context`, '$.models[0]'),
				'unknown'
			),
			'inputTokens', coalesce(json_extract(`e`.`usage`, '$.inputTokens'), 0),
			'outputTokens', coalesce(json_extract(`e`.`usage`, '$.outputTokens'), 0),
			'cacheReadTokens', coalesce(json_extract(`e`.`usage`, '$.cacheReadTokens'), 0),
			'cacheCreationTokens', coalesce(json_extract(`e`.`usage`, '$.cacheCreationTokens'), 0)
		))
		FROM `agent_entries` `e`
		WHERE `e`.`id` = `agent_sessions`.`id` AND coalesce(
			json_extract(`e`.`usage`, '$.inputTokens'),
			json_extract(`e`.`usage`, '$.outputTokens'),
			json_extract(`e`.`usage`, '$.cacheReadTokens'),
			json_extract(`e`.`usage`, '$.cacheCreationTokens')
		) IS NOT NULL
	)
)
WHERE `ingest_token_id` IS NULL AND `id` IN (SELECT `id` FROM `agent_entries`)
	AND `id` >= '8' AND `id` < '9';
--> statement-breakpoint
UPDATE `agent_sessions` SET `usage` = coalesce(
	(
		SELECT json_group_array(json_object(
			'model', `model`,
			'inputTokens', `input_tokens`,
			'outputTokens', `output_tokens`,
			'cacheReadTokens', `cache_read_tokens`,
			'cacheCreationTokens', `cache_creation_tokens`
		))
		FROM (
			SELECT `model`,
				sum(`input_tokens`) AS `input_tokens`,
				sum(`output_tokens`) AS `output_tokens`,
				sum(`cache_read_tokens`) AS `cache_read_tokens`,
				sum(`cache_creation_tokens`) AS `cache_creation_tokens`
			FROM `agent_session_events`
			WHERE `agent_session_id` = `agent_sessions`.`id`
			GROUP BY `model`
			ORDER BY `model`
		)
		HAVING count(*) > 0
	),
	(
		SELECT json_array(json_object(
			'model', coalesce(
				json_extract(`e`.`usage`, '$.model'),
				json_extract(`e`.`context`, '$.models[0]'),
				'unknown'
			),
			'inputTokens', coalesce(json_extract(`e`.`usage`, '$.inputTokens'), 0),
			'outputTokens', coalesce(json_extract(`e`.`usage`, '$.outputTokens'), 0),
			'cacheReadTokens', coalesce(json_extract(`e`.`usage`, '$.cacheReadTokens'), 0),
			'cacheCreationTokens', coalesce(json_extract(`e`.`usage`, '$.cacheCreationTokens'), 0)
		))
		FROM `agent_entries` `e`
		WHERE `e`.`id` = `agent_sessions`.`id` AND coalesce(
			json_extract(`e`.`usage`, '$.inputTokens'),
			json_extract(`e`.`usage`, '$.outputTokens'),
			json_extract(`e`.`usage`, '$.cacheReadTokens'),
			json_extract(`e`.`usage`, '$.cacheCreationTokens')
		) IS NOT NULL
	)
)
WHERE `ingest_token_id` IS NULL AND `id` IN (SELECT `id` FROM `agent_entries`)
	AND `id` >= '9' AND `id` < 'a';
--> statement-breakpoint
UPDATE `agent_sessions` SET `usage` = coalesce(
	(
		SELECT json_group_array(json_object(
			'model', `model`,
			'inputTokens', `input_tokens`,
			'outputTokens', `output_tokens`,
			'cacheReadTokens', `cache_read_tokens`,
			'cacheCreationTokens', `cache_creation_tokens`
		))
		FROM (
			SELECT `model`,
				sum(`input_tokens`) AS `input_tokens`,
				sum(`output_tokens`) AS `output_tokens`,
				sum(`cache_read_tokens`) AS `cache_read_tokens`,
				sum(`cache_creation_tokens`) AS `cache_creation_tokens`
			FROM `agent_session_events`
			WHERE `agent_session_id` = `agent_sessions`.`id`
			GROUP BY `model`
			ORDER BY `model`
		)
		HAVING count(*) > 0
	),
	(
		SELECT json_array(json_object(
			'model', coalesce(
				json_extract(`e`.`usage`, '$.model'),
				json_extract(`e`.`context`, '$.models[0]'),
				'unknown'
			),
			'inputTokens', coalesce(json_extract(`e`.`usage`, '$.inputTokens'), 0),
			'outputTokens', coalesce(json_extract(`e`.`usage`, '$.outputTokens'), 0),
			'cacheReadTokens', coalesce(json_extract(`e`.`usage`, '$.cacheReadTokens'), 0),
			'cacheCreationTokens', coalesce(json_extract(`e`.`usage`, '$.cacheCreationTokens'), 0)
		))
		FROM `agent_entries` `e`
		WHERE `e`.`id` = `agent_sessions`.`id` AND coalesce(
			json_extract(`e`.`usage`, '$.inputTokens'),
			json_extract(`e`.`usage`, '$.outputTokens'),
			json_extract(`e`.`usage`, '$.cacheReadTokens'),
			json_extract(`e`.`usage`, '$.cacheCreationTokens')
		) IS NOT NULL
	)
)
WHERE `ingest_token_id` IS NULL AND `id` IN (SELECT `id` FROM `agent_entries`)
	AND `id` >= 'a' AND `id` < 'b';
--> statement-breakpoint
UPDATE `agent_sessions` SET `usage` = coalesce(
	(
		SELECT json_group_array(json_object(
			'model', `model`,
			'inputTokens', `input_tokens`,
			'outputTokens', `output_tokens`,
			'cacheReadTokens', `cache_read_tokens`,
			'cacheCreationTokens', `cache_creation_tokens`
		))
		FROM (
			SELECT `model`,
				sum(`input_tokens`) AS `input_tokens`,
				sum(`output_tokens`) AS `output_tokens`,
				sum(`cache_read_tokens`) AS `cache_read_tokens`,
				sum(`cache_creation_tokens`) AS `cache_creation_tokens`
			FROM `agent_session_events`
			WHERE `agent_session_id` = `agent_sessions`.`id`
			GROUP BY `model`
			ORDER BY `model`
		)
		HAVING count(*) > 0
	),
	(
		SELECT json_array(json_object(
			'model', coalesce(
				json_extract(`e`.`usage`, '$.model'),
				json_extract(`e`.`context`, '$.models[0]'),
				'unknown'
			),
			'inputTokens', coalesce(json_extract(`e`.`usage`, '$.inputTokens'), 0),
			'outputTokens', coalesce(json_extract(`e`.`usage`, '$.outputTokens'), 0),
			'cacheReadTokens', coalesce(json_extract(`e`.`usage`, '$.cacheReadTokens'), 0),
			'cacheCreationTokens', coalesce(json_extract(`e`.`usage`, '$.cacheCreationTokens'), 0)
		))
		FROM `agent_entries` `e`
		WHERE `e`.`id` = `agent_sessions`.`id` AND coalesce(
			json_extract(`e`.`usage`, '$.inputTokens'),
			json_extract(`e`.`usage`, '$.outputTokens'),
			json_extract(`e`.`usage`, '$.cacheReadTokens'),
			json_extract(`e`.`usage`, '$.cacheCreationTokens')
		) IS NOT NULL
	)
)
WHERE `ingest_token_id` IS NULL AND `id` IN (SELECT `id` FROM `agent_entries`)
	AND `id` >= 'b' AND `id` < 'c';
--> statement-breakpoint
UPDATE `agent_sessions` SET `usage` = coalesce(
	(
		SELECT json_group_array(json_object(
			'model', `model`,
			'inputTokens', `input_tokens`,
			'outputTokens', `output_tokens`,
			'cacheReadTokens', `cache_read_tokens`,
			'cacheCreationTokens', `cache_creation_tokens`
		))
		FROM (
			SELECT `model`,
				sum(`input_tokens`) AS `input_tokens`,
				sum(`output_tokens`) AS `output_tokens`,
				sum(`cache_read_tokens`) AS `cache_read_tokens`,
				sum(`cache_creation_tokens`) AS `cache_creation_tokens`
			FROM `agent_session_events`
			WHERE `agent_session_id` = `agent_sessions`.`id`
			GROUP BY `model`
			ORDER BY `model`
		)
		HAVING count(*) > 0
	),
	(
		SELECT json_array(json_object(
			'model', coalesce(
				json_extract(`e`.`usage`, '$.model'),
				json_extract(`e`.`context`, '$.models[0]'),
				'unknown'
			),
			'inputTokens', coalesce(json_extract(`e`.`usage`, '$.inputTokens'), 0),
			'outputTokens', coalesce(json_extract(`e`.`usage`, '$.outputTokens'), 0),
			'cacheReadTokens', coalesce(json_extract(`e`.`usage`, '$.cacheReadTokens'), 0),
			'cacheCreationTokens', coalesce(json_extract(`e`.`usage`, '$.cacheCreationTokens'), 0)
		))
		FROM `agent_entries` `e`
		WHERE `e`.`id` = `agent_sessions`.`id` AND coalesce(
			json_extract(`e`.`usage`, '$.inputTokens'),
			json_extract(`e`.`usage`, '$.outputTokens'),
			json_extract(`e`.`usage`, '$.cacheReadTokens'),
			json_extract(`e`.`usage`, '$.cacheCreationTokens')
		) IS NOT NULL
	)
)
WHERE `ingest_token_id` IS NULL AND `id` IN (SELECT `id` FROM `agent_entries`)
	AND `id` >= 'c' AND `id` < 'd';
--> statement-breakpoint
UPDATE `agent_sessions` SET `usage` = coalesce(
	(
		SELECT json_group_array(json_object(
			'model', `model`,
			'inputTokens', `input_tokens`,
			'outputTokens', `output_tokens`,
			'cacheReadTokens', `cache_read_tokens`,
			'cacheCreationTokens', `cache_creation_tokens`
		))
		FROM (
			SELECT `model`,
				sum(`input_tokens`) AS `input_tokens`,
				sum(`output_tokens`) AS `output_tokens`,
				sum(`cache_read_tokens`) AS `cache_read_tokens`,
				sum(`cache_creation_tokens`) AS `cache_creation_tokens`
			FROM `agent_session_events`
			WHERE `agent_session_id` = `agent_sessions`.`id`
			GROUP BY `model`
			ORDER BY `model`
		)
		HAVING count(*) > 0
	),
	(
		SELECT json_array(json_object(
			'model', coalesce(
				json_extract(`e`.`usage`, '$.model'),
				json_extract(`e`.`context`, '$.models[0]'),
				'unknown'
			),
			'inputTokens', coalesce(json_extract(`e`.`usage`, '$.inputTokens'), 0),
			'outputTokens', coalesce(json_extract(`e`.`usage`, '$.outputTokens'), 0),
			'cacheReadTokens', coalesce(json_extract(`e`.`usage`, '$.cacheReadTokens'), 0),
			'cacheCreationTokens', coalesce(json_extract(`e`.`usage`, '$.cacheCreationTokens'), 0)
		))
		FROM `agent_entries` `e`
		WHERE `e`.`id` = `agent_sessions`.`id` AND coalesce(
			json_extract(`e`.`usage`, '$.inputTokens'),
			json_extract(`e`.`usage`, '$.outputTokens'),
			json_extract(`e`.`usage`, '$.cacheReadTokens'),
			json_extract(`e`.`usage`, '$.cacheCreationTokens')
		) IS NOT NULL
	)
)
WHERE `ingest_token_id` IS NULL AND `id` IN (SELECT `id` FROM `agent_entries`)
	AND `id` >= 'd' AND `id` < 'e';
--> statement-breakpoint
UPDATE `agent_sessions` SET `usage` = coalesce(
	(
		SELECT json_group_array(json_object(
			'model', `model`,
			'inputTokens', `input_tokens`,
			'outputTokens', `output_tokens`,
			'cacheReadTokens', `cache_read_tokens`,
			'cacheCreationTokens', `cache_creation_tokens`
		))
		FROM (
			SELECT `model`,
				sum(`input_tokens`) AS `input_tokens`,
				sum(`output_tokens`) AS `output_tokens`,
				sum(`cache_read_tokens`) AS `cache_read_tokens`,
				sum(`cache_creation_tokens`) AS `cache_creation_tokens`
			FROM `agent_session_events`
			WHERE `agent_session_id` = `agent_sessions`.`id`
			GROUP BY `model`
			ORDER BY `model`
		)
		HAVING count(*) > 0
	),
	(
		SELECT json_array(json_object(
			'model', coalesce(
				json_extract(`e`.`usage`, '$.model'),
				json_extract(`e`.`context`, '$.models[0]'),
				'unknown'
			),
			'inputTokens', coalesce(json_extract(`e`.`usage`, '$.inputTokens'), 0),
			'outputTokens', coalesce(json_extract(`e`.`usage`, '$.outputTokens'), 0),
			'cacheReadTokens', coalesce(json_extract(`e`.`usage`, '$.cacheReadTokens'), 0),
			'cacheCreationTokens', coalesce(json_extract(`e`.`usage`, '$.cacheCreationTokens'), 0)
		))
		FROM `agent_entries` `e`
		WHERE `e`.`id` = `agent_sessions`.`id` AND coalesce(
			json_extract(`e`.`usage`, '$.inputTokens'),
			json_extract(`e`.`usage`, '$.outputTokens'),
			json_extract(`e`.`usage`, '$.cacheReadTokens'),
			json_extract(`e`.`usage`, '$.cacheCreationTokens')
		) IS NOT NULL
	)
)
WHERE `ingest_token_id` IS NULL AND `id` IN (SELECT `id` FROM `agent_entries`)
	AND `id` >= 'e' AND `id` < 'f';
--> statement-breakpoint
UPDATE `agent_sessions` SET `usage` = coalesce(
	(
		SELECT json_group_array(json_object(
			'model', `model`,
			'inputTokens', `input_tokens`,
			'outputTokens', `output_tokens`,
			'cacheReadTokens', `cache_read_tokens`,
			'cacheCreationTokens', `cache_creation_tokens`
		))
		FROM (
			SELECT `model`,
				sum(`input_tokens`) AS `input_tokens`,
				sum(`output_tokens`) AS `output_tokens`,
				sum(`cache_read_tokens`) AS `cache_read_tokens`,
				sum(`cache_creation_tokens`) AS `cache_creation_tokens`
			FROM `agent_session_events`
			WHERE `agent_session_id` = `agent_sessions`.`id`
			GROUP BY `model`
			ORDER BY `model`
		)
		HAVING count(*) > 0
	),
	(
		SELECT json_array(json_object(
			'model', coalesce(
				json_extract(`e`.`usage`, '$.model'),
				json_extract(`e`.`context`, '$.models[0]'),
				'unknown'
			),
			'inputTokens', coalesce(json_extract(`e`.`usage`, '$.inputTokens'), 0),
			'outputTokens', coalesce(json_extract(`e`.`usage`, '$.outputTokens'), 0),
			'cacheReadTokens', coalesce(json_extract(`e`.`usage`, '$.cacheReadTokens'), 0),
			'cacheCreationTokens', coalesce(json_extract(`e`.`usage`, '$.cacheCreationTokens'), 0)
		))
		FROM `agent_entries` `e`
		WHERE `e`.`id` = `agent_sessions`.`id` AND coalesce(
			json_extract(`e`.`usage`, '$.inputTokens'),
			json_extract(`e`.`usage`, '$.outputTokens'),
			json_extract(`e`.`usage`, '$.cacheReadTokens'),
			json_extract(`e`.`usage`, '$.cacheCreationTokens')
		) IS NOT NULL
	)
)
WHERE `ingest_token_id` IS NULL AND `id` IN (SELECT `id` FROM `agent_entries`)
	AND `id` >= 'f';
