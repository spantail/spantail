import { Hono } from "hono";

import { createAuth } from "../auth";
import {
	ACCESS_TOKEN_HEADER,
	accessConfig,
	verifyAccessToken,
} from "../lib/cloudflare-access";
import { AppError } from "../lib/errors";
import type { AppEnv } from "../types";

/**
 * `value` as a path on the request's own origin, or "/" — checked after URL
 * parsing (which turns `\` into `/` and strips tabs and newlines, as browsers
 * do), so the parameter cannot send the user to another site.
 */
function sameOriginPath(value: string | undefined, requestUrl: string): string {
	if (!value?.startsWith("/")) return "/";
	const origin = new URL(requestUrl).origin;
	try {
		const url = new URL(value, origin);
		const path = `${url.pathname}${url.search}${url.hash}`;
		// Dot segments can still resolve to "//host", which a Location header
		// reads as another site.
		return url.origin === origin && !path.startsWith("//") ? path : "/";
	} catch {
		return "/";
	}
}

/**
 * Where a browser signs in through Cloudflare Access (#397). The SPA
 * navigates here — a navigation, so Access can show its own sign-in first —
 * and comes back to `redirect` signed in, or to the login screen with the
 * reason it was not. The path sits outside `/api`, which operators let
 * bypass Access, so Access always guards it; the token is verified anyway.
 */
export const accessSignInRoutes = new Hono<AppEnv>().get("/", async (c) => {
	const config = accessConfig(c.env);
	if (!config) throw new AppError("not_found", "Not found");
	const target = sameOriginPath(c.req.query("redirect"), c.req.url);
	// Back to the login screen with the reason, keeping where the user was
	// going for the sign-in method they fall back to.
	const toLogin = (reason: string) =>
		c.redirect(
			`/login?accessError=${reason}${target === "/" ? "" : `&redirect=${encodeURIComponent(target)}`}`,
		);

	const identity = await verifyAccessToken(
		c.req.header(ACCESS_TOKEN_HEADER) ?? "",
		config,
	);
	if (!identity) return toLogin("invalid");

	const result = await createAuth(
		c.env,
		c.var.db,
	).api.signInWithCloudflareAccess({
		body: { email: identity.email, expiresAt: identity.expiresAt },
		headers: c.req.raw.headers,
		returnHeaders: true,
	});
	if (result.response.refused) return toLogin(result.response.refused);
	const res = c.redirect(target);
	for (const cookie of result.headers.getSetCookie())
		res.headers.append("set-cookie", cookie);
	return res;
});
