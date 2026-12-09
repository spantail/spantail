import {
	MAX_LINKED_AGENT_SESSIONS,
	MAX_WORK_ENTRY_GITHUB_REFS,
	parseGithubRefInput,
	type WorkEntryGithubRef,
} from "@spantail/core";

import { UsageError } from "./errors";

/** `--github` values (owner/repo#123 or a URL), for `log` and `entries edit`. */
export function parseGithubFlags(inputs: string[]): WorkEntryGithubRef[] {
	const refs = inputs.map((input) => {
		const ref = parseGithubRefInput(input);
		if (!ref) {
			throw new UsageError(
				`invalid --github "${input}"; use owner/repo#123 or a GitHub issue or pull request URL`,
			);
		}
		return ref;
	});
	if (refs.length > MAX_WORK_ENTRY_GITHUB_REFS) {
		throw new UsageError(
			`at most ${MAX_WORK_ENTRY_GITHUB_REFS} --github refs per entry`,
		);
	}
	return refs;
}

/** `--session` ids (from `spantail sessions list`), for `log` and `entries edit`. */
export function parseSessionFlags(ids: string[]): string[] {
	const unique = [...new Set(ids)];
	if (unique.length > MAX_LINKED_AGENT_SESSIONS) {
		throw new UsageError(
			`at most ${MAX_LINKED_AGENT_SESSIONS} --session ids per entry`,
		);
	}
	return unique;
}
