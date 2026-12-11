import os from "node:os";
import path from "node:path";

/**
 * Resolves the directory holding the CLI's files (the machine's sign-in):
 * $SPANTAIL_CONFIG_DIR > $XDG_CONFIG_HOME/spantail > ~/.config/spantail.
 */
export function resolveConfigDir(
	env: Record<string, string | undefined>,
): string {
	if (env.SPANTAIL_CONFIG_DIR) return env.SPANTAIL_CONFIG_DIR;
	const base = env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config");
	return path.join(base, "spantail");
}
