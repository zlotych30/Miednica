import {test,expect} from '@playwright/test';
test('RuneLite telemetry reports only matching valid tracks',async({page})=>{
 await page.goto('http://127.0.0.1:4173/radio-banned.html');
 await page.addScriptTag({url:'/js/radio-telemetry.js'});
 expect(await page.evaluate(()=>{
 const calls=[],player={getVideoData:()=>({video_id:'v'}),getDuration:()=>100,getCurrentTime:()=>20,getPlayerState:()=>1};
 const opts={player,track:{video_id:'v',started_at:123},playingState:()=>1,send:(url,init)=>{calls.push({url,body:JSON.parse(init.body)});return Promise.resolve()}};
 OSRS_RADIO_TELEMETRY.report({...opts,track:{video_id:'other'}});
 OSRS_RADIO_TELEMETRY.report(opts);
 return calls;
 })).toEqual([{url:'/api/radio/plugin/track-progress',body:{videoId:'v',startedAt:123,duration:100,currentTime:20,playing:true}}]);
});

test('adaptive telemetry throttles stable playback but reports transitions and retries failures',async({page})=>{
 await page.goto('http://127.0.0.1:4173/radio-banned.html');
 await page.addScriptTag({url:'/js/radio-telemetry.js'});
 const result=await page.evaluate(async()=>{
 window.OSRS_ADAPTIVE_TELEMETRY_ENABLED=true;
 let now=10000,pos=20,playing=true,ok=true;
 Date.now=()=>now;
 const calls=[],track={video_id:'v',started_at:123};
 const player={getVideoData:()=>({video_id:track.video_id}),getDuration:()=>100,getCurrentTime:()=>pos,getPlayerState:()=>playing?1:2};
 const opts={player,track,playingState:()=>1,send:(url,init)=>{calls.push(JSON.parse(init.body));return Promise.resolve({ok});}};
 const report=async()=>{OSRS_RADIO_TELEMETRY.report(opts);for(let i=0;i<8;i++)await Promise.resolve();return calls.length;};
 const counts=[await report()];
 now+=1000;pos++;counts.push(await report());
 now+=1000;pos++;counts.push(await report());
 now+=1000;pos++;counts.push(await report());
 playing=false;counts.push(await report());
 playing=true;counts.push(await report());
 pos+=10;counts.push(await report());
 track.video_id='w';track.started_at=456;ok=false;counts.push(await report());
 ok=true;counts.push(await report());
 return counts;
 });
 expect(result).toEqual([1,1,1,2,3,4,5,6,7]);
});
test('adaptive telemetry prevents overlapping sends and recovers after rejection',async({page})=>{
 await page.goto('http://127.0.0.1:4173/radio-banned.html');
 await page.addScriptTag({url:'/js/radio-telemetry.js'});
 expect(await page.evaluate(async()=>{
 window.OSRS_ADAPTIVE_TELEMETRY_ENABLED=true;
 let calls=0,reject;
 const player={getVideoData:()=>({video_id:'v'}),getDuration:()=>100,getCurrentTime:()=>20,getPlayerState:()=>1};
 const opts={player,track:{video_id:'v',started_at:123},playingState:()=>1,send:()=>{calls++;return new Promise((resolve,r)=>{reject=r;});}};
 OSRS_RADIO_TELEMETRY.report(opts);OSRS_RADIO_TELEMETRY.report(opts);
 const pending=calls;reject(Error('network'));for(let i=0;i<8;i++)await Promise.resolve();
 OSRS_RADIO_TELEMETRY.report(opts);return {pending,recovered:calls};
 })).toEqual({pending:1,recovered:2});
});
