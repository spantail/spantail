import {
	chmodSync,
	mkdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import path from "node:path";

import { z } from "zod";

/**
 * The machine's sign-in: the user ingest token `spantail signin` received,
 * kept apart from `config.json` (the API token `spantail auth login` saves),
 * because it can only send agent activity. Stored in plaintext at mode 0600,
 * like the API token; the agents get it only through the header helper.
 */
const signinSchema = z.object({
	baseUrl: z.url(),
	token: z.string().min(1),
	machineName: z.string().min(1),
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
