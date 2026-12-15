import {test,expect} from '@playwright/test';
test('playback drift correction respects cooldown and track identity',async({page})=>{
 await page.goto('http://127.0.0.1:4173/radio-banned.html');
 await page.addScriptTag({url:'/js/radio-playback.js'});
 expect(await page.evaluate(()=>{
 const calls=[],player={getPlayerState:()=>1,getVideoData:()=>({video_id:'v'}),getCurrentTime:()=>2,seekTo:(...a)=>calls.push(a)};
 const opts={player,userEnabled:true,track:{video_id:'v',started_at:1},currentVideo:'v',currentStarted:1,lastDriftCorrectionAt:0,cooldown:1000,maxDrift:3,expectedPosition:()=>10,now:()=>2000,playingState:()=>1,onCorrection:t=>calls.push(t)};
 OSRS_RADIO_PLAYBACK.sync({...opts,lastDriftCorrectionAt:1900});
 OSRS_RADIO_PLAYBACK.sync({...opts,currentVideo:'other'});
 OSRS_RADIO_PLAYBACK.sync(opts);
 return calls;
 })).toEqual([2000,[10,true]]);
});
