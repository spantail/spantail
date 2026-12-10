import {
	oauthDeviceAuthorizationClient,
	oauthProviderClient,
} from "@better-auth/oauth-provider/client";
import { inferAdditionalFields } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

export const authClient = createAuthClient({
	plugins: [
		inferAdditionalFields({
			user: {
				isAdmin: { type: "boolean", input: false },
			},
		}),
		// The OAuth provider's endpoints (consent, public client info). The login
		// and consent pages pass the signed request themselves (oauth-request.ts).
		oauthProviderClient(),
		// The device authorization a script app starts; the person enters its
		// code and approves it on /device.
		oauthDeviceAuthorizationClient(),
	],
});
