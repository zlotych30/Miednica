import { RealtimeHub } from "./hub.mjs";
import { connectRealtime } from "./adapter.mjs";
export { RealtimeHub };
// Local integration harness only. No production routes or D1 bindings.
export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname === "/api/realtime") {
      return connectRealtime(request, env);
    }
    return new Response("Not found", {status:404});
  }
};
