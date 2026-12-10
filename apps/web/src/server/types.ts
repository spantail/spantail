import type { AuthUser, TokenScope } from "@spantail/core";
import type { Database } from "@spantail/db";

export type AuthContext =
	| { user: AuthUser; via: "session" }
	// `tokenId` is the token row id, used to rate-limit per credential rather
	// than per principal (one leaked token must not throttle a user's others).
	| { user: AuthUser; via: "pat"; scopes: TokenScope[]; tokenId: string }
	// User ingest token: a machine's write-only credential. Carries only the
	// token's user id — never an AuthUser, so it cannot act as the user on read
	// or management routes. Consumed solely by requireIngestAuth.
	| {
			via: "ingest";
			userId: string;
			tokenId: string;
			// The user's title preference, applied by agent-session ingest.
			recordAgentSessionTitles: boolean;
	  };

/** Interactive/PAT auth that carries a user; excludes ingest credentials. */
export type UserAuthContext = Exclude<AuthContext, { via: "ingest" }>;
export type IngestAuthContext = Extract<AuthContext, { via: "ingest" }>;

export type AppEnv = {
	// AGENT_INGEST_ENABLED and the Cloudflare Access settings are optional
	// operator settings with no default in wrangler.jsonc, so `wrangler types`
	// does not generate them.
	Bindings: Env & {
		AGENT_INGEST_ENABLED?: string;
		CF_ACCESS_TEAM_DOMAIN?: string;
		CF_ACCESS_AUD?: string;
	};
	Variables: {
		db: Database;
		auth: AuthContext | null;
	};
};
