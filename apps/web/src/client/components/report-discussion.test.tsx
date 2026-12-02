import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { ReportDiscussion } from "./report-discussion";

const { addReportComment } = vi.hoisted(() => ({
	addReportComment: vi.fn(),
}));
vi.mock("@/lib/api", () => ({
	api: {
		me: async () => ({ user: { imageUrl: null } }),
		getReportDiscussion: async () => ({
			shared: true,
			reactions: [],
			comments: [],
		}),
		addReportComment,
	},
}));
vi.mock("@/lib/auth-client", () => ({
	authClient: { useSession: () => ({ data: { user: { name: "Kato" } } }) },
}));

beforeEach(() => {
	addReportComment.mockResolvedValue({});
});

afterEach(() => {
	cleanup();
	addReportComment.mockReset();
});

// A mutation calls its mutationFn asynchronously; let it run before asserting
// that nothing was posted.
const flush = () => new Promise((r) => setTimeout(r, 0));

async function renderComposer() {
	render(
		<QueryClientProvider client={new QueryClient()}>
			<ReportDiscussion reportContentId="rc1" />
		</QueryClientProvider>,
	);
	return (await screen.findByRole("textbox")) as HTMLTextAreaElement;
}

it("posts the comment on Cmd+Enter and on Ctrl+Enter", async () => {
	const box = await renderComposer();
	fireEvent.change(box, { target: { value: "Looks good" } });
	fireEvent.keyDown(box, { key: "Enter", metaKey: true });
	await vi.waitFor(() =>
		expect(addReportComment).toHaveBeenCalledWith("rc1", "Looks good"),
	);

	// The draft clears after a successful post; type again for Ctrl+Enter.
	await vi.waitFor(() => expect(box.value).toBe(""));
	fireEvent.change(box, { target: { value: "Second" } });
	fireEvent.keyDown(box, { key: "Enter", ctrlKey: true });
	await vi.waitFor(() =>
		expect(addReportComment).toHaveBeenLastCalledWith("rc1", "Second"),
	);
});

it("does nothing when the comment is empty", async () => {
	const box = await renderComposer();
	fireEvent.change(box, { target: { value: "   " } });
	fireEvent.keyDown(box, { key: "Enter", metaKey: true });
	await flush();
	expect(addReportComment).not.toHaveBeenCalled();
});

it("does not post twice while a submit is in flight", async () => {
	addReportComment.mockReturnValue(new Promise(() => {}));
	const box = await renderComposer();
	fireEvent.change(box, { target: { value: "Once" } });
	fireEvent.keyDown(box, { key: "Enter", metaKey: true });
	await vi.waitFor(() =>
		expect(screen.getByRole("button", { name: /submit/i })).toHaveProperty(
			"disabled",
			true,
		),
	);
	fireEvent.keyDown(box, { key: "Enter", metaKey: true });
	await flush();
	expect(addReportComment).toHaveBeenCalledTimes(1);
});

it("ignores plain Enter and Cmd+Enter during IME composition", async () => {
	const box = await renderComposer();
	fireEvent.change(box, { target: { value: "こんにちは" } });
	// Not default-prevented, so the textarea keeps its newline / IME commit.
	expect(fireEvent.keyDown(box, { key: "Enter" })).toBe(true);
	expect(
		fireEvent.keyDown(box, { key: "Enter", metaKey: true, isComposing: true }),
	).toBe(true);
	// Safari: the IME-confirming key reports keyCode 229 after compositionend.
	expect(
		fireEvent.keyDown(box, { key: "Enter", metaKey: true, keyCode: 229 }),
	).toBe(true);
	await flush();
	expect(addReportComment).not.toHaveBeenCalled();
});
