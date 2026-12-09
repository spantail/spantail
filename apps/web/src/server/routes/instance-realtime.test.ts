import { expect, it } from "vitest";

import { appFetch, BASE, signUpUser } from "../../../test/helpers";

const upgrade = (cookie: string) => ({
	cookie,
	upgrade: "websocket",
	origin: BASE,
});

it("opens the stream with no instance setting to turn on", async () => {
	const admin = await signUpUser("Admin", "admin@example.com");

	const res = await appFetch("/api/v2/realtime", {
		headers: upgrade(admin),
	});
	expect(res.status).toBe(101);
	res.webSocket?.accept();
	res.webSocket?.close();
});
