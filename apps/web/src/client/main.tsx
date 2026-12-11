import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import "./index.css";
// Before the router starts: captures a signed OAuth request from the URL.
import "./lib/oauth-request";
import { App, createAppRouter } from "./app";
import { reloadForSignIn } from "./lib/foreign-response";

// A route's code chunk failed to load: reload (see foreign-response.ts). When
// the reload is declined, Vite rethrows and the route shows its error.
window.addEventListener("vite:preloadError", (event) => {
	if (reloadForSignIn()) event.preventDefault();
});

const router = createAppRouter();

const root = document.getElementById("root");
if (root) {
	createRoot(root).render(
		<StrictMode>
			<App router={router} />
		</StrictMode>,
	);
}
