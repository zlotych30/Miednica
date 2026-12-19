import { createInvalidation, createTelemetryLease } from "./protocol.mjs";

// Internal binding only. Do not expose fetch directly to public routing.
// A future Worker adapter must authenticate/validate upgrades and authorize publishing.
export class RealtimeHub {
  constructor(ctx, env) {
    this.ctx = ctx;
    const configured = Number(env?.REALTIME_MAX_CONNECTIONS ?? 500);
    this.maxConnections = Number.isSafeInteger(configured) && configured > 0 && configured <= 5000 ? configured : 500;
  }
  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (path !== "/connect" || request.method !== "GET") {
      return new Response("Not found", { status: 404 });
    }
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("WebSocket required", { status: 426 });
    }
    // Count accepted sockets, including hibernating connections.
    // Reject before allocating another pair; clients retain HTTP fallback.
    if (this.ctx.getWebSockets().length >= this.maxConnections) {
      return new Response("Realtime capacity reached", {
        status: 503, headers: { "Retry-After": "30", "Cache-Control": "no-store" }
      });
    }
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    return new Response(null, { status: 101, webSocket: pair[0] });
  }
  // Internal RPC only; clients cannot publish through a socket.
  publish(topic) {
    return this.broadcast(createInvalidation(topic));
  }
  publishTelemetryLease(videoId,startedAt,expiresAt) {
    return this.broadcast(createTelemetryLease(videoId,startedAt,expiresAt));
  }
  // Called only by the two validated internal RPC methods.
  broadcast(message) {
    let delivered = 0;
    for (const socket of this.ctx.getWebSockets()) {
      try {
        socket.send(message);
        delivered++;
      } catch {
        try { socket.close(1011, "Delivery failed"); } catch {}
      }
    }
    return delivered;
  }
  webSocketMessage(socket) {
    socket.close(1008, "Read-only connection");
  }
  webSocketClose(socket, code, reason) {
    try { socket.close(code, reason); } catch {}
  }
  webSocketError(socket) {
    try { socket.close(1011, "Connection error"); } catch {}
  }
}
