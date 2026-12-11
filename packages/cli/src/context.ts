import type { Prompter } from "./prompt";

export interface Writer {
	write(text: string): void;
}

/** Everything a command reads from the process, injectable for tests. */
export interface CliContext {
	env: Record<string, string | undefined>;
	stdout: Writer;
	stderr: Writer;
	prompter: Prompter;
	/** Directory holding the machine's sign-in (`signin.json`). */
	configDir: string;
	/** Custom fetch handed to the API client (tests inject a stub). */
	fetch?: typeof fetch;
	/** The user's home directory (default: the OS's); tests point it elsewhere. */
	homeDir?: string;
	/** Agent settings an administrator manages (default: the platform's paths). */
	managedSettings?: { claudeCode: string[]; codex: string[] };
	/** Reads all of stdin (default: the process's); a hook's payload arrives there. */
	readStdin?: () => Promise<string>;
	/** Waits between sign-in polls (tests skip the wait). */
	sleep?: (ms: number) => Promise<void>;
}
