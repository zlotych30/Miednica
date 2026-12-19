/* RuneLite playback telemetry. No timer ownership. */
let radioTelemetryConfirmed=null;
let radioTelemetryPending=false;
const OSRS_RADIO_TELEMETRY = Object.freeze({
 report({player,track,playingState,send}){
if(!player||!track?.video_id)return;try{const id=player.getVideoData&&player.getVideoData().video_id;if(id!==track.video_id)return;const duration=player.getDuration(),currentTime=player.getCurrentTime(),playing=player.getPlayerState()===playingState();if(!Number.isFinite(duration)||duration<=0||!Number.isFinite(currentTime)||currentTime<0)return;const adaptive=window.OSRS_ADAPTIVE_TELEMETRY_ENABLED===true,now=Date.now(),startedAt=Number(track.started_at);
const previous=radioTelemetryConfirmed;
if(adaptive&&radioTelemetryPending)return;
if(adaptive&&previous&&previous.id===id&&previous.startedAt===startedAt&&previous.playing===playing&&previous.duration===duration&&now>=previous.at&&now-previous.at<3000&&Math.abs(currentTime-previous.currentTime-(playing?(now-previous.at)/1000:0))<1.5)return;
if(adaptive)radioTelemetryPending=true;
let request;
try{request=send('/api/radio/plugin/track-progress',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({videoId:id,startedAt:Number(track.started_at),duration,currentTime,playing}),cache:'no-store',keepalive:true});}catch(error){if(adaptive)radioTelemetryPending=false;throw error;}
if(adaptive){Promise.resolve(request).then(response=>{if(response?.ok)radioTelemetryConfirmed={id,startedAt,playing,duration,currentTime,at:now};}).catch(()=>{}).finally(()=>{radioTelemetryPending=false;});}else{request.catch(()=>{});}}catch(_){}
 }
});
