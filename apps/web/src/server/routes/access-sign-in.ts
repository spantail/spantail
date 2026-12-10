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
 * Where a browser signs in through Cloudflare Access (#397). The SPA
 * navigates here — a navigation, so Access can show its own sign-in first —
 * and comes back to `redirect` signed in, or to the login screen with the
 * reason it was not. The path sits outside `/api`, which operators let
 * bypass Access, so Access always guards it; the token is verified anyway.
 */
export const accessSignInRoutes = new Hono<AppEnv>().get("/", async (c) => {
	const config = accessConfig(c.env);
	if (!config) throw new AppError("not_found", "Not found");
	const back = c.req.query("redirect");
	// A same-origin path only, never another site.
	const target = back?.startsWith("/") && !back.startsWith("//") ? back : "/";
	const toLogin = (reason: string) =>
		c.redirect(`/login?accessError=${reason}`);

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
