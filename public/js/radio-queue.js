/* Queue rendering only. State and action callbacks are supplied by the coordinator. */
const OSRS_RADIO_QUEUE = Object.freeze({
 render(list,{state,userEnabled,clueSkipBalance,isAdmin,voteQueueSong,useClueSkip,removeSong,banTrack}){
  list.replaceChildren();
  state.queue.forEach((q,i)=>{
   const row=document.createElement('div');row.className='mennica-radio-queue-row';
   const number=document.createElement('span');number.className='mennica-radio-queue-number';number.textContent=String(i+1).padStart(2,'0');
   const details=document.createElement('div');details.className='mennica-radio-queue-details';
   const title=document.createElement('strong');title.textContent=q.title;
   const by=document.createElement('small');by.textContent='Dodano przez: '+(q.requestedBy||'Nieznany');details.append(title,by);row.append(number,details);
   const actions=document.createElement('div');actions.className='mennica-radio-queue-actions';
   const vote=document.createElement('button');vote.type='button';vote.className='mennica-radio-queue-skip'+(q.skipVotedByMe?' is-voted':'');vote.disabled=!userEnabled||Number(state.listenerCount)<1||!!q.skipVotedByMe;vote.hidden=false;vote.setAttribute('aria-pressed',String(!!q.skipVotedByMe));vote.title=q.skipVotedByMe?'Twój głos został oddany':'Głosuj za usunięciem tego utworu z kolejki';vote.innerHTML='<span>SKIP</span><small>'+(Number(q.skipVoteCount)||0)+'/'+(Number(state.listenerCount)||0)+'</small>';vote.addEventListener('click',()=>voteQueueSong(q.id));actions.append(vote);
   const earned=document.createElement('button');earned.type='button';earned.className='mennica-radio-queue-earned';earned.textContent='SKIP';earned.hidden=clueSkipBalance<1;earned.disabled=!userEnabled||earned.hidden;earned.title='Zużyj zdobyty skip, aby usunąć ten utwór z kolejki';earned.addEventListener('click',()=>useClueSkip('remove',q.id));actions.append(earned);
   if(isAdmin){
    const remove=document.createElement('button');remove.type='button';remove.className='mennica-radio-queue-admin-remove';remove.textContent='Usuń';remove.title='Usuń utwór z kolejki';remove.addEventListener('click',()=>removeSong(q.id));actions.append(remove);
    const ban=document.createElement('button');ban.type='button';ban.className='mennica-radio-queue-admin-ban';ban.textContent='Ban';ban.title='Zablokuj ten film i usuń go z kolejki';ban.addEventListener('click',()=>banTrack(q.videoId,q.title));actions.append(ban);
   }
   row.append(actions);
   list.append(row);
  });
 }
});
