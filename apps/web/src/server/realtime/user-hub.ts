import { DurableObject } from "cloudflare:workers";

/**
 * Per-user realtime hub. Holds the user's open WebSockets and relays
 * lightweight invalidation signals to them. One instance per user
 * (`getByName(userId)`). A pure relay: no storage and no business logic —
 * clients re-fetch through the REST API whenever a signal arrives.
 *
 * Built to hibernate: sockets are accepted through the Hibernation API, so the
 * runtime keeps them open while the object is evicted from memory and wakes it
 * only to relay an event. Keep it that way — no timers, alarms, storage, or
 * in-memory connection set. Any of those keeps the object resident (and billed)
 * for as long as a tab is connected. `ctx.getWebSockets()` is the connection
 * list, and it survives hibernation.
 */
export class UserHub extends DurableObject<Env> {
	constructor(ctx: DurableObjectState, env: Env) {
		super(ctx, env);
		// The client heartbeat. Answered by the runtime without waking the object.
		ctx.setWebSocketAutoResponse(
			new WebSocketRequestResponsePair("ping", "pong"),
		);
	}

	override async fetch(): Promise<Response> {
		const { 0: client, 1: server } = new WebSocketPair();
		// Hibernatable accept; never `server.accept()`, which pins the object.
		this.ctx.acceptWebSocket(server);
		return new Response(null, { status: 101, webSocket: client });
	}

	/** RPC: relay one already-serialized event to every open connection. */
	async publish(payload: string): Promise<void> {
		for (const ws of this.ctx.getWebSockets()) {
			try {
				ws.send(payload);
			} catch {
				// A socket that is already closing; the runtime reaps it.
			}
		}
	}

	// Clients only ever send the auto-answered "ping", so anything reaching this
	// handler is unexpected. Close the socket so it cannot keep waking the hub.
	override webSocketMessage(ws: WebSocket): void {
		ws.close(1008, "Unexpected message");
	}
}
