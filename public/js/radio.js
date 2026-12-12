(function(){
 const $=id=>document.getElementById(id),dock=$('mennicaRadioDock'),toggle=$('mennicaRadioToggle'),form=$('mennicaRadioAddForm');if(!dock||!form)return;
 let player=null,userEnabled=false,isAdmin=false,currentVideo='',currentStarted=0,pendingSeek=null,lastDriftCorrectionAt=0,refreshInFlight=false,clockOffset=0,bestRtt=Infinity,bestRttAt=0,state={state:null,queue:[]};
 const powerButton=$('radioPowerBtn'),powerIndicator=$('radioPowerIndicator');
 const listenerCount=$('radioListenerCount'),onlineStatus=$('mennicaRadioOnlineStatus');
 let listenerClientId='';
 try{listenerClientId=sessionStorage.getItem('mennicaRadioListenerId')||'';if(!listenerClientId){listenerClientId=(crypto.randomUUID?crypto.randomUUID():('mr-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2)));sessionStorage.setItem('mennicaRadioListenerId',listenerClientId);}}catch(_){listenerClientId='mr-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);}
 function paintRadioPower(){if(!powerButton||!powerIndicator)return;powerButton.setAttribute('aria-pressed',String(userEnabled));powerButton.setAttribute('aria-label',userEnabled?'Wyłącz radio':'Włącz radio');powerButton.querySelector('.mennica-radio-power-label').textContent=userEnabled?'Wyłącz radio':'Włącz radio';powerIndicator.dataset.state=userEnabled?'on':'off';powerIndicator.setAttribute('aria-label',userEnabled?'Radio włączone':'Radio wyłączone');powerIndicator.title=userEnabled?'Radio włączone':'Radio wyłączone';}
 
 const dancerHost=$('radioDancers');
 const dancerArt=[
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 84"><path fill="#174b9b" d="M12 19 24 2 47 7 55 25 46 32 17 30Z"/><path fill="#2c69c2" d="M17 25 47 23 54 62 45 80 32 76 25 58 13 77 3 73 12 48Z"/><path fill="#e2c38c" d="M24 24h18v18H24z"/><path fill="#d9d4c8" d="M22 39 42 39 35 58 27 58Z"/><path fill="#59412b" d="M24 12 44 12 47 22 20 22Z"/><path fill="#e0b32e" d="M7 3h7v75H7zM3 3h15v5H3z"/><path fill="#3a2418" d="M26 30h4v3h-4zm10 0h4v3h-4z"/></svg>',
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 84"><path fill="#315c24" d="M10 15 31 1 54 17 49 34 15 34Z"/><path fill="#477a32" d="M17 23 46 22 52 63 43 80 31 72 22 81 10 76 15 47Z"/><path fill="#c6a879" d="M23 23h18v17H23z"/><path fill="#26351d" d="M19 18 31 5 49 19 43 25 22 26Z"/><path fill="#6a4828" d="M15 39 6 54 12 58 24 46 42 46 53 60 59 55 48 36Z"/><path fill="#8a5b2c" d="M52 5h4v70h-4zM48 5h12v4H48z"/><path fill="#211a12" d="M26 30h4v3h-4zm10 0h4v3h-4z"/></svg>',
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 84"><path fill="#a72d20" d="M12 18 20 4 43 4 54 18 48 30 16 30Z"/><path fill="#bd3826" d="M15 25 49 25 53 61 43 80 31 74 20 81 9 75Z"/><path fill="#e2b83d" d="M19 22 45 22 42 42 22 42Z"/><path fill="#e4c28b" d="M24 25h16v16H24z"/><path fill="#8d1f18" d="M21 45 43 45 40 68 24 68Z"/><path fill="#d9aa32" d="M5 8h7v64H5zM2 8h13v6H2zM51 9h7v61h-7z"/><path fill="#38251a" d="M26 31h4v3h-4zm9 0h4v3h-4z"/></svg>',
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 84"><path fill="#38264f" d="M9 19 23 2 46 5 57 21 47 32 15 31Z"/><path fill="#211d2b" d="M17 25 47 23 52 64 44 81 31 73 20 81 10 75 14 48Z"/><path fill="#6b4c8e" d="M20 17 31 5 48 17 44 25 19 26Z"/><path fill="#b89570" d="M24 25h17v16H24z"/><path fill="#16131c" d="M21 40 44 40 37 58 27 58Z"/><path fill="#bfc4ce" d="M6 4h5v70H6zM2 4h13v5H2zM50 10h5v62h-5z"/><path fill="#211a12" d="M27 31h4v3h-4zm9 0h4v3h-4z"/></svg>',
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 84"><path fill="#e4dfc9" d="M11 18 22 3 45 3 55 19 47 31 15 31Z"/><path fill="#f1e7c9" d="M17 24 47 24 53 63 44 80 31 73 20 81 10 75 14 48Z"/><path fill="#c9a64a" d="M20 21 44 21 42 27 22 27Z"/><path fill="#c9a879" d="M24 26h17v16H24z"/><path fill="#d4ae43" d="M20 43 44 43 41 67 23 67Z"/><path fill="#8c713c" d="M7 4h6v72H7zM3 4h14v5H3z"/><path fill="#d5d9df" d="M51 4h5v72h-5zM47 4h13v5H47z"/><path fill="#241b12" d="M27 31h4v3h-4zm9 0h4v3h-4z"/></svg>'
 ];
 function paintDancers(count){
  if(!dancerHost)return;
  const amount=Math.min(5,Math.max(0,Number(count)||0));
  dancerHost.replaceChildren();
  for(let i=0;i<amount;i++){
   const img=document.createElement('img');img.className='mennica-radio-dancer';img.alt='';
   img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(dancerArt[i]);
   img.style.left=(amount===1?50:(i/(amount-1))*100)+'%';
   img.style.transform='translateX(-50%)';
   dancerHost.appendChild(img);
  }
 }

 function paintListenerStatus(count){const n=Math.max(0,Number(count)||0);if(listenerCount)listenerCount.textContent=String(n);paintDancers(n);if(onlineStatus){const online=n>0;onlineStatus.textContent=online?'RADIO ONLINE':'RADIO OFFLINE';onlineStatus.dataset.state=online?'online':'offline';onlineStatus.setAttribute('aria-label',online?'Radio online — aktywni słuchacze: '+n:'Radio offline — brak aktywnych słuchaczy');}} async function reportListenerPresence(){try{const r=await fetch('/api/radio/listeners',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({clientId:listenerClientId,enabled:userEnabled}),cache:'no-store'});if(!r.ok)return;const d=await r.json();paintListenerStatus(d.count);}catch(_){}}
 function setRadioEnabled(enabled){userEnabled=!!enabled;paintRadioPower();reportListenerPresence();if(!player)return;if(!userEnabled){try{player.pauseVideo();}catch(_){}return;}if(!state.state?.video_id)return;try{const loadedId=player.getVideoData&&player.getVideoData().video_id;if(loadedId!==state.state.video_id||currentVideo!==state.state.video_id||currentStarted!==Number(state.state.started_at)){startTrack(state.state);return;}const target=expectedPosition();const current=player.getCurrentTime?player.getCurrentTime():0;if(Number.isFinite(current)&&Math.abs(current-target)>1.5){lastDriftCorrectionAt=Date.now();player.seekTo(target,true);}player.playVideo();}catch(_){startTrack(state.state);}}
 paintRadioPower();
 powerButton?.addEventListener('click',()=>setRadioEnabled(!userEnabled));
 const feedback=(m,err=false)=>{const e=$('radioFeedback');e.textContent=m;e.style.color=err?'#ff9b80':'#cbb78f';};
 async function readApi(r){
  const raw=await r.text();
  let data={};
  if(raw.trim()){try{data=JSON.parse(raw);}catch(_){throw Error('Serwer zwrócił nieprawidłową odpowiedź (HTTP '+r.status+', '+(r.headers.get('content-type')||'brak Content-Type')+'). Sprawdź wdrożenie Workera i trasę /api/radio.');}}
  if(!r.ok)throw Error(data.error||('Błąd serwera HTTP '+r.status+'. Sprawdź, czy Worker Mennica Radio jest wdrożony.'));
  if(!raw.trim())throw Error('Serwer zwrócił pustą odpowiedź (HTTP '+r.status+'). Najpewniej endpoint /api/radio nie jest obsługiwany przez aktualnie wdrożonego Workera.');
  return data;
 }
 const fmt=v=>{v=Math.max(0,Math.floor(Number(v)||0));return String(Math.floor(v/60)).padStart(2,'0')+':'+String(v%60).padStart(2,'0');};
 function expectedPosition(){const t=state.state;if(!t?.video_id)return 0;if(t.paused&&t.paused_at)return Math.max(0,(Number(t.paused_at)-Number(t.started_at))/1000);return Math.max(0,(Date.now()+clockOffset-Number(t.started_at))/1000);}
  const DRIFT_MAX=1.5,DRIFT_COOLDOWN=4000;
  function syncPlayback(force){if(!player||!userEnabled||!state.state?.video_id)return;if(!force&&Date.now()-lastDriftCorrectionAt<DRIFT_COOLDOWN)return;try{const ps=player.getPlayerState?player.getPlayerState():-1;if(ps!==YT.PlayerState.PLAYING)return;const loadedId=player.getVideoData&&player.getVideoData().video_id;if(loadedId!==state.state.video_id||currentVideo!==state.state.video_id||currentStarted!==Number(state.state.started_at))return;const target=expectedPosition(),current=player.getCurrentTime();if(Number.isFinite(current)&&Math.abs(current-target)>DRIFT_MAX){lastDriftCorrectionAt=Date.now();player.seekTo(target,true);}}catch(_){}}
  function startTrack(t){if(!player||!t)return;const id=String(t.video_id||''),started=Number(t.started_at);if(!id||!Number.isFinite(started))return;if(currentVideo===id&&currentStarted===started){const loadedId=player.getVideoData&&player.getVideoData().video_id;const ps=player.getPlayerState?player.getPlayerState():-1;if(loadedId===id||pendingSeek?.videoId===id||ps===YT.PlayerState.PLAYING||ps===YT.PlayerState.BUFFERING||ps===YT.PlayerState.CUED||ps===YT.PlayerState.UNSTARTED)return;}const offset=expectedPosition();currentVideo=id;currentStarted=started;lastDriftCorrectionAt=0;pendingSeek={videoId:id,seconds:offset};player.loadVideoById({videoId:id,startSeconds:offset});}
 function resumeLocalPlayback(){if(!player||!state.state||!state.state.video_id)return;const loadedId=player.getVideoData&&player.getVideoData().video_id;if(loadedId!==state.state.video_id){startTrack(state.state);return;}const ps=player.getPlayerState?player.getPlayerState():-1;if(ps===YT.PlayerState.PAUSED||ps===YT.PlayerState.CUED||ps===YT.PlayerState.UNSTARTED){player.playVideo();}}
 function render(d){
  state=d||{state:null,queue:[]};state._receivedAt=Date.now();
  const t=state.state&&state.state.video_id?state.state:null;
  $('radioCurrentTitle').textContent=t?.title||'Brak odtwarzanego utworu';
  $('radioCurrentBy').textContent=t?'Dodał: '+(t.requested_by||'Gość')+' • YouTube':'Dodaj pierwszy utwór do radia';
  const removeCurrent=$('radioRemoveCurrentBtn');if(removeCurrent){removeCurrent.hidden=!isAdmin||!t;removeCurrent.disabled=!isAdmin||!t;}
  if(Number.isFinite(Number(state.listenerCount)))paintListenerStatus(state.listenerCount);
  const list=$('radioQueueList');list.replaceChildren();
  state.queue.forEach((q,i)=>{
   const row=document.createElement('div');row.className='mennica-radio-queue-row';row.classList.toggle('is-admin',isAdmin);
   const number=document.createElement('span');number.className='mennica-radio-queue-number';number.textContent=String(i+1).padStart(2,'0');
   const details=document.createElement('div');details.className='mennica-radio-queue-details';
   const title=document.createElement('strong');title.textContent=q.title;
   const by=document.createElement('small');by.textContent='Dodano przez: '+(q.requestedBy||'Nieznany');details.append(title,by);row.append(number,details);
   const vote=document.createElement('button');vote.type='button';vote.className='mennica-radio-queue-skip'+(q.skipVotedByMe?' is-voted':'');vote.disabled=!userEnabled||Number(state.listenerCount)<1||!!q.skipVotedByMe;vote.setAttribute('aria-pressed',String(!!q.skipVotedByMe));vote.title=q.skipVotedByMe?'Twój głos został oddany':'Głosuj za usunięciem tego utworu z kolejki';vote.innerHTML='<span>SKIP</span><small>'+(Number(q.skipVoteCount)||0)+'/'+(Number(state.listenerCount)||0)+'</small>';vote.addEventListener('click',()=>voteQueueSong(q.id));row.append(vote);
   if(isAdmin){const b=document.createElement('button');b.type='button';b.className='mennica-radio-queue-delete';b.textContent='Usuń';b.title='Usuń ten utwór z kolejki';b.setAttribute('aria-label','Usuń '+q.title+' z kolejki');b.addEventListener('click',()=>removeSong(q.id));row.append(b);}
   list.append(row);
  });
  const skipBtn=$('radioSkipBtn'),skipVotes=Number(state.skipVoteCount)||0,skipTotal=Number(state.listenerCount)||0,hasVoted=!!state.skipVotedByMe;
  skipBtn.disabled=!userEnabled||!t||skipTotal<1||hasVoted;
  skipBtn.classList.toggle('is-voted',hasVoted);skipBtn.setAttribute('aria-pressed',String(hasVoted));
  skipBtn.title=hasVoted?'Twój głos został oddany':'Głosuj za pominięciem bieżącego utworu';
  $('radioSkipVotes').textContent=skipVotes+'/'+skipTotal;
  const artWrap=$('radioYoutubePlayer')?.parentElement;
  if(t){
   artWrap?.classList.remove('is-empty');
   if(t.video_id!==currentVideo||Number(t.started_at)!==currentStarted){if(userEnabled&&player)startTrack(t);}
  }else{
   currentVideo='';currentStarted=0;pendingSeek=null;
   artWrap?.classList.add('is-empty');
   if(player){try{player.stopVideo();player.clearVideo();}catch(_){}}
   $('radioTime').textContent='--:-- / --:--';$('radioProgress').style.width='0%';
  }
 }
 async function refresh(){if(refreshInFlight)return;refreshInFlight=true;try{const t0=Date.now(),r=await fetch('/api/radio?clientId='+encodeURIComponent(listenerClientId),{cache:'no-store'}),t1=Date.now(),d=await readApi(r);if(Number.isFinite(Number(d.serverNow))){const rtt=t1-t0,off=Number(d.serverNow)-(t0+t1)/2;if(rtt<=bestRtt*1.2||t1-bestRttAt>60000){if(rtt<bestRtt||t1-bestRttAt>60000)bestRtt=rtt;bestRttAt=t1;clockOffset=off;}}render(d);}catch(e){feedback(e.message,true);}finally{refreshInFlight=false;}}
 async function removeSong(id){if(!confirm('Usunąć ten utwór z kolejki?'))return;try{const r=await fetch('/api/radio/admin',{method:'DELETE',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({id})}),d=await readApi(r);feedback('Usunięto utwór z kolejki.');await refresh();}catch(e){feedback(e.message,true);}}
 async function removeCurrentSong(){if(!isAdmin||!state.state?.video_id)return;if(!confirm('Usunąć aktualnie odtwarzany utwór i przejść do następnego?'))return;const b=$('radioRemoveCurrentBtn');if(b)b.disabled=true;try{const r=await fetch('/api/radio/admin',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'remove-current'})}),d=await readApi(r);feedback(d.next?'Usunięto aktualny utwór. Odtwarzam następny.':'Usunięto aktualny utwór. Radio czeka na kolejny.');await refresh();}catch(e){feedback(e.message,true);await refresh();}finally{if(b)b.disabled=false;}}
 async function autoAdvance(){if(!state.state?.video_id)return;await fetch('/api/radio/advance',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({videoId:state.state.video_id,startedAt:Number(state.state.started_at)})});await refresh();}
 window.onYouTubeIframeAPIReady=function(){player=new YT.Player('radioYoutubePlayer',{width:'200',height:'113',videoId:'',playerVars:{playsinline:1,rel:0,controls:0,disablekb:1,fs:0,iv_load_policy:3},events:{onReady:()=>{player.setVolume(Number($('radioVolume').value));if(userEnabled&&state.state?.video_id){const loadedId=player.getVideoData&&player.getVideoData().video_id;if(loadedId!==state.state.video_id)startTrack(state.state);}else{ $('radioYoutubePlayer')?.parentElement?.classList.add('is-empty');try{player.stopVideo();player.clearVideo();}catch(_){}}},onStateChange:e=>{if(e.data===YT.PlayerState.PLAYING){if(pendingSeek&&player&&player.getVideoData&&player.getVideoData().video_id===pendingSeek.videoId){pendingSeek=null;setTimeout(()=>syncPlayback(true),400);}else if(!pendingSeek)setTimeout(()=>syncPlayback(true),400);}if(e.data===YT.PlayerState.ENDED)autoAdvance();},onError:()=>feedback('Nie można odtworzyć tego filmu. Spróbuj innego linku.',true)}});};
 $('radioRemoveCurrentBtn')?.addEventListener('click',removeCurrentSong);
 $('radioVolume').addEventListener('input',e=>{const volume=Number(e.target.value);$('radioVolumeValue').textContent=volume+'%';if(player)player.setVolume(volume);});
 async function voteQueueSong(queueId){try{const r=await fetch('/api/radio/queue-skip',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({clientId:listenerClientId,queueId})}),d=await readApi(r);feedback(d.removed?'Wszyscy słuchacze zagłosowali — utwór usunięty z kolejki.':'Głos oddany: '+d.votes+'/'+d.listeners);await refresh();}catch(e){feedback(e.message,true);await refresh();}}
 $('radioSkipBtn').addEventListener('click',async()=>{if(!userEnabled||!state.state?.video_id)return;const b=$('radioSkipBtn');b.disabled=true;try{const r=await fetch('/api/radio/skip',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({clientId:listenerClientId,videoId:state.state.video_id,startedAt:Number(state.state.started_at)})}),d=await readApi(r);feedback(d.skipped?'Wszyscy słuchacze zagłosowali — pomijam utwór.':'Głos oddany: '+d.votes+'/'+d.listeners);await refresh();}catch(e){feedback(e.message,true);await refresh();}});
 form.addEventListener('submit',async e=>{e.preventDefault();const input=$('mennicaRadioUrl'),nickInput=$('mennicaRadioNick'),btn=$('radioAddBtn'),url=input.value.trim(),requestedBy=nickInput.value.trim();if(requestedBy.length<2){feedback('Wpisz nick (minimum 2 znaki).',true);nickInput.focus();return;}if(!url){feedback('Wklej link do YouTube.',true);input.focus();return;}btn.disabled=true;feedback('Sprawdzam film YouTube...');try{const r=await fetch('/api/radio',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url,requestedBy})}),d=await readApi(r);input.value='';feedback('Dodano do kolejki: '+d.title);await refresh();}catch(e){feedback(e.message,true);}finally{btn.disabled=false;}});
 toggle.addEventListener('click',()=>{const c=dock.classList.toggle('collapsed');toggle.textContent=c?'+':'−';toggle.setAttribute('aria-expanded',String(!c));toggle.setAttribute('aria-label',c?'Rozwiń radio':'Zwiń radio');});
 async function refreshAdmin(){try{const r=await fetch('/api/admin/status',{cache:'no-store',credentials:'same-origin'}),d=await readApi(r);const wasAdmin=isAdmin;isAdmin=!!d.isDJ;if(wasAdmin!==isAdmin)render(state);}catch(e){feedback(e.message,true);}}
 paintRadioPower();reportListenerPresence();refreshAdmin().then(refresh);setInterval(refresh,3000);setInterval(refreshAdmin,10000);setInterval(reportListenerPresence,15000);
 setInterval(()=>{if(!player||!state.state?.video_id)return;try{const dur=player.getDuration(),cur=player.getCurrentTime();$('radioTime').textContent=fmt(cur)+' / '+fmt(dur);$('radioProgress').style.width=(dur?Math.min(100,cur/dur*100):0)+'%';}catch(e){}},250);
 setInterval(()=>syncPlayback(),2000);
})();
