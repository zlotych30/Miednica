// Explicit staging-only public flags. No credentials, storage overrides or production HTML edits.
const scripts=['realtime-client','realtime-polling','realtime-shared'];
export function stagingHtml(html,profile='off'){
 if(profile==='off')return html;
 if(profile!=='radio-chat')throw new Error('Unknown staging profile: '+profile);
 const marker='<head>';
 if(html.split(marker).length!==2||scripts.some(name=>html.includes('/js/'+name+'.js'))||html.includes('OSRS_REALTIME_RADIO_ENABLED')||html.includes('OSRS_REALTIME_CHAT_ENABLED'))throw new Error('Unexpected base HTML; review staging script order');
 const injection=['<script>window.OSRS_REALTIME_RADIO_ENABLED=true;window.OSRS_REALTIME_CHAT_ENABLED=true;</script>',...scripts.map(name=>'<script src="/js/'+name+'.js"></script>')].join('\n');
 return html.replace(marker,marker+'\n'+injection+'\n');
}
