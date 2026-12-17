import { closeSync, openSync, readFileSync, readSync } from "node:fs";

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

/** The first JSON object of a JSONL file, read without the rest of it. */
export function readFirstJson(file: string): Record_ | null {
	const chunks: Buffer[] = [];
	try {
		const fd = openSync(file, "r");
		try {
			for (;;) {
				const chunk = Buffer.alloc(64 * 1024);
				const size = readSync(fd, chunk);
				const end = chunk.subarray(0, size).indexOf("\n");
				chunks.push(chunk.subarray(0, end === -1 ? size : end));
				if (end !== -1 || size === 0) break;
			}
		} finally {
			closeSync(fd);
		}
		return obj(JSON.parse(Buffer.concat(chunks).toString("utf8")));
	} catch {
		return null;
	}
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

/** A call's optional count; undefined when the record does not say. */
export function optionalCount(value: unknown): number | undefined {
	return typeof value === "number" && Number.isInteger(value) && value >= 0
		? value
		: undefined;
}

/**
 * A call's effort, service tier, speed, or subagent; undefined when the record
 * does not say, or says something longer than such a name.
 */
export function setting(value: unknown, max = 50): string | undefined {
	const text = str(value);
	return text && text.length <= max ? text : undefined;
}

/** An ISO timestamp the API accepts, or undefined. */
export function isoTime(value: unknown): string | undefined {
	if (typeof value !== "string") return undefined;
	const ms = Date.parse(value);
	return Number.isNaN(ms) ? undefined : new Date(ms).toISOString();
}
