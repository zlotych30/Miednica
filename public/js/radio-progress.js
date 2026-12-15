/* Progress display, independent of polling and playback lifecycle. */
const OSRS_RADIO_PROGRESS = Object.freeze({
 paint({player,track,$,fmt}){if(!player||!track?.video_id)return;try{const dur=player.getDuration(),cur=player.getCurrentTime();$('radioTime').textContent=fmt(cur)+' / '+fmt(dur);$('radioProgress').style.width=(dur?Math.min(100,cur/dur*100):0)+'%';}catch(e){}}
});
