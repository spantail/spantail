/**
 * The requests `/mcp` makes into the REST API in-process, one per tool call.
 * A token bound to `/mcp` is accepted on `/api/v2` only on these: membership is
 * by object identity, so a request from the network can never be one.
 */
const loopbackRequests = new WeakSet<Request>();

export function markMcpLoopback(request: Request): Request {
	loopbackRequests.add(request);
	return request;
}

export function isMcpLoopback(request: Request): boolean {
	return loopbackRequests.has(request);
}
