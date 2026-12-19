import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {handleRadioTelemetry} from '../src/routes/radio-telemetry.mjs';
import {telemetryReporterSchema,telemetryReporterRollback} from '../scripts/radio-telemetry-reporter-schema.mjs';

const videoId='abcdefghijk',startedAt=123,url=new URL('https://example.test/api/radio/plugin/track-progress');
function fixture(on){
 const db=new DatabaseSync(':memory:');
 db.exec("CREATE TABLE radio_state(id INTEGER PRIMARY KEY, video_id TEXT, started_at INTEGER, current_queue_id INTEGER); INSERT INTO radio_state VALUES(1,'abcdefghijk',123,1); CREATE TABLE radio_queue(id INTEGER PRIMARY KEY,title TEXT); INSERT INTO radio_queue VALUES(1,'Test'); CREATE TABLE radio_plugin_track_progress(id INTEGER PRIMARY KEY,video_id TEXT,started_at INTEGER,duration REAL,current_time REAL,playing INTEGER,updated_at INTEGER)");
 db.exec(telemetryReporterSchema);
 let writes=0,requests=0;
 const env={RADIO_TELEMETRY_SCHEMA_READY:'true',RADIO_TELEMETRY_REPORTER_READY:String(on),DB:{prepare(sql){
  const stmt=db.prepare(sql);let params=[];
  return {bind(...args){params=args;return this;},first:async()=>stmt.get(...params),run:async()=>{const result=stmt.run(...params);writes+=Number(result.changes);return {meta:{changes:Number(result.changes)}};}};
 }}};
 return {db,env,metrics:()=>({writes,requests}),async send(path,options){
  requests++;
  return handleRadioTelemetry(new Request(new URL(path,url),{...options,headers:{...options.headers,Origin:url.origin}}),env,new URL(path,url));
 }};
}
const browserCode=readFileSync(new URL('../public/js/radio-telemetry.js',import.meta.url),'utf8');
function browser(f,index,on,clock){
 const reporterId='test-reporter-'+String(index).padStart(4,'0'),ctx={window:{OSRS_ADAPTIVE_TELEMETRY_ENABLED:true,OSRS_GLOBAL_TELEMETRY_ENABLED:on},Date:{now:clock},AbortController,setTimeout,clearTimeout};
 vm.createContext(ctx);
 vm.runInContext(browserCode+';globalThis.telemetry=OSRS_RADIO_TELEMETRY',ctx);
 return {report(playing=true,enabled=true){ctx.telemetry.report({player:{getVideoData:()=>({video_id:videoId}),getDuration:()=>300,getCurrentTime:()=>clock()/1000-1000,getPlayerState:()=>playing?1:2},track:{video_id:videoId,started_at:startedAt},playingState:()=>1,send:f.send,reporterId,enabled});}};
}
const settle=()=>new Promise(r=>setImmediate(r));
test('actual telemetry SQL and actual browser code, five sizes, stable 30 seconds; lease expiry and legacy rollback',async()=>{
 const realNow=Date.now;
 let now=1000000;Date.now=()=>now;
 try{
  for(const size of [1,10,25,50,100]){
   const results=[];
   for(const on of [false,true]){
    const f=fixture(on),clients=Array.from({length:size},(_,i)=>browser(f,i,on,()=>now));
    now=1000000;
    for(let second=0;second<30;second++){
     now=1000000+second*1000;
     for(const c of clients)c.report();
     // Response clone/body parsing and promise chains must settle.
     for(let i=0;i<4;i++)await settle();
    }
    const metric=f.metrics();results.push(metric);
    const row=f.db.prepare('SELECT * FROM radio_plugin_track_progress').get();
    assert.equal(row.playing,1);assert.ok(row.updated_at>=1026000);
    if(on&&size>1){
     const owner=row.reporter_id;
     now+=12000;
     const c=clients[owner.endsWith('0000')?1:0];
     c.report();for(let i=0;i<4;i++)await settle();
     const next=f.db.prepare('SELECT * FROM radio_plugin_track_progress').get();
     assert.notEqual(next.reporter_id,owner);assert.equal(next.updated_at,now);
    }
    f.env.RADIO_TELEMETRY_REPORTER_READY='false';
    f.db.exec(telemetryReporterRollback);
    const res=await f.send(url.pathname,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({videoId,startedAt,duration:300,currentTime:30,playing:true})});
    assert.deepEqual(await res.json(),{success:true});
    const get=new URL('/api/radio/plugin/current-track',url);
    const snapshot=await handleRadioTelemetry(new Request(get),f.env,get);
    assert.deepEqual(Object.keys(await snapshot.json()),['videoId','startedAt','title','duration','currentTime','playing','progressUpdatedAt']);
    f.db.close();
   }
   assert.equal(results[0].writes,size*10);
   assert.equal(results[0].requests,size*10);
   assert.equal(results[1].writes,10);
   assert.ok(results[1].requests<=10+(size-1)*4);
   console.log('RADIO_REPORTER_LOAD '+JSON.stringify({size,before:results[0],after:results[1]}));
  }
 }finally{Date.now=realNow;}
});
