const STORAGE_KEY = "spantail.oauthQuery";
const FLOW_PATHS = new Set(["/login", "/consent"]);

/**
 * The signed OAuth authorization request this page load belongs to, if any.
 * The authorization server sends the browser to the login or consent page with
 * the request in the query (signed, so it must reach the server byte-for-byte).
 * It is read once at startup — main.tsx imports this module before the router
 * starts — because the router rewrites the URL to the routes' own search params
 * on its first render.
 *
 * Because that rewrite drops it from the URL, the request is also kept in this
 * tab's sessionStorage, so reloading the login or consent page continues the
 * same authorization. It is used only there and only until it expires (its
 * signed `exp`, after which the server would reject it anyway); any other page
 * forgets it.
 */
export const signedOAuthQuery: string | undefined = (() => {
	const fromUrl = new URLSearchParams(window.location.search);
	try {
		if (fromUrl.has("sig")) {
			const query = fromUrl.toString();
			sessionStorage.setItem(STORAGE_KEY, query);
			return query;
		}
		const stored = sessionStorage.getItem(STORAGE_KEY);
		if (stored && FLOW_PATHS.has(window.location.pathname)) {
			const exp = Number(new URLSearchParams(stored).get("exp"));
			if (exp * 1000 > Date.now()) return stored;
		}
		sessionStorage.removeItem(STORAGE_KEY);
	} catch {
		// Storage unavailable (blocked site data): only this page load has it.
		if (fromUrl.has("sig")) return fromUrl.toString();
	}
	return undefined;
})();
