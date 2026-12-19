import { createInvalidation, createTelemetryLease, parsePresenceRefresh } from "./protocol.mjs";
import { handleRadioListeners } from "../routes/radio-listeners.mjs";
import { readPublicRadioSnapshot } from "../storage/radio-public-read.mjs";

// Internal binding only. Do not expose fetch directly to public routing.
// A future Worker adapter must authenticate/validate upgrades and authorize publishing.
export class RealtimeHub {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.publicRead = null;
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
    if(this.presenceEnabled()){
      pair[1].serializeAttachment({presence:true,lastAt:0,clientId:null});
      pair[1].send(JSON.stringify({version:1,type:"presence-ready"}));
    }
    return new Response(null, { status: 101, webSocket: pair[0] });
  }
  // Internal RPC only; clients cannot publish through a socket.
  publish(topic) {
    if(topic==="radio")this.publicRead=null;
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
  presenceEnabled(){return this.env?.RADIO_PRESENCE_WS_ENABLED==="true"&&this.env?.RADIO_EXACT_COUNT_SCHEMA_READY==="true"&&this.env?.RADIO_HEARTBEAT_SCHEMA_READY==="true";}
  // Coalesce overlapping public reads only. Never persist a snapshot or share
  // private fields. Invalidation detaches any outstanding read for new callers.
  readRadioPublic(){
    if(this.env?.RADIO_PUBLIC_COALESCE_ENABLED!=="true"||this.env?.RADIO_SKIP_SCHEMA_READY!=="true")return null;
    if(this.publicRead)return this.publicRead;
    const pending=readPublicRadioSnapshot(this.env.DB);
    this.publicRead=pending;
    const clear=()=>{if(this.publicRead===pending)this.publicRead=null;};
    pending.then(clear,clear);
    return pending;
  }
  async webSocketMessage(socket,raw) {
    const m=this.presenceEnabled()?parsePresenceRefresh(raw):null;
    const a=m?socket.deserializeAttachment?.():null;
    if(!m||!a?.presence||(a.clientId&&a.clientId!==m.clientId)){
      socket.close(1008,"Unsupported message");return;
    }
    const now=Date.now();
    // Attachment survives hibernation. Set rate state before the first await.
    if(a.lastAt&&now-a.lastAt<10000){socket.send(JSON.stringify({version:1,type:"presence-ack",requestId:m.requestId,success:false}));return;}
    socket.serializeAttachment({presence:true,lastAt:now,clientId:m.clientId});
    let data=null;
    try{
      const url=new URL("https://realtime.internal/api/radio/listeners");
      const response=await handleRadioListeners(new Request(url,{method:"POST",body:JSON.stringify({clientId:m.clientId,enabled:true})}),this.env,url,null,{refreshOnly:true,onChange:()=>this.publish("radio")});
      if(response.ok)data=await response.json();
    }catch{}
    try{socket.send(JSON.stringify({version:1,type:"presence-ack",requestId:m.requestId,success:data?.success===true,...(data?.success===true?{count:data.count}:{})}));}catch{}
  }
  webSocketClose(socket, code, reason) {
    try { socket.close(code, reason); } catch {}
  }
  webSocketError(socket) {
    try { socket.close(1011, "Connection error"); } catch {}
  }
}
