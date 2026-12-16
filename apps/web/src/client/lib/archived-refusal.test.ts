import { SpantailApiError } from "@spantail/sdk";
import { expect, it } from "vitest";

import { isArchivedWorkspaceRefusal } from "./archived-refusal";

it("recognizes the archived-workspace refusal by its status and code", () => {
	expect(
		isArchivedWorkspaceRefusal(
			new SpantailApiError(409, "conflict", "Workspace is archived"),
		),
	).toBe(true);
	// Keyed off the code, not the server's English message.
	expect(
		isArchivedWorkspaceRefusal(new SpantailApiError(409, "conflict", "")),
	).toBe(true);
});

it("leaves other failures to their own message", () => {
	expect(
		isArchivedWorkspaceRefusal(
			new SpantailApiError(404, "not_found", "Not found"),
		),
	).toBe(false);
	expect(isArchivedWorkspaceRefusal(new Error("Network error"))).toBe(false);
});
