import test from "node:test";
import assert from "node:assert/strict";
import { RealtimeHub } from "../src/realtime/hub.mjs";
import { parseInvalidation } from "../src/realtime/protocol.mjs";

function socket(fail = false) {
  return { messages: [], closed: [], send(message) {
    if (fail) throw new Error("disconnected");
    this.messages.push(message);
  }, close(...args) { this.closed.push(args); } };
}
test("hub broadcasts only invalidation and isolates failed sockets", () => {
  const a = socket(), b = socket(true), c = socket();
  const hub = new RealtimeHub({getWebSockets: () => [a,b,c]}, {});
  assert.equal(hub.publish("radio"), 2);
  assert.deepEqual(parseInvalidation(a.messages[0]), {version:1,type:"invalidate",topic:"radio"});
  assert.deepEqual(a.messages,c.messages);
  assert.equal(b.closed[0][0],1011);
  assert.throws(() => hub.publish("admin"), TypeError);
  assert.equal(a.messages.length,1);
});
test("client messages cannot publish", () => {
  const a = socket(), b = socket();
  const hub = new RealtimeHub({getWebSockets: () => [a,b]}, {});
  hub.webSocketMessage(a, '{"topic":"radio"}');
  assert.equal(a.closed[0][0],1008);
  assert.equal(b.messages.length,0);
});
test("hub rejects unsupported HTTP routes and non-upgrade requests", async () => {
  const hub = new RealtimeHub({}, {});
  assert.equal((await hub.fetch(new Request("https://internal/publish",{method:"POST"}))).status,404);
  assert.equal((await hub.fetch(new Request("https://internal/connect"))).status,426);
});
test("hub handles close and error callbacks", () => {
  const a = socket(), b = socket();
  const hub = new RealtimeHub({}, {});
  hub.webSocketClose(a,1000,"done");
  hub.webSocketError(b,new Error("test"));
  assert.deepEqual(a.closed,[[1000,"done"]]);
  assert.equal(b.closed[0][0],1011);
});

test("telemetry hint is a public bounded schema and socket remains read only",()=>{
 const a=socket(),b=socket();const hub=new RealtimeHub({getWebSockets:()=>[a,b]},{});
 assert.equal(hub.publishTelemetryLease("abcdefghijk",123,10000),2);
 assert.deepEqual(JSON.parse(a.messages[0]),{version:1,type:"telemetry-lease",videoId:"abcdefghijk",startedAt:123,expiresAt:10000});
 assert.throws(()=>hub.publishTelemetryLease("invalid",123,10000),TypeError);
 hub.webSocketMessage(a,a.messages[0]);assert.equal(a.closed[0][0],1008);assert.equal(b.messages.length,1);
});
