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
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 64" shape-rendering="crispEdges"><path fill="#33251a" d="M6 48h9v4H6zm-4 4h8v3H2zM65 47h8v3h-8zm7 3h7v3h-7z"/><path fill="#77716a" d="M19 30 27 19 47 17 61 24 68 37 60 49 34 52 17 43Z"/><path fill="#a29a8d" d="M25 25 30 15 37 22 43 15 48 24 60 27 66 39 58 47 34 48 22 40Z"/><path fill="#b9b0a1" d="M28 29 38 24 55 29 60 38 53 44 33 44 24 38Z"/><path fill="#8d857b" d="M22 30 12 23 8 27 17 39 25 38Z"/><path fill="#b9b0a1" d="M59 27 70 17 76 20 68 34Z"/><path fill="#c6bbaa" d="M69 18 73 8 78 7 80 13 76 22Z"/><path fill="#d8cfc0" d="M75 10 82 4 86 5 82 12Z"/><path fill="#33251a" d="M75 25h4v4h-4z"/><path fill="#e8c66d" d="M83 29h5v4h-5z"/><path fill="#4a3325" d="M30 46h8v10h-8zm22-1h8v10h-8z"/><path fill="#d8cfc0" d="M29 54h10v4H29zm21 0h11v4H50z"/><path fill="#a29a8d" d="M10 31 2 28 3 25 15 28Z"/><path fill="#5a4636" d="M37 18 41 13 44 18Z"/></svg>',
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 64" shape-rendering="crispEdges"><path fill="#33251a" d="M6 48h9v4H6zm-4 4h8v3H2zM65 47h8v3h-8zm7 3h7v3h-7z"/><path fill="#8c7862" d="M19 30 27 19 47 17 61 24 68 37 60 49 34 52 17 43Z"/><path fill="#b49a7b" d="M25 25 30 15 37 22 43 15 48 24 60 27 66 39 58 47 34 48 22 40Z"/><path fill="#c9ad8b" d="M28 29 38 24 55 29 60 38 53 44 33 44 24 38Z"/><path fill="#8c7862" d="M22 30 12 23 8 27 17 39 25 38Z"/><path fill="#b49a7b" d="M59 27 70 17 76 20 68 34Z"/><path fill="#d2b995" d="M69 18 73 8 78 7 80 13 76 22Z"/><path fill="#e1d1b6" d="M75 10 82 4 86 5 82 12Z"/><path fill="#33251a" d="M75 25h4v4h-4z"/><path fill="#e8c66d" d="M83 29h5v4h-5z"/><path fill="#59412d" d="M30 46h8v10h-8zm22-1h8v10h-8z"/><path fill="#e1d1b6" d="M29 54h10v4H29zm21 0h11v4H50z"/><path fill="#8c7862" d="M10 31 2 28 3 25 15 28Z"/><path fill="#6b5138" d="M37 18 41 13 44 18Z"/></svg>',
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 64" shape-rendering="crispEdges"><path fill="#33251a" d="M6 48h9v4H6zm-4 4h8v3H2zM65 47h8v3h-8zm7 3h7v3h-7z"/><path fill="#6c6862" d="M19 30 27 19 47 17 61 24 68 37 60 49 34 52 17 43Z"/><path fill="#99938a" d="M25 25 30 15 37 22 43 15 48 24 60 27 66 39 58 47 34 48 22 40Z"/><path fill="#c1b9ad" d="M28 29 38 24 55 29 60 38 53 44 33 44 24 38Z"/><path fill="#6c6862" d="M22 30 12 23 8 27 17 39 25 38Z"/><path fill="#99938a" d="M59 27 70 17 76 20 68 34Z"/><path fill="#c1b9ad" d="M69 18 73 8 78 7 80 13 76 22Z"/><path fill="#e1ddd5" d="M75 10 82 4 86 5 82 12Z"/><path fill="#33251a" d="M75 25h4v4h-4z"/><path fill="#e8c66d" d="M83 29h5v4h-5z"/><path fill="#45403a" d="M30 46h8v10h-8zm22-1h8v10h-8z"/><path fill="#e1ddd5" d="M29 54h10v4H29zm21 0h11v4H50z"/><path fill="#6c6862" d="M10 31 2 28 3 25 15 28Z"/><path fill="#5a5148" d="M37 18 41 13 44 18Z"/></svg>',
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 64" shape-rendering="crispEdges"><path fill="#33251a" d="M6 48h9v4H6zm-4 4h8v3H2zM65 47h8v3h-8zm7 3h7v3h-7z"/><path fill="#765e4c" d="M19 30 27 19 47 17 61 24 68 37 60 49 34 52 17 43Z"/><path fill="#a8896d" d="M25 25 30 15 37 22 43 15 48 24 60 27 66 39 58 47 34 48 22 40Z"/><path fill="#c5a487" d="M28 29 38 24 55 29 60 38 53 44 33 44 24 38Z"/><path fill="#765e4c" d="M22 30 12 23 8 27 17 39 25 38Z"/><path fill="#a8896d" d="M59 27 70 17 76 20 68 34Z"/><path fill="#d1b79b" d="M69 18 73 8 78 7 80 13 76 22Z"/><path fill="#ead7c2" d="M75 10 82 4 86 5 82 12Z"/><path fill="#33251a" d="M75 25h4v4h-4z"/><path fill="#e8c66d" d="M83 29h5v4h-5z"/><path fill="#59412d" d="M30 46h8v10h-8zm22-1h8v10h-8z"/><path fill="#ead7c2" d="M29 54h10v4H29zm21 0h11v4H50z"/><path fill="#765e4c" d="M10 31 2 28 3 25 15 28Z"/><path fill="#6b5138" d="M37 18 41 13 44 18Z"/></svg>',
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 64" shape-rendering="crispEdges"><path fill="#33251a" d="M6 48h9v4H6zm-4 4h8v3H2zM65 47h8v3h-8zm7 3h7v3h-7z"/><path fill="#9a9588" d="M19 30 27 19 47 17 61 24 68 37 60 49 34 52 17 43Z"/><path fill="#c7c0b2" d="M25 25 30 15 37 22 43 15 48 24 60 27 66 39 58 47 34 48 22 40Z"/><path fill="#e1d9c9" d="M28 29 38 24 55 29 60 38 53 44 33 44 24 38Z"/><path fill="#9a9588" d="M22 30 12 23 8 27 17 39 25 38Z"/><path fill="#c7c0b2" d="M59 27 70 17 76 20 68 34Z"/><path fill="#e1d9c9" d="M69 18 73 8 78 7 80 13 76 22Z"/><path fill="#f3ead9" d="M75 10 82 4 86 5 82 12Z"/><path fill="#33251a" d="M75 25h4v4h-4z"/><path fill="#e8c66d" d="M83 29h5v4h-5z"/><path fill="#6b6255" d="M30 46h8v10h-8zm22-1h8v10h-8z"/><path fill="#f3ead9" d="M29 54h10v4H29zm21 0h11v4H50z"/><path fill="#9a9588" d="M10 31 2 28 3 25 15 28Z"/><path fill="#756b5b" d="M37 18 41 13 44 18Z"/></svg>'
 ];
 function paintDancers(count){
  if(!dancerHost)return;
  const amount=Math.min(5,Math.max(0,Number(count)||0));
  dancerHost.replaceChildren();
  for(let i=0;i<amount;i++){
   const img=document.createElement('img');img.className='mennica-radio-dancer';img.alt='';
   img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(dancerArt[i]);
   img.style.left=(amount===1?50:(i/(amount-1))*100)+'%';
   img.style.marginLeft='-19px';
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
