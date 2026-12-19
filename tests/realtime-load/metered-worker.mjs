// Local-only metered Worker. Never deploy this test entrypoint.
import worker from '../../worker.js';
export { RealtimeHub } from '../../src/realtime/durable-object.mjs';
import { telemetryReporterSchema } from '../../scripts/radio-telemetry-reporter-schema.mjs';
import { exactListenerCountSchema } from '../../scripts/radio-exact-count-schema.mjs';
import { expiryGuardSchema, expiryGuardRemoveIndex } from '../../scripts/radio-expiry-guard-schema.mjs';

function measure(db, totals) {
  function record(result) {
    const {rows_read,rows_written}=result.meta??{};
    if (![rows_read,rows_written].every(Number.isFinite)) throw Error('Missing D1 metadata');
    totals.read+=rows_read;totals.written+=rows_written;totals.statements++;
    return result;
  }
  function wrap(stmt) {
    return {
      stmt,
      bind(...args){return wrap(stmt.bind(...args));},
      async run(){return record(await stmt.run());},
      async all(){return record(await stmt.all());},
      async first(column){
        // Native first() does not expose meta. For the audited endpoints this
        // uses all() and returns the first row; may overread if not unique/LIMIT 1.
        const row=record(await stmt.all()).results[0]??null;
        return column===undefined||row===null?row:row[column];
      }
    };
  }
  return {
    prepare(sql){return wrap(db.prepare(sql));},
    async batch(items){const results=await db.batch(items.map(i=>i.stmt));return results.map(record);}
  };
}
export default {
  async fetch(request,env,ctx){
    const path=new URL(request.url).pathname;
    if(path==='/__local-meter-setup'&&request.method==='POST'){
      await env.DB.batch([...exactListenerCountSchema,...expiryGuardSchema,telemetryReporterSchema].map(sql=>env.DB.prepare(sql)));
      return new Response('meter setup');
    }
    if(path==='/__local-meter-enable'&&request.method==='POST'){
      await env.DB.batch(expiryGuardRemoveIndex.map(sql=>env.DB.prepare(sql)));
      return new Response('guarded index ready');
    }
    if(request.headers.get('Upgrade')?.toLowerCase()==='websocket')return worker.fetch(request,env,ctx);
    const guarded=request.headers.get('X-Local-Guarded')==='true';
    const totals={read:0,written:0,statements:0};
    const response=await worker.fetch(request,{...env,DB:measure(env.DB,totals),RADIO_EXACT_COUNT_SCHEMA_READY:guarded?'true':'false',RADIO_EXPIRY_SCAN_GUARD_READY:guarded?'true':'false',RADIO_TELEMETRY_WS_ENABLED:request.headers.get('X-Local-Telemetry-WS')==='true'?'true':'false',RADIO_TELEMETRY_REPORTER_READY:request.headers.get('X-Local-Telemetry-Lease')==='true'?'true':'false',RADIO_SNAPSHOT_EXACT_COUNT_READY:request.headers.get('X-Local-Snapshot-Exact')==='false'?'false':guarded?'true':'false'},ctx);
    const headers=new Headers(response.headers);
    headers.set('X-Local-D1-Reads',String(totals.read));headers.set('X-Local-D1-Writes',String(totals.written));headers.set('X-Local-D1-SQL',String(totals.statements));
    return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
  }
};
