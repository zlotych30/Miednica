/* Current-track metadata and administrator controls. */
const OSRS_RADIO_TRACK = Object.freeze({
 render({$,t,isAdmin,removeCurrentSong,banTrack}){
  $('radioCurrentTitle').textContent=t?.title||'Brak odtwarzanego utworu';
  const currentBy=$('radioCurrentBy');
  currentBy.replaceChildren(document.createTextNode(t?'Dodał: '+(t.requested_by||'Gość')+' • YouTube':'Dodaj pierwszy utwór do radia'));
  if(isAdmin&&t){
   const removeCurrent=document.createElement('button');
   removeCurrent.type='button';
   removeCurrent.className='mennica-radio-queue-admin-remove mennica-radio-current-admin-remove';
   removeCurrent.textContent='Usuń';
   removeCurrent.title='Usuń aktualny utwór i odtwórz następny';
   removeCurrent.addEventListener('click',removeCurrentSong);
   currentBy.append(removeCurrent);
   const banCurrent=document.createElement('button');
   banCurrent.type='button';
   banCurrent.className='mennica-radio-queue-admin-ban mennica-radio-current-admin-ban';
   banCurrent.textContent='Ban';
   banCurrent.title='Zablokuj ten film i usuń go z odtwarzania';
   banCurrent.addEventListener('click',()=>banTrack(t.video_id,t.title));
   currentBy.append(banCurrent);
  }
 }
});
