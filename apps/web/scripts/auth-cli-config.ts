import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";

import { authOptions } from "../src/db/auth-options";

/**
 * Stub config consumed only by `@better-auth/cli generate` to produce the
 * Drizzle auth schema (src/db/schema/auth.ts). It is never executed at runtime;
 * the real instance lives in src/server/auth.ts.
 */
export const auth = betterAuth({
	...authOptions,
	database: drizzleAdapter({} as never, { provider: "sqlite" }),
});
