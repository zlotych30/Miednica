import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const read = path => fs.readFileSync(new URL('../'+path,import.meta.url),'utf8');
const source = read('public/js/clan-ranks.js');
const ranks = [[3063,"Owner"],[3064,"Deputy Owner"],[3065,"Administrator"],[3067,"Kitten"],[3077,"Imp"],[3100,"Lieutenant"],[3101,"Proselyte"],[3102,"Captain"],[3103,"Major"],[3104,"General"],[3105,"Master"],[3287,"Defiler"]];
function fixture() {
 let calls=0, release;
 const response = new Promise(resolve=>{release=resolve;});
 const labels=[];
 const node=tag=>({tag,dataset:{},children:[],textContent:'',querySelector(sel){return this.children.find(x=>x.className===sel.slice(1));},prepend(child){child.remove=()=>{this.children=this.children.filter(x=>x!==child);};this.children.unshift(child);},replaceChildren(...children){this.children=children;}});
 const context={window:{},document:{createElement:node,querySelectorAll:()=>labels},fetch:()=>{calls++;return response;}};
 vm.runInNewContext(source,context);
 return {api:context.window.OSRS_CLAN_RANKS,labels,node,calls:()=>calls,release:()=>release({ok:true,json:async()=>ranks.map(([id,rank])=>({name:'Player '+id,rank}))})};
}
test('all 12 achievement badges exist; default icon URL and unknown ranks are preserved',()=>{
 const {api}=fixture();
 for(const [id,rank] of ranks){
  assert.equal(api.iconUrl(rank),'/images/clan-ranks/'+id+'.webp');
  assert.equal(api.iconUrl(rank,'achievement'),'/images/clan-ranks/mennica/'+id+'.svg');
  const svg=read('public'+api.iconUrl(rank,'achievement'));
  assert.match(svg,/viewBox="0 0 13 13"/);
  assert.match(svg,new RegExp('<title>'+rank+' – Mennica'));
  assert.doesNotMatch(svg,/<(?:script|image|foreignObject)\b|\bhref=/i);
 }
 assert.equal(api.iconUrl('Future rank','achievement'),'');
 assert.equal(api.iconUrl('constructor','achievement'),'');
});
test('async hydration, set and HTML retain the opt-in only; one fetch',async()=>{
 const f=fixture(), {api}=f;
 const a=api.create('Player_3063','Owner alias','achievement');
 const b=api.create('Player 3064');
 const mystery=api.create('Unknown',undefined,'achievement');
 f.labels.push(a,b,mystery);
 f.release();await api.ready;
 assert.equal(a.children[0].src,'/images/clan-ranks/mennica/3063.svg');
 assert.equal(a.textContent,'Owner alias');assert.equal(a.children[0].title,'Owner');
 assert.equal(b.children[0].src,'/images/clan-ranks/3064.webp');
 assert.equal(mystery.children.length,0);
 const target=f.node('p');api.set(target,'Player 3065',undefined,'achievement');
 assert.equal(target.children[0].children[0].src,'/images/clan-ranks/mennica/3065.svg');
 assert.match(api.html('Player 3063','<alias>','achievement'),/data-rank-style="achievement".*&lt;alias&gt;/);
 assert.doesNotMatch(api.html('Player 3063'),/data-rank-style/);
 assert.equal(f.calls(),1);
});
test('only drop and Collection Log renderers explicitly choose the vector variant',()=>{
 const ach=read('public/js/clan-achievements.js');
 const cards=ach.slice(ach.indexOf('function renderAchievements'),ach.indexOf('function renderGallery'));
 const rest=ach.replace(cards,'');
 assert.equal((cards.match(/'achievement'/g)||[]).length,3);
 assert.doesNotMatch(rest,/'achievement'/);
 const css=read('public/css/clan-ranks.css');
 assert.match(css,/#clanAchievements :is\(#clanAchievementsList, #clanCollectionLogList\) \.mennica-ranked-name\[data-rank-style="achievement"\]/);
 assert.match(css,/image-rendering: pixelated/);
});
