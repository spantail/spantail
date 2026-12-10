/**
 * The signed OAuth authorization request this page load was opened with, if
 * any. The authorization server sends the browser to the login or consent page
 * with the request in the query (signed, so it must reach the server
 * byte-for-byte). It is read once at startup — main.tsx imports this module
 * before the router starts — because the router rewrites the URL to the
 * routes' own search params on its first render.
 */
export const signedOAuthQuery: string | undefined = (() => {
	const params = new URLSearchParams(window.location.search);
	return params.has("sig") ? params.toString() : undefined;
})();
