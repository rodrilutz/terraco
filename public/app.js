import {rooms} from './rooms.js';
import {tile,hero} from './art.js';
const $=id=>document.getElementById(id);
const paths={
  grid:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  star:'<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9z"/>',
  user:'<circle cx="12" cy="8" r="3.6"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/>',
  users:'<circle cx="9" cy="8" r="3"/><path d="M2 20v-2a7 7 0 0 1 14 0v2m0-15a3 3 0 0 1 0 6m3 3q3 1 3 6"/>',
  search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>'
};
function icon(name){const el=document.createElement('i');el.innerHTML='<svg class="ico" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'+paths[name]+'</svg>';return el.firstChild}
for(const el of document.querySelectorAll('[data-icon]'))el.replaceWith(icon(el.dataset.icon));
hero($('heroArt'));
function read(key,fallback){try{return JSON.parse(localStorage.getItem('terraco.'+key))??fallback}catch{return fallback}}
function save(key,value){try{localStorage.setItem('terraco.'+key,JSON.stringify(value))}catch{/* Preferences still work for this visit. */}}
let alias=read('alias',''), favorites=new Set(read('favorites',[])), group='Todas', counts=null, active=null, epoch=0, lastId=0, pending=null;
const drafts=new Map(),seen=new Set();
const elem=(tag,txt,cls)=>{const el=document.createElement(tag);if(txt!=null)el.textContent=txt;if(cls)el.className=cls;return el};
const norm=value=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const favPage=()=>location.hash==='#favoritas';
function renderCards(){
  const filtered=rooms.filter(r=>(!favPage()||favorites.has(r.id))&&(group==='Todas'||group===r.group)&&norm(r.name+' '+r.description+' '+r.group).includes(norm($('query').value.trim())));
  $('cards').replaceChildren(...filtered.map(room=>{
    const card=elem('article',null,'card'),link=elem('a',null,'card-link');link.href='#sala/'+room.id;
    link.setAttribute('aria-label','Entrar em '+room.name);
    const foot=elem('div',null,'card-foot'),count=elem('span',null,'count');count.dataset.room=room.id;foot.append(count,elem('span','Entrar na sala','enter'));
    link.append(tile(room),elem('h3',room.name),elem('p',room.description),foot);
    const star=elem('button',null,'favorite');star.append(icon('star'));star.setAttribute('aria-label','Favoritar '+room.name);star.setAttribute('aria-pressed',favorites.has(room.id));
    star.onclick=()=>{
      if(favorites.has(room.id))favorites.delete(room.id);else favorites.add(room.id);save('favorites',[...favorites]);
      $('announcement').textContent=room.name+(favorites.has(room.id)?' adicionada às favoritas.':' removida das favoritas.');
      if(favPage()){renderCards();($('cards').querySelector('.favorite')||$('navFav')).focus()}else star.setAttribute('aria-pressed',favorites.has(room.id));
    };
    card.append(link,star);return card;
  }));
  updateCounts();
  $('empty').hidden=!!filtered.length;
  $('empty').textContent=favPage()&&!favorites.size?'Marque a estrela de uma sala para encontrá-la aqui.':'Nenhuma sala encontrada. Tente outra busca ou categoria.';
}
function updateCounts(){for(const el of document.querySelectorAll('[data-room]')){const n=counts?.[el.dataset.room]||0;el.replaceChildren(icon('users'),document.createTextNode(counts===null?'Ocupação indisponível':n===0?'Sala livre':n===1?'1 pessoa na sala':n+' pessoas na sala'))}}
async function refreshCounts(){try{const response=await fetch('/api/rooms');if(!response.ok)throw Error();counts=await response.json()}catch{counts=null}updateCounts()}
for(const label of ['Todas',...new Set(rooms.map(r=>r.group))]){
  const b=elem('button',label);b.setAttribute('aria-pressed',label===group);
  b.onclick=()=>{group=label;for(const peer of b.parentNode.children)peer.setAttribute('aria-pressed',peer===b);renderCards()};
  document.querySelector('.filters').append(b);
}
$('query').oninput=renderCards;
function updateProfile(){$('profile').querySelector('span').textContent=alias||'Meu apelido'}
function editName(room=null){pending=room;$('alias').value=alias;$('confirm').textContent=room?'Entrar na sala':'Salvar apelido';$('nickname').showModal()}
$('profile').onclick=()=>editName();$('cancel').onclick=()=>$('nickname').close();
$('nickname').onclose=()=>{if(pending){pending=null;location.hash='salas'}};
$('alias').oninput=()=>$('alias').setCustomValidity('');
$('nickForm').onsubmit=e=>{e.preventDefault();const name=$('alias').value.trim();if(name.length<2){$('alias').setCustomValidity('Use pelo menos dois caracteres.');$('alias').reportValidity();return}
  alias=name;save('alias',alias);updateProfile();const next=pending;pending=null;$('nickname').close();if(next)openRoom(next);else if(active)poll();
};
async function post(room,body,options={}){
  const response=await fetch('/api/rooms/'+room.id,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),...options});
  if(!response.ok)throw Error('Falha na conexão.');return response.json();
}
function leave(){
  if(!active)return;
  const room=active;drafts.set(room.id,$('draft').value);active=null;epoch++;
  post(room,{action:'leave'},{keepalive:true}).catch(()=>{});
}
function renderMessages(result){
  const log=$('messages'),atEnd=log.scrollHeight-log.scrollTop-log.clientHeight<60;
  for(const m of result.messages){
    if(seen.has(m.id))continue;
    seen.add(m.id);lastId=Math.max(lastId,m.id);
    const item=elem('div',null,'message'+(m.mine?' mine':''));
    item.dataset.id=m.id;
    const time=new Date(m.sent).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'});
    item.append(elem('small',m.nickname+(m.mine?' (você)':'')+' · '+time),elem('p',m.body));
    const next=Array.from(log.children).find(el=>Number(el.dataset.id)>m.id);log.insertBefore(item,next||null);
  }
  if(atEnd)log.scrollTop=log.scrollHeight;
  $('people').textContent='Na sala: '+result.people.join(', ');
  $('peopleBtn').querySelector('span').textContent='Na sala ('+result.people.length+')';
  $('status').textContent=seen.size?'':'A sala está aberta. Comece a conversa!';
}
let pollingEpoch=-1;
async function poll(){
  if(!active||pollingEpoch===epoch)return;const id=epoch;pollingEpoch=id;
  try{const result=await post(active,{action:'poll',nickname:alias,after:lastId});if(id===epoch)renderMessages(result)}
  catch{if(id===epoch)$('status').textContent='Conexão interrompida. Tentando reconectar…'}
  finally{if(pollingEpoch===id)pollingEpoch=-1}
}
function openRoom(room){
  active=room;epoch++;lastId=0;seen.clear();$('messages').replaceChildren();$('status').textContent='Conectando…';
  $('chatTitle').textContent=room.name;$('chatDesc').textContent=room.description;$('chatArt').replaceChildren(tile(room));$('people').hidden=true;$('peopleBtn').setAttribute('aria-expanded','false');
  $('draft').value=drafts.get(room.id)||'';$('composer').querySelector('button').disabled=false;
  $('lobby').hidden=true;$('roomView').hidden=false;document.title=room.name+' · Terraço';$('main').focus();poll();
}
$('peopleBtn').onclick=()=>{$('people').hidden=!$('people').hidden;$('peopleBtn').setAttribute('aria-expanded',!$('people').hidden)};
const retries=new Map();
$('composer').onsubmit=async e=>{
  e.preventDefault();const body=$('draft').value.trim(),room=active,id=epoch,btn=e.submitter||$('composer').querySelector('button');
  if(!room||!body||btn.disabled)return;btn.disabled=true;
  const prev=retries.get(room.id),nonce=prev?.body===body?prev.nonce:crypto.randomUUID();retries.set(room.id,{body,nonce});
  try{const result=await post(room,{action:'send',nickname:alias,body,nonce,after:lastId});retries.delete(room.id);
    if(id===epoch){if($('draft').value.trim()===body)$('draft').value='';renderMessages(result);$('messages').scrollTop=$('messages').scrollHeight;$('draft').focus()}}
  catch{if(id===epoch)$('status').textContent='Envio pendente. Tente enviar novamente.'}
  finally{if(id===epoch)btn.disabled=false}
};
function route(){
  leave();const room=rooms.find(r=>location.hash==='#sala/'+r.id);
  if($('nickname').open){pending=null;$('nickname').close()}
  $('lobby').hidden=false;$('roomView').hidden=true;
  $('navRooms').removeAttribute('aria-current');$('navFav').removeAttribute('aria-current');$(favPage()?'navFav':'navRooms').setAttribute('aria-current','page');
  $('listTitle').textContent=favPage()?'Salas favoritas':'Explore as salas';document.querySelector('.hero').hidden=favPage();
  document.querySelector('.directory').style.paddingTop=favPage()?'32px':'';
  document.title=favPage()?'Salas favoritas · Terraço':'Terraço · Salas de bate-papo';
  $('query').value='';document.querySelector('.filters button').click();
  if(room){if(alias)openRoom(room);else editName(room)}else refreshCounts();
}
window.addEventListener('hashchange',route);updateProfile();route();
setInterval(()=>{if(document.hidden)return;if(active)poll();else refreshCounts()},4000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&active)poll()});
