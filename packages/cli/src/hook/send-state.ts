import { createHash } from "node:crypto";
import {
	mkdirSync,
	readdirSync,
	readFileSync,
	renameSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import path from "node:path";
import { z } from "zod";

import type { AgentProduct } from "../agent-settings";
import type { Signin } from "../signin-credentials";

/**
 * What the hooks remember on this device between runs: per session, how far
 * its records were sent, and per agent, how the last send went. Ids, counts,
 * times, and the reason of a failure only — no conversation text, title, or
 * credential. All of it can be lost: the next hook then sends everything
 * again, which the server does not count twice.
 *
 * Hooks of one session may run at the same time. Each file is replaced as a
 * whole, and a position only ever covers what its writer knows was sent, so
 * the worst a race leaves behind is an earlier position.
 */

/** How long a session's position is kept after its last send. */
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

const positionSchema = z.object({
	signin: z.string(),
	/** How many of the session's records, oldest first, were sent. */
	count: z.number().int().min(1),
	/** The key of the last of them. */
	last: z.string(),
});
export type SendPosition = Pick<
	z.infer<typeof positionSchema>,
	"count" | "last"
>;

const lastSendSchema = z.object({
	signin: z.string(),
	at: z.iso.datetime(),
	/** Why it failed; absent when it succeeded. */
	error: z.string().optional(),
});
export type LastSend = Pick<z.infer<typeof lastSendSchema>, "at" | "error">;

const stateDir = (configDir: string) => path.join(configDir, "hook-state");

const digest = (text: string) =>
	createHash("sha256").update(text).digest("hex").slice(0, 32);

/**
 * Names the sign-in a file belongs to. Every sign-in issues a new token, so
 * another server or user never continues from this one's positions.
 */
const signinKey = (signin: Signin) =>
	digest(`${signin.baseUrl}\n${signin.ingestToken}`);

const lastSendPath = (configDir: string, agent: AgentProduct) =>
	path.join(stateDir(configDir), `last-send-${agent}.json`);

const positionPath = (
	configDir: string,
	agent: AgentProduct,
	sessionId: string,
) =>
	// The session id comes from the hook's payload: hashed, it is a safe name.
	path.join(stateDir(configDir), `session-${agent}-${digest(sessionId)}.json`);

function read<T extends { signin: string }>(
	file: string,
	schema: z.ZodType<T>,
	signin: Signin,
): T | null {
	try {
		const { data } = schema.safeParse(JSON.parse(readFileSync(file, "utf8")));
		return data?.signin === signinKey(signin) ? data : null;
	} catch {
		return null;
	}
}

/** Best effort: a device that cannot keep the state still sends. */
function write(file: string, value: object): void {
	const temporary = `${file}.${process.pid}.tmp`;
	try {
		mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
		writeFileSync(temporary, JSON.stringify(value), { mode: 0o600 });
		renameSync(temporary, file);
	} catch {
		rmSync(temporary, { force: true });
	}
}

export function loadPosition(
	configDir: string,
	signin: Signin,
	agent: AgentProduct,
	sessionId: string,
): SendPosition | null {
	return read(
		positionPath(configDir, agent, sessionId),
		positionSchema,
		signin,
	);
}

export function savePosition(
	configDir: string,
	signin: Signin,
	agent: AgentProduct,
	sessionId: string,
	position: SendPosition,
): void {
	write(positionPath(configDir, agent, sessionId), {
		signin: signinKey(signin),
		...position,
	});
}

export function deletePosition(
	configDir: string,
	agent: AgentProduct,
	sessionId: string,
): void {
	rmSync(positionPath(configDir, agent, sessionId), { force: true });
}

export function loadLastSend(
	configDir: string,
	signin: Signin,
	agent: AgentProduct,
): LastSend | null {
	return read(lastSendPath(configDir, agent), lastSendSchema, signin);
}

export function saveLastSend(
	configDir: string,
	signin: Signin,
	agent: AgentProduct,
	lastSend: LastSend,
): void {
	write(lastSendPath(configDir, agent), {
		signin: signinKey(signin),
		...lastSend,
	});
}

/** Removes the positions of sessions that have sent nothing for a long time. */
export function pruneSendState(configDir: string): void {
	const dir = stateDir(configDir);
	try {
		for (const name of readdirSync(dir)) {
			const file = path.join(dir, name);
			if (
				!/^last-send-.*\.json$/.test(name) &&
				Date.now() - statSync(file).mtimeMs > MAX_AGE_MS
			) {
				rmSync(file, { force: true });
			}
		}
	} catch {
		// Nothing was sent yet, or another hook is pruning too.
	}
}

/** Forgets everything; for signing in and out. */
export function clearSendState(configDir: string): void {
	rmSync(stateDir(configDir), { recursive: true, force: true });
}
