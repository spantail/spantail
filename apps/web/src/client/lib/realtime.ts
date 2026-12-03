import type { RealtimeEvent } from "@spantail/core";
import {
	type QueryClient,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { useEffect } from "react";

import { api } from "./api";
import {
	invalidateMail,
	invalidateReportDiscussion,
	invalidateWorkEntryData,
} from "./query";

/** Maps a realtime invalidation signal onto the existing query invalidations. */
function applyRealtimeEvent(qc: QueryClient, ev: RealtimeEvent): void {
	switch (ev.type) {
		case "work-entry":
			if (ev.workspaceId) invalidateWorkEntryData(qc, ev.workspaceId);
			return;
		case "agent-entry":
			if (ev.workspaceId) {
				// The agent detail screen reads sessions under ["agent-entries", ws,
				// agentId, …] and stats under ["agent-entry-stats", ws, …]; the roster
				// (names) lives under ["workspace-agents", ws]. Invalidate all three by
				// prefix so a new session, its stats, and a newly-seen agent refresh.
				qc.invalidateQueries({ queryKey: ["agent-entries", ev.workspaceId] });
				qc.invalidateQueries({
					queryKey: ["agent-entry-stats", ev.workspaceId],
				});
				qc.invalidateQueries({
					queryKey: ["workspace-agents", ev.workspaceId],
				});
				// A deleted session drops its work-entry links, so refresh any open
				// entry dialog's session summary too (prefix covers all entry ids).
				qc.invalidateQueries({
					queryKey: ["work-entry-agent-entries", ev.workspaceId],
				});
			}
			return;
		case "project":
			if (ev.workspaceId) {
				qc.invalidateQueries({ queryKey: ["projects", ev.workspaceId] });
			}
			return;
		case "report-discussion":
			if (ev.id) invalidateReportDiscussion(qc, ev.id);
			return;
		case "message":
			// One mailbox feature: invalidateMail covers the unread badge, folder
			// counts, lists, and any open message detail.
			invalidateMail(qc);
			return;
	}
}

// Connection rules. Fixed constants, not settings: the hub hibernates between
// events, so what an open socket costs is only the relays it receives; closing it
// when nobody is looking keeps hidden and abandoned tabs from waking it at all.
/** A hidden tab keeps its socket this long, so quick tab switches don't reconnect. */
export const HIDDEN_GRACE_MS = 60_000;
/** A visible tab with no user input for this long closes its socket. */
export const IDLE_TIMEOUT_MS = 30 * 60_000;
/** Client heartbeat; the hub's runtime answers "ping" with "pong". */
export const HEARTBEAT_MS = 30_000;
/** A socket that leaves a ping unanswered this long is treated as dead. */
export const PONG_TIMEOUT_MS = 10_000;
const BACKOFF_BASE_MS = 1_000;
/** Reconnect attempts back off up to this delay (plus up to 20% jitter). */
export const BACKOFF_MAX_MS = 5 * 60_000;

// User input that counts as activity. Listened for on window in the capture
// phase so scrolls inside any element are seen too.
const ACTIVITY_EVENTS = [
	"pointerdown",
	"pointermove",
	"keydown",
	"touchstart",
	"wheel",
	"scroll",
] as const;

type RealtimeConnectionOptions = {
	/** One signal frame as received (a JSON-encoded RealtimeEvent). */
	onEvent: (data: string) => void;
	/**
	 * A socket opened that was not the one started at mount: signals may have
	 * been missed while there was none (a disconnect, or a mount in a hidden tab).
	 */
	onReconnect: () => void;
};

/**
 * Keeps one WebSocket to the realtime endpoint open while it is useful: the tab
 * is visible and the user has interacted within IDLE_TIMEOUT_MS. It closes
 * HIDDEN_GRACE_MS after the tab is hidden, after IDLE_TIMEOUT_MS without input,
 * and on `pagehide`, and reopens as soon as the tab is visible again or the next
 * input arrives. An unexpected close or a missed pong reconnects with
 * exponential backoff, reset when the tab becomes visible or the browser comes
 * back online. The browser does not expose the HTTP status of a failed
 * handshake, so a refusing server (signed out, realtime disabled) is retried at
 * the backoff cap rather than given up on. Returns a function that stops it.
 */
export function connectRealtime({
	onEvent,
	onReconnect,
}: RealtimeConnectionOptions): () => void {
	const url = `${location.protocol === "https:" ? "wss:" : "ws:"}//${location.host}/api/v1/realtime`;
	let socket: WebSocket | null = null;
	// The socket started together with the page's initial queries, if the tab was
	// visible at mount. Only its open may skip the catch-up refetch.
	let mountSocket: WebSocket | null = null;
	let attempt = 0;
	let idle = false;
	let lastInput = Date.now();
	let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
	let hiddenTimer: ReturnType<typeof setTimeout> | undefined;
	let idleTimer: ReturnType<typeof setTimeout> | undefined;
	let heartbeat: ReturnType<typeof setInterval> | undefined;
	let pongTimer: ReturnType<typeof setTimeout> | undefined;

	const visible = () => document.visibilityState === "visible";

	function disconnect(): void {
		clearTimeout(reconnectTimer);
		reconnectTimer = undefined;
		clearInterval(heartbeat);
		clearTimeout(pongTimer);
		pongTimer = undefined;
		if (!socket) return;
		const closing = socket;
		socket = null;
		closing.onopen = closing.onmessage = closing.onclose = null;
		closing.close(1000);
	}

	function connect(): void {
		if (socket || reconnectTimer || idle || !visible()) return;
		const ws = new WebSocket(url);
		socket = ws;
		ws.onopen = () => {
			attempt = 0;
			heartbeat = setInterval(ping, HEARTBEAT_MS);
			// Subscribed first, then refetch: nothing published from here on is lost.
			if (ws !== mountSocket) onReconnect();
		};
		ws.onmessage = (e) => {
			if (e.data === "pong") {
				clearTimeout(pongTimer);
				pongTimer = undefined;
				return;
			}
			onEvent(e.data as string);
		};
		ws.onclose = () => reconnectLater();
	}

	function reconnectLater(): void {
		disconnect();
		const base = Math.min(BACKOFF_BASE_MS * 2 ** attempt, BACKOFF_MAX_MS);
		attempt += 1;
		// Jitter only upward, so a refused client never retries faster than the cap.
		reconnectTimer = setTimeout(
			() => {
				reconnectTimer = undefined;
				connect();
			},
			base * (1 + Math.random() * 0.2),
		);
	}

	function ping(): void {
		if (socket?.readyState !== WebSocket.OPEN || pongTimer) return;
		socket.send("ping");
		pongTimer = setTimeout(reconnectLater, PONG_TIMEOUT_MS);
	}

	/** Connects now, skipping any pending backoff. */
	function connectNow(): void {
		attempt = 0;
		clearTimeout(reconnectTimer);
		reconnectTimer = undefined;
		connect();
	}

	function armIdleTimer(): void {
		clearTimeout(idleTimer);
		idleTimer = setTimeout(
			() => {
				if (Date.now() - lastInput < IDLE_TIMEOUT_MS) return armIdleTimer();
				idle = true;
				disconnect();
			},
			lastInput + IDLE_TIMEOUT_MS - Date.now(),
		);
	}

	function onActivity(): void {
		lastInput = Date.now();
		if (!idle) return;
		idle = false;
		armIdleTimer();
		connectNow();
	}

	function onVisibilityChange(): void {
		clearTimeout(hiddenTimer);
		if (!visible()) {
			hiddenTimer = setTimeout(disconnect, HIDDEN_GRACE_MS);
			return;
		}
		// Coming back to the tab is input too.
		onActivity();
		// A socket kept through the grace period may have died meanwhile (sleep,
		// network change): check it now rather than at the next heartbeat.
		ping();
		connectNow();
	}

	function onOnline(): void {
		connectNow();
	}

	document.addEventListener("visibilitychange", onVisibilityChange);
	window.addEventListener("pagehide", disconnect);
	window.addEventListener("pageshow", connectNow);
	window.addEventListener("online", onOnline);
	for (const type of ACTIVITY_EVENTS) {
		window.addEventListener(type, onActivity, { capture: true, passive: true });
	}
	armIdleTimer();
	connect();
	mountSocket = socket;

	return () => {
		document.removeEventListener("visibilitychange", onVisibilityChange);
		window.removeEventListener("pagehide", disconnect);
		window.removeEventListener("pageshow", connectNow);
		window.removeEventListener("online", onOnline);
		for (const type of ACTIVITY_EVENTS) {
			window.removeEventListener(type, onActivity, { capture: true });
		}
		clearTimeout(hiddenTimer);
		clearTimeout(idleTimer);
		disconnect();
	};
}

/**
 * Subscribes the authenticated user to their realtime signals and applies each
 * one to the query cache. One connection per tab, independent of the active
 * workspace, held only while the tab is visible and in use (see
 * connectRealtime). Connects only when the instance's realtime toggle is on —
 * while off (the default), no socket is opened and refetch-on-focus keeps
 * screens current.
 */
export function useRealtimeSync(): void {
	const qc = useQueryClient();
	// Instance-wide and admin-controlled, so effectively static for a session:
	// no background refetching. A toggle flip reaches other browsers on their
	// next page load; in the admin's own browser the settings card invalidates
	// this key, which re-runs the effect below.
	const flag = useQuery({
		queryKey: ["realtime-enabled"],
		queryFn: () => api.getRealtimeEnabled(),
		staleTime: Number.POSITIVE_INFINITY,
	});
	const enabled = flag.data?.enabled === true;
	useEffect(() => {
		// Also covers the flag still loading: don't connect until it resolves true.
		if (!enabled) return;
		return connectRealtime({
			onEvent: (data) => {
				try {
					applyRealtimeEvent(qc, JSON.parse(data) as RealtimeEvent);
				} catch {
					// Ignore malformed frames.
				}
			},
			// Signals may have been missed while disconnected, so refetch active
			// queries to catch up. TanStack's refetch-on-focus default covers the
			// case of a socket that can never connect at all.
			onReconnect: () => qc.invalidateQueries(),
		});
	}, [qc, enabled]);
}
