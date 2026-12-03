import {
	afterEach,
	beforeEach,
	describe,
	expect,
	it,
	type Mock,
	vi,
} from "vitest";

import {
	BACKOFF_MAX_MS,
	connectRealtime,
	HEARTBEAT_MS,
	HIDDEN_GRACE_MS,
	IDLE_TIMEOUT_MS,
	PONG_TIMEOUT_MS,
} from "./realtime";

/** A scriptable stand-in for the browser WebSocket. */
class FakeSocket {
	static readonly OPEN = 1;
	static all: FakeSocket[] = [];
	readyState = 0;
	sent: string[] = [];
	closed = false;
	/** Like the hub's runtime, answers "ping" with "pong" unless told not to. */
	answersPing = true;
	onopen: (() => void) | null = null;
	onmessage: ((e: { data: string }) => void) | null = null;
	onclose: (() => void) | null = null;

	constructor(readonly url: string) {
		FakeSocket.all.push(this);
	}
	send(data: string) {
		this.sent.push(data);
		if (data === "ping" && this.answersPing) {
			setTimeout(() => this.receive("pong"), 0);
		}
	}
	close() {
		this.closed = true;
		this.readyState = 3;
	}
	// Server-side controls.
	open() {
		this.readyState = FakeSocket.OPEN;
		this.onopen?.();
	}
	receive(data: string) {
		this.onmessage?.({ data });
	}
	drop() {
		this.readyState = 3;
		this.onclose?.();
	}
}

let visibility: DocumentVisibilityState = "visible";

function setVisibility(state: DocumentVisibilityState): void {
	visibility = state;
	document.dispatchEvent(new Event("visibilitychange"));
}

/** Sockets not closed by the client, i.e. the live (or connecting) ones. */
const live = () => FakeSocket.all.filter((s) => !s.closed);
function latest(): FakeSocket {
	const socket = FakeSocket.all.at(-1);
	if (!socket) throw new Error("no socket was opened");
	return socket;
}

/**
 * Refuses the current attempt and waits for the next one, with the user active
 * throughout so the idle timeout stays out of the picture. Returns the delay.
 */
function refuseAndWait(): number {
	latest().drop();
	const before = FakeSocket.all.length;
	const start = Date.now();
	while (FakeSocket.all.length === before) {
		window.dispatchEvent(new Event("pointermove"));
		vi.advanceTimersByTime(1_000);
	}
	return Date.now() - start;
}

let stop: () => void;
let onEvent: Mock<(data: string) => void>;
let onReconnect: Mock<() => void>;

beforeEach(() => {
	vi.useFakeTimers();
	vi.stubGlobal("WebSocket", FakeSocket);
	vi.spyOn(document, "visibilityState", "get").mockImplementation(
		() => visibility,
	);
	// No jitter: delays are exactly the base backoff.
	vi.spyOn(Math, "random").mockReturnValue(0);
	FakeSocket.all = [];
	visibility = "visible";
	onEvent = vi.fn();
	onReconnect = vi.fn();
	stop = connectRealtime({ onEvent, onReconnect });
});

afterEach(() => {
	stop();
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe("connectRealtime", () => {
	it("connects to the realtime endpoint while visible and relays signals", () => {
		expect(FakeSocket.all).toHaveLength(1);
		expect(latest().url).toMatch(/^ws:\/\/[^/]+\/api\/v1\/realtime$/);
		latest().open();
		latest().receive('{"type":"message"}');
		expect(onEvent).toHaveBeenCalledWith('{"type":"message"}');
		// The first open after mount does not refetch.
		expect(onReconnect).not.toHaveBeenCalled();
	});

	it("does not connect while the tab is hidden, and refetches on the deferred first open", () => {
		stop();
		FakeSocket.all = [];
		visibility = "hidden";
		stop = connectRealtime({ onEvent, onReconnect });
		expect(FakeSocket.all).toHaveLength(0);
		setVisibility("visible");
		expect(FakeSocket.all).toHaveLength(1);
		// Signals published while it was hidden were missed: refetch on this first open.
		latest().open();
		expect(onReconnect).toHaveBeenCalledTimes(1);
	});

	it("refetches when the socket started at mount never opened and a retry does", () => {
		latest().drop();
		vi.advanceTimersByTime(1_000);
		latest().open();
		expect(onReconnect).toHaveBeenCalledTimes(1);
	});

	it("closes 60 s after the tab is hidden and reconnects with a refetch when visible again", () => {
		latest().open();
		setVisibility("hidden");
		vi.advanceTimersByTime(HIDDEN_GRACE_MS - 1);
		expect(live()).toHaveLength(1);
		vi.advanceTimersByTime(1);
		expect(live()).toHaveLength(0);

		setVisibility("visible");
		expect(live()).toHaveLength(1);
		latest().open();
		expect(onReconnect).toHaveBeenCalledTimes(1);
	});

	it("keeps the socket when the tab is visible again within the grace period, and checks it", () => {
		const socket = latest();
		socket.open();
		setVisibility("hidden");
		vi.advanceTimersByTime(20_000);
		setVisibility("visible");
		// Checked on return rather than at the next heartbeat.
		expect(socket.sent).toEqual(["ping"]);
		vi.advanceTimersByTime(HIDDEN_GRACE_MS);
		expect(live()).toEqual([socket]);
	});

	it("closes on pagehide", () => {
		latest().open();
		window.dispatchEvent(new Event("pagehide"));
		expect(live()).toHaveLength(0);
	});

	it("closes after 30 min without input and reconnects with a refetch on the next input", () => {
		latest().open();
		// Input part-way through restarts the idle window.
		vi.advanceTimersByTime(IDLE_TIMEOUT_MS / 2);
		window.dispatchEvent(new Event("keydown"));
		vi.advanceTimersByTime(IDLE_TIMEOUT_MS - 1);
		expect(live()).toHaveLength(1);
		vi.advanceTimersByTime(1);
		expect(live()).toHaveLength(0);

		// Staying idle does not reconnect on its own.
		vi.advanceTimersByTime(BACKOFF_MAX_MS * 2);
		expect(live()).toHaveLength(0);

		window.dispatchEvent(new Event("pointerdown"));
		expect(live()).toHaveLength(1);
		latest().open();
		expect(onReconnect).toHaveBeenCalledTimes(1);
	});

	it("sends a ping every 30 s and reconnects when no pong arrives within 10 s", () => {
		const socket = latest();
		socket.open();
		vi.advanceTimersByTime(HEARTBEAT_MS);
		expect(socket.sent).toEqual(["ping"]);
		vi.advanceTimersByTime(PONG_TIMEOUT_MS);
		// The pong is consumed by the heartbeat, not relayed as a signal.
		expect(onEvent).not.toHaveBeenCalled();
		expect(socket.closed).toBe(false);
		socket.answersPing = false;
		vi.advanceTimersByTime(HEARTBEAT_MS - PONG_TIMEOUT_MS);
		expect(socket.sent).toEqual(["ping", "ping"]);
		vi.advanceTimersByTime(PONG_TIMEOUT_MS);
		expect(socket.closed).toBe(true);
		// Backoff starts at 1 s.
		vi.advanceTimersByTime(1_000);
		expect(live()).toHaveLength(1);
		latest().open();
		expect(onReconnect).toHaveBeenCalledTimes(1);
	});

	it("reconnects after an unexpected close", () => {
		latest().open();
		latest().drop();
		vi.advanceTimersByTime(999);
		expect(live()).toHaveLength(0);
		vi.advanceTimersByTime(1);
		expect(live()).toHaveLength(1);
		latest().open();
		expect(onReconnect).toHaveBeenCalledTimes(1);
	});

	it("backs off to at most one attempt every 5 min against a refusing endpoint", () => {
		const delays = Array.from({ length: 14 }, refuseAndWait);
		expect(delays.slice(0, 4)).toEqual([1_000, 2_000, 4_000, 8_000]);
		expect(Math.max(...delays)).toBe(BACKOFF_MAX_MS);
		expect(delays.slice(-3)).toEqual([
			BACKOFF_MAX_MS,
			BACKOFF_MAX_MS,
			BACKOFF_MAX_MS,
		]);
	});

	it("never retries sooner than the cap, whatever the jitter", () => {
		vi.mocked(Math.random).mockReturnValue(0.999);
		const delays = Array.from({ length: 14 }, refuseAndWait);
		expect(Math.min(...delays.slice(-3))).toBeGreaterThanOrEqual(
			BACKOFF_MAX_MS,
		);
	});

	it("resets the backoff when the browser comes back online", () => {
		for (let i = 0; i < 10; i++) refuseAndWait();
		latest().drop();
		expect(live()).toHaveLength(0);
		window.dispatchEvent(new Event("online"));
		expect(live()).toHaveLength(1);
		expect(refuseAndWait()).toBe(1_000);
	});

	it("resets the backoff when the tab becomes visible", () => {
		for (let i = 0; i < 10; i++) refuseAndWait();
		latest().drop();
		setVisibility("hidden");
		setVisibility("visible");
		expect(live()).toHaveLength(1);
		expect(refuseAndWait()).toBe(1_000);
	});

	it("closes the socket and stops listening when stopped", () => {
		latest().open();
		stop();
		expect(live()).toHaveLength(0);
		setVisibility("hidden");
		setVisibility("visible");
		window.dispatchEvent(new Event("online"));
		vi.advanceTimersByTime(BACKOFF_MAX_MS);
		expect(live()).toHaveLength(0);
	});
});
