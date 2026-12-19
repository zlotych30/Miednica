import { createInvalidation } from "./protocol.mjs";

function hub(env) {
  const binding = env?.REALTIME_HUB;
  return binding ? binding.get(binding.idFromName("public-v1")) : null;
}

// Public read-only upgrade. Future route must also enforce site access policy
// and connection rate limits. Origin checks are not authentication.
export async function connectRealtime(request, env) {
  if (request.method !== "GET") return new Response("Method not allowed", {status:405});
  if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
    return new Response("WebSocket required", {status:426});
  }
  const url = new URL(request.url);
  if (request.headers.get("Origin") !== url.origin) {
    return new Response("Forbidden", {status:403});
  }
  try {
    const target = hub(env);
    if (!target) return new Response("Unavailable", {status:503});
    return await target.fetch(new Request("https://realtime.internal/connect", {
      headers: {"Upgrade":"websocket"}
    }));
  } catch {
    return new Response("Unavailable", {status:503});
  }
}

// Call only after a successful authoritative write. Never await from the
// critical write path; the caller must register this promise with waitUntil.
export async function notifyRealtime(env, topic) {
  try {
    createInvalidation(topic);
    const target = hub(env);
    if (!target) return false;
    await target.publish(topic);
    return true;
  } catch {
    return false;
  }
}
