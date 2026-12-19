import assert from 'node:assert/strict';
import WebSocket from 'ws';
const base='http://127.0.0.1:8801';
const clients=[];
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const id='fixture-client-123';
async function request(path,body,status=200,headers={}){
 const response=await fetch(base+path,body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body)});
 const text=await response.text();
 assert.equal(response.status,status,path+': '+text);
 return JSON.parse(text);
}
function connect(origin=base){
 return new Promise((resolve,reject)=>{
  const ws=new WebSocket('ws://127.0.0.1:8801/api/realtime',{origin,handshakeTimeout:5000});
  clients.push(ws);
  const messages=[];ws.on('message',data=>messages.push(JSON.parse(data.toString())));
  ws.once('open',()=>resolve({ws,messages}));ws.once('error',reject);
 });
}
async function expectTopic(client,topic){
 const end=Date.now()+5000;
 while(!client.messages.length&&Date.now()<end)await sleep(25);
 assert.deepEqual(client.messages.shift(),{version:1,type:'invalidate',topic});
}
const getRadio=()=>request('/api/radio?clientId='+id);
try{
 const page=await fetch(base+'/');assert.equal(page.status,200);
 const html=await page.text();assert.ok(html.includes('OSRS_REALTIME_RADIO_ENABLED=true'));
 assert.equal((await fetch(base+'/js/realtime-client.js')).status,200);
 assert.equal((await fetch(base+'/api/realtime')).status,426);
 assert.ok([404,405].includes((await fetch(base+'/__test/publish?topic=radio',{method:'POST'})).status));
 await assert.rejects(connect('http://foreign.test'),/403/);
 const [a,b]=await Promise.all([connect(),connect()]);
 assert.deepEqual(await request('/api/radio/listeners',{clientId:id,enabled:true}),{success:true,count:1});
 await Promise.all([expectTopic(a,'radio'),expectTopic(b,'radio')]);
 const initial=await getRadio();assert.equal(initial.state.video_id,'abcdefghijk');assert.equal(initial.state.started_at,123);assert.equal(initial.listenerCount,1);
 assert.deepEqual(initial.queue.map(x=>x.videoId),['lmnopqrstuv','12345678901']);
 assert.deepEqual(await request('/api/radio/advance',{videoId:'abcdefghijk',startedAt:124},409),{success:false,stale:true});
 await sleep(350);assert.deepEqual(a.messages,[]);assert.deepEqual(b.messages,[]);
 assert.deepEqual(await request('/api/radio/advance',{videoId:'abcdefghijk',startedAt:123}),{success:true});
 await Promise.all([expectTopic(a,'radio'),expectTopic(b,'radio')]);
 const state=await getRadio();assert.equal(state.state.video_id,'lmnopqrstuv');
 assert.deepEqual(state.queue.map(x=>x.videoId),['12345678901']);
 b.ws.terminate();
 assert.deepEqual(await request('/api/radio/advance',{videoId:state.state.video_id,startedAt:state.state.started_at}),{success:true});
 await expectTopic(a,'radio');
 const recovered=await connect();
 const latest=await getRadio();assert.equal(latest.state.video_id,'12345678901');assert.deepEqual(latest.queue,[]);
 assert.deepEqual(await request('/api/radio/listeners',{clientId:id,enabled:false}),{success:true,count:0});
 await Promise.all([expectTopic(a,'radio'),expectTopic(recovered,'radio')]);
 const ended=await getRadio();assert.equal(ended.state?.video_id??null,null);assert.equal(ended.listenerCount,0);
 const plugin=await request('/api/radio/plugin/events?after=0');assert.equal(typeof plugin.cursor,'number');assert.ok(plugin.events.some(x=>x.message==='Imprezka dobiegla konca... :('));
 const cursor=await request('/api/radio/plugin/events?after='+plugin.cursor);assert.deepEqual(cursor,{events:[],cursor:plugin.cursor});
 const denied=await request('/api/chat',{content:'denied'},401);assert.equal(typeof denied.error,'string');
 await sleep(350);assert.deepEqual(a.messages,[]);assert.deepEqual(recovered.messages,[]);
 assert.deepEqual(await request('/api/chat',{content:'Synthetic realtime message',asAdmin:true},200,{Cookie:'__Host-admin_session=fixture-admin-token'}),{success:true});
 await Promise.all([expectTopic(a,'chat'),expectTopic(recovered,'chat')]);
 const chat=await request('/api/chat');assert.ok(chat.some(m=>m.content==='Synthetic realtime message'));
 console.log('REALTIME_FULL_WORKER_AUDIT '+JSON.stringify({realWorker:true,localD1:true,advance:true,staleRejected:true,multipleSockets:true,reconnectSnapshot:true,listenerCleanup:true,pluginEventsContract:true,chatMutation:true,unauthorizedChatRejected:true,foreignOriginRejected:true,testEndpointAbsent:true}));
}finally{for(const ws of clients)ws.terminate();}
