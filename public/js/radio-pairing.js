/* RuneLite pairing lifecycle. Radio state and API callbacks are injected. */
const OSRS_RADIO_PAIRING = Object.freeze({
 create({isEnabled,listenerClientId,readApi,feedback}){
 let pendingPairCode=new URLSearchParams(location.search).get('mennicaPair')||'';
 const pairingChannel=typeof BroadcastChannel!=='undefined'?new BroadcastChannel('mennica-radio-pairing'):null;
 async function confirmPairCode(code){if(!code||!isEnabled())return false;if(!window.confirm('Polaczyc RuneLite z aktywna sesja radia Mennicy?'))return false;try{
 // Optional, explicit privilege for a trusted recorder; ordinary radio pairing is unchanged.
 let allowClanRosterSync=false;
 try{
  const status=await fetch('/api/admin/status',{cache:'no-store',credentials:'same-origin'});
  if(status.ok&&(await status.json()).isAdmin)allowClanRosterSync=window.confirm('Zezwolić temu klientowi RuneLite na aktualizację pełnej listy nicków i rang klanu przy logowaniu? Zatwierdź wyłącznie swój lub zaufany klient.');
 }catch(_){}
 const r=await fetch('/api/radio/plugin/pair/confirm',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({code,clientId:listenerClientId,...(allowClanRosterSync?{allowClanRosterSync:true}:{})}),cache:'no-store'});await readApi(r);pairingChannel?.postMessage({type:'pair-confirmed',code});if(pendingPairCode===code){pendingPairCode='';const cleanUrl=new URL(location.href);cleanUrl.searchParams.delete('mennicaPair');history.replaceState({},'',cleanUrl);}window.dispatchEvent(new Event('mennica-radio-paired'));feedback('RuneLite connected to the active radio session.');return true;}catch(e){feedback(e.message,true);return false;}}
 async function confirmPendingPair(){return confirmPairCode(pendingPairCode);}
 pairingChannel?.addEventListener('message',event=>{const data=event.data||{};if(data.type==='pair-request'&&isEnabled())confirmPairCode(String(data.code||''));if(data.type==='pair-confirmed'&&pendingPairCode&&data.code===pendingPairCode){pendingPairCode='';const cleanUrl=new URL(location.href);cleanUrl.searchParams.delete('mennicaPair');history.replaceState({},'',cleanUrl);feedback('RuneLite connected to the active radio session.');}});
 if(pendingPairCode)pairingChannel?.postMessage({type:'pair-request',code:pendingPairCode});

 return Object.freeze({confirmPendingPair});
 }
});
