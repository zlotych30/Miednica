/* Playback drift correction. The coordinator retains playback state. */
const OSRS_RADIO_PLAYBACK = Object.freeze({
 sync({player,userEnabled,track,currentVideo,currentStarted,lastDriftCorrectionAt,cooldown,maxDrift,force,expectedPosition,now,playingState,onCorrection}){
  if(!player||!userEnabled||!track?.video_id)return;
  if(!force&&now()-lastDriftCorrectionAt<cooldown)return;
  try{
   const ps=player.getPlayerState?player.getPlayerState():-1;
   if(ps!==playingState())return;
   const loadedId=player.getVideoData&&player.getVideoData().video_id;
   if(loadedId!==track.video_id||currentVideo!==track.video_id||currentStarted!==Number(track.started_at))return;
   const target=expectedPosition(),current=player.getCurrentTime();
   if(Number.isFinite(current)&&Math.abs(current-target)>maxDrift){onCorrection(now());player.seekTo(target,true);}
  }catch(_){}
 }
});
