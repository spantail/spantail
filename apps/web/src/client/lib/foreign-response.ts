// A proxy in front of the instance, such as Cloudflare Access, answers for the
// app once its own sign-in session ends: an API call is redirected to the
// proxy's sign-in page, and a route's code chunk fails to load. Neither a
// fetch nor a script import can show that page, so the app reloads: the
// browser then navigates, and the proxy signs the user in again (#397).

const RELOADED_AT_KEY = "spantail:reloaded-for-sign-in-at";
// At most one reload in this window, so a failure the reload does not cure
// shows its error instead of reloading in a loop.
const RELOAD_WINDOW_MS = 10_000;

/**
 * Reloads the page, or navigates to `to`, so a proxy in front of the instance
 * can show its sign-in; false (and nothing done) when one was already done
 * within the last few seconds.
 */
export function reloadForSignIn(to?: string, now = Date.now()): boolean {
	let last = 0;
	try {
		last = Number(sessionStorage.getItem(RELOADED_AT_KEY) ?? 0);
	} catch {
		// Storage blocked: reload anyway; the window just isn't enforced.
	}
	if (now - last < RELOAD_WINDOW_MS) return false;
	try {
		sessionStorage.setItem(RELOADED_AT_KEY, String(now));
	} catch {
		// See above.
	}
	if (to) window.location.assign(to);
	else window.location.reload();
	return true;
}

/**
 * Whether an API response came from something other than the API: a
 * redirect (fetched with `redirect: "manual"`), or a body that is not the
 * API's JSON. The API answers every call with JSON or an empty body (a 204,
 * or a 201 such as accepting an invitation), which carries no content type.
 */
export function isForeignResponse(res: Response): boolean {
	if (res.type === "opaqueredirect") return true;
	const type = res.headers.get("content-type");
	return type !== null && !type.includes("application/json");
}
