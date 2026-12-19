import {handleRadioSkip} from '../../src/routes/radio-skip.mjs';
import {sha256} from '../../src/auth.mjs';
import {ensureRadioBanTables} from '../../src/storage/radio-moderation.mjs';
export default {
 async fetch(request,env){
  const url=new URL(request.url);
  if(url.pathname!=='/rehearsal')return new Response('Not found',{status:404});
  const token='a'.repeat(48),client='client-test-123',video='abcdefghijk';
  const db=env.DB;
  await db.prepare('CREATE TABLE IF NOT EXISTS radio_listeners(client_id TEXT PRIMARY KEY,last_seen INTEGER NOT NULL)').run();
  await db.prepare('CREATE TABLE IF NOT EXISTS radio_state(id INTEGER PRIMARY KEY,video_id TEXT,started_at INTEGER)').run();
  await db.prepare('INSERT OR REPLACE INTO radio_listeners VALUES (?,?)').bind(client,Date.now()).run();
  await db.prepare('INSERT OR REPLACE INTO radio_state VALUES (1,?,123)').bind(video).run();
  await db.prepare('INSERT OR REPLACE INTO radio_plugin_pairings VALUES (?,?,100)').bind(await sha256(token),client).run();
  await db.prepare('INSERT OR REPLACE INTO radio_skip_votes VALUES (?,?,123,124)').bind(client,video).run();
  const results=[];
  for(const ready of ['false','true','false']){
   const flags={...env,RADIO_HEARTBEAT_SCHEMA_READY:ready,RADIO_MODERATION_SCHEMA_READY:ready,RADIO_SKIP_SCHEMA_READY:ready,RADIO_PAIRING_SCHEMA_READY:ready,CLUE_WALLET_SCHEMA_READY:ready};
   const req=new Request('https://example.test/api/radio/plugin/skip-status',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token,videoId:video,startedAt:123})});
   const response=await handleRadioSkip(req,flags,new URL(req.url),()=>ensureRadioBanTables(flags));
   results.push({status:response.status,cache:response.headers.get('Cache-Control'),body:await response.json()});
  }
  return Response.json(results);
 }
};
