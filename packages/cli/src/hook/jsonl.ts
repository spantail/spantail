import { readFileSync } from "node:fs";

export type Record_ = Record<string, unknown>;

/** The JSON objects of a JSONL file; unparseable lines are skipped. */
export function readJsonl(file: string): Record_[] {
	let text: string;
	try {
		text = readFileSync(file, "utf8");
	} catch {
		return [];
	}
	const records: Record_[] = [];
	for (const line of text.split("\n")) {
		if (!line.trim()) continue;
		try {
			const value: unknown = JSON.parse(line);
			if (
				typeof value === "object" &&
				value !== null &&
				!Array.isArray(value)
			) {
				records.push(value as Record_);
			}
		} catch {
			// A partly written last line, or a line that is not JSON.
		}
	}
	return records;
}

export function str(value: unknown): string | undefined {
	return typeof value === "string" && value !== "" ? value : undefined;
}

export function obj(value: unknown): Record_ {
	return typeof value === "object" && value !== null && !Array.isArray(value)
		? (value as Record_)
		: {};
}

export function count(value: unknown): number {
	return typeof value === "number" && Number.isInteger(value) && value > 0
		? value
		: 0;
}

/** An ISO timestamp the API accepts, or undefined. */
export function isoTime(value: unknown): string | undefined {
	if (typeof value !== "string") return undefined;
	const ms = Date.parse(value);
	return Number.isNaN(ms) ? undefined : new Date(ms).toISOString();
}
