import type { AuthUser, TokenScope } from "@spantail/core";
import type { Database } from "@spantail/db";

export type AuthContext =
	| { user: AuthUser; via: "session" }
	// OAuth access token issued to a client the user approved (an MCP client or
	// an OAuth app). `scopes` are those both the token and the user's grant
	// carry. `tokenId` (here and below) is the credential's row id, used to
	// rate-limit per credential rather than per principal (one leaked token must
	// not throttle a user's others).
	| {
			user: AuthUser;
			via: "oauth";
			scopes: TokenScope[];
			tokenId: string;
			clientId: string;
	  }
	// A signed-in device's API token (the CLI's credential). `tokenId` is the
	// device's id; its scopes never include `admin`.
	| { user: AuthUser; via: "device"; scopes: TokenScope[]; tokenId: string }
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

/** Session, OAuth, or device auth that carries a user; excludes ingest credentials. */
export type UserAuthContext = Exclude<AuthContext, { via: "ingest" }>;
export type IngestAuthContext = Extract<AuthContext, { via: "ingest" }>;

export type AppEnv = {
	// AGENT_INGEST_ENABLED is an optional operator setting with no default in
	// wrangler.jsonc, so `wrangler types` does not generate it.
	Bindings: Env & { AGENT_INGEST_ENABLED?: string };
	Variables: {
		db: Database;
		auth: AuthContext | null;
	};
};
