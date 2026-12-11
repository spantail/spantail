import {
	chmodSync,
	mkdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import path from "node:path";

import { slugSchema } from "@spantail/core";
import { z } from "zod";

/**
 * The machine's sign-in: the signed-in device's two credentials, received
 * together from `spantail signin`, kept in one file at mode 0600. The ingest
 * token only sends agent activity, and the agents get it only through the
 * header helper; the API token is the CLI's own credential (commands and
 * `spantail mcp`) and never leaves this process. Revoking the device stops
 * both.
 */
const signinSchema = z.object({
	baseUrl: z.url(),
	machineName: z.string().min(1),
	ingestToken: z.string().min(1),
	apiToken: z.string().min(1),
	/** The workspace commands use when `--workspace` is not given. */
	defaultWorkspace: slugSchema.optional(),
});
export type Signin = z.infer<typeof signinSchema>;

export function signinPath(configDir: string): string {
	return path.join(configDir, "signin.json");
}

/** Returns null when the machine is not signed in or the file is unreadable. */
export function loadSignin(configDir: string): Signin | null {
	try {
		const result = signinSchema.safeParse(
			JSON.parse(readFileSync(signinPath(configDir), "utf8")),
		);
		return result.success ? result.data : null;
	} catch {
		return null;
	}
}

export function saveSignin(configDir: string, signin: Signin): void {
	mkdirSync(configDir, { recursive: true, mode: 0o700 });
	const file = signinPath(configDir);
	writeFileSync(file, `${JSON.stringify(signin, null, "\t")}\n`, {
		mode: 0o600,
	});
	// writeFileSync applies the mode only on creation; repair pre-existing files.
	chmodSync(file, 0o600);
}

export function deleteSignin(configDir: string): boolean {
	try {
		rmSync(signinPath(configDir));
		return true;
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
		throw error;
	}
}
