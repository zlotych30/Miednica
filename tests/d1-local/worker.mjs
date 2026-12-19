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
  const voteResults=[];
  const sqlAudit=[];
  await db.prepare('ALTER TABLE radio_state ADD COLUMN current_queue_id INTEGER').run();
  await db.prepare('ALTER TABLE radio_state ADD COLUMN updated_at INTEGER').run();
  await db.prepare('CREATE TABLE radio_queue(id INTEGER PRIMARY KEY,video_id TEXT,status TEXT,queue_position INTEGER)').run();
  for(const ready of ['false','true','false']){
   const flags={...env,RADIO_MODERATION_SCHEMA_READY:ready,RADIO_SKIP_SCHEMA_READY:ready};
   await db.prepare('DELETE FROM radio_skip_votes').run();
   await db.prepare('DELETE FROM radio_listeners').run();
   for(const id of [client,'client-test-456'])await db.prepare('INSERT INTO radio_listeners VALUES (?,?)').bind(id,Date.now()).run();
   await db.prepare('DELETE FROM radio_queue').run();
   await db.prepare("INSERT INTO radio_queue VALUES (1,?,'playing',1),(2,'zyxwvutsrqp','queued',2)").bind(video).run();
   await db.prepare('UPDATE radio_state SET current_queue_id=1,video_id=?,started_at=123 WHERE id=1').bind(video).run();
   let statements=0;
   const countedDB={prepare(sql){statements++;return db.prepare(sql);},batch(items){return db.batch(items);},exec(sql){statements++;return db.exec(sql);}};
   flags.DB=countedDB;
   const vote=async(path,body)=>{
    const req=new Request('https://example.test'+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    const res=await handleRadioSkip(req,flags,new URL(req.url),()=>ensureRadioBanTables(flags));
    return {status:res.status,body:await res.json()};
   };
   const first=await vote('/api/radio/plugin/skip',{token,videoId:video,startedAt:123});
   const duplicate=await vote('/api/radio/plugin/skip',{token,videoId:video,startedAt:123});
   const browser=await vote('/api/radio/skip',{clientId:'client-test-456',videoId:video,startedAt:123});
   sqlAudit.push({ready,statements});
   const state=await db.prepare('SELECT current_queue_id,video_id FROM radio_state WHERE id=1').first();
   const queue=(await db.prepare('SELECT id,status FROM radio_queue ORDER BY id').all()).results;
   const votes=await db.prepare('SELECT COUNT(*) AS count FROM radio_skip_votes').first();
   voteResults.push({first,duplicate,browser,state,queue,votes});
  }
  console.log('D1_LOCAL_VOTE_SQL_AUDIT',JSON.stringify(sqlAudit));
  return Response.json({statusResults:results,voteResults,sqlAudit});
 }
};
