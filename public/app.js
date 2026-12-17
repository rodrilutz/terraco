import {rooms} from './rooms.js';
import {nicknameColors,nicknameColor,applyNicknameColor} from './colors.js';
import {deliverDraft,editDraft,renderSendControls} from './message-delivery.js';
import {requestJson} from './room-api.js';
import {initModeration} from './moderation.js';
import {initParticipants} from './participants.js';
import {tile,hero} from './art.js';
const $=id=>document.getElementById(id);
const paths={
  arrow:'<path d="M4 12h15m-6-6 6 6-6 6"/>',
  back:'<path d="M20 12H5m6-6-6 6 6 6"/>',
  chat:'<path d="M4 4h16v12H9l-5 4z"/><path d="M8 9h8"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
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
let preferredColor=nicknameColor(read('color','azul'));
for(const group of document.querySelectorAll('.color-options')){
  for(const [key,{label}] of nicknameColors){
    const choice=document.createElement('label');
    const radio=document.createElement('input');
    radio.type='radio';radio.name='nicknameColor';radio.value=key;
    const bubble=document.createElement('span');
    bubble.className='color-bubble';
    bubble.setAttribute('aria-hidden','true');
    applyNicknameColor(choice,key);
    choice.append(radio,bubble,document.createTextNode(label));
    group.append(choice);
  }
}
function saveAppearance(name,color){
  alias=name;preferredColor=nicknameColor(color);
  save('alias',alias);save('color',preferredColor);updateProfile();
}
let rodas=[], routeVersion=0, recentCounts={}, lastEvent=null;
let roomCapacity=null;
let featuredIds=[], recurring=false, browseAll=false, directoryReady=false;
let directoryPage='salas', returnRoom=null;
const directoryViews=new Map();
const sending=new Set();
let roomDrafts={};
try{roomDrafts=JSON.parse(sessionStorage.getItem('terraco.drafts')) || {}}catch{}
function saveDraft(roomId, draft){
  if(draft.text || draft.nonce || draft.recipient || draft.literalMentions?.length)roomDrafts[roomId]=draft;
  else delete roomDrafts[roomId];
  try{sessionStorage.setItem('terraco.drafts',JSON.stringify(roomDrafts))}catch{}
}
function confirmDraft(roomId,nonce){
  const draft=roomDrafts[roomId];
  if(!nonce || draft?.nonce!==nonce)return;
  saveDraft(roomId,{text:'',recipient:draft.recipient});
  if(active?.id===roomId){
    participants.clearDraftMentions();
    $('draft').value='';
    updateComposer();
  }
}
function setText(el, text){
  if(el.textContent!==text)el.textContent=text;
}
const reportedRooms=new Set();
function toRoom(row){
  return {...row, group:'Rodas', art:'bubble', color:'orange', description:'Roda criada por '+row.host+'.'};
}
const seen=new Set();
const removedMessages=new Set();
const moderation=initModeration({getRoom:()=>active,post,read,save});
let historySince=0;
const elem=(tag,txt,cls)=>{const el=document.createElement(tag);if(txt!=null)el.textContent=txt;if(cls)el.className=cls;return el};
const norm=value=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const favPage=()=>location.hash==='#favoritas';
function hasVacancy(room){
  return counts!==null && roomCapacity>0 && (counts[room.id] || 0)<roomCapacity;
}
function availablePreview(catalog){
  return catalog.filter(hasVacancy)
    .sort((a,b)=>(counts?.[b.id] || 0)-(counts?.[a.id] || 0)).slice(0,3);
}
function renderCards(){
  const focusedLink=document.activeElement?.closest?.('.card')?.querySelector('.card-link');
  const focusedFavorite=document.activeElement?.classList.contains('favorite');
  const all=[...rodas,...rooms], catalog=favPage()?all:all.filter(hasVacancy), query=norm($('query').value.trim());
  const home=!favPage() && group==='Todas' && !query && !browseAll;
  const preview=home && directoryReady;
  const featuredRooms=preview?featuredIds.map(id=>catalog.find(room=>room.id===id)).filter(Boolean):[];
  const featured=featuredRooms.length>0;
  const loading=!favPage() && !directoryReady;
  let filtered=featured ? featuredRooms
    : catalog.filter(r=>(!favPage()||favorites.has(r.id))&&(group==='Todas'||group===r.group)&&norm(r.name+' '+r.description+' '+r.group).includes(query));
  if(preview && !featured)filtered=availablePreview(filtered);
  $('lobby').classList.toggle('featured',preview);
  let title='Explore as salas';
  if(favPage()) title='Salas favoritas';
  else if(featured) title=recurring?'Salas em alta':'Com gente agora';
  else if(browseAll && !query && group==='Todas') title='Todas as salas';
  setText($('listTitle'),title);
  $('allRooms').hidden=!preview || !catalog.length;
  document.querySelector('.filters').hidden=preview || loading;
  const waiting=[], cards=[];
  for(const room of loading?[]:filtered){
    const card=elem('article',null,'card'),link=elem('a',null,'card-link');link.href='#sala/'+room.id;
    link.setAttribute('aria-label','Entrar em '+room.name);
    const foot=elem('div',null,'card-foot'),count=elem('span',null,'count');count.dataset.room=room.id;foot.append(count,elem('span',room.group==='Rodas'?'Senta aí':'Entrar na sala','enter'));
    link.append(tile(room),elem('h3',room.name),elem('p',room.description),foot);
    const star=elem('button',null,'favorite');star.append(icon('star'));star.setAttribute('aria-label','Favoritar '+room.name);star.setAttribute('aria-pressed',favorites.has(room.id));
    star.onclick=()=>{
      if(favorites.has(room.id))favorites.delete(room.id);else favorites.add(room.id);save('favorites',[...favorites]);
      $('announcement').textContent=room.name+(favorites.has(room.id)?' adicionada às favoritas.':' removida das favoritas.');
      if(favPage()){renderCards();($('cards').querySelector('.favorite')||$('directoryLink')).focus()}else star.setAttribute('aria-pressed',favorites.has(room.id));
    };
    card.append(link,star);
    if(!featured && !favPage() && room.group==='Rodas' && !room.welcomed && (counts?.[room.id]||0)+(recentCounts[room.id]||0)===1) waiting.push(card);
    else cards.push(card);
  }
  $('waitingCards').replaceChildren(...waiting);
  $('waiting').hidden=waiting.length===0;
  $('cards').replaceChildren(...cards);
  if(focusedLink){
    const replacement=document.querySelector('.card-link[href="'+focusedLink.getAttribute('href')+'"]');
    const target=focusedFavorite?replacement?.closest('.card').querySelector('.favorite'):replacement;
    (target || $('query')).focus({preventScroll:true});
  }
  updateCounts();
  $('empty').hidden=!loading && (filtered.length>0 || (!favPage() && counts===null));
  let emptyMessage='Nenhuma sala encontrada. Tente outra busca ou categoria.';
  if(loading)emptyMessage='Carregando salas…';
  else if(!favPage() && !catalog.length)emptyMessage='Todas as salas estão cheias. Quando surgir uma vaga, a sala aparecerá aqui.';
  else if(favPage() && !favorites.size)emptyMessage='Marque a estrela de uma sala para encontrá-la aqui.';
  $('empty').textContent=emptyMessage;
}
function updateCounts(){
  for(const el of document.querySelectorAll('.card-link .count[data-room]')){
    const id=el.dataset.room, n=counts?.[id]||0, recent=recentCounts[id]||0;
    const full=roomCapacity && n>=roomCapacity;
    const link=el.closest('.card-link'), name=link.querySelector('h3').textContent;
    setText(el.nextElementSibling,full?'Sala cheia':id.startsWith('roda-')?'Senta aí':'Entrar na sala');
    let label=n+'/'+roomCapacity+' pessoas';
    if(recent)label+=' · '+recent+(recent===1?' esteve aqui há pouco':' estiveram aqui há pouco');
    if(counts===null)label='Ocupação indisponível';
    link.setAttribute('aria-label',full?name+' · Sala cheia ('+n+'/'+roomCapacity+')':'Entrar em '+name+' · '+label);
    if(el.textContent!==label)el.replaceChildren(icon('users'),document.createTextNode(label));
  }
}
let ownershipVersion=0, ownerRoomLimit=5, networkAtLimit=false;
let refreshing=false, directoryKey='';
let lastDirectoryUpdate=null;
function renderOwnedRooms(){
  const owned=rodas.filter(room=>room.mine);
  const list=$('ownedRooms');
  const unchanged=list.children.length===owned.length && owned.every((room,index)=>{
    const link=list.children[index].firstElementChild;
    return link.hash==='#sala/'+room.id && link.querySelector('.owned-name')?.textContent===room.name &&
      link.querySelector('.owned-count')?.textContent===(counts?.[room.id]||0)+' pessoas';
  });
  if(!unchanged)list.replaceChildren(...owned.map(room=>{
    const item=elem('li');
    const link=elem('a',null,'owned-room-link');
    link.href='#sala/'+room.id;
    link.append(elem('span',room.name,'owned-name'));
    link.append(elem('span',(counts?.[room.id]||0)+' pessoas','owned-count'));
    item.append(link);
    return item;
  }));
  list.hidden=!owned.length;
  setText($('createHint'),owned.length?'Minhas rodas ('+owned.length+' de '+ownerRoomLimit+')':'Crie uma sala com o nome que quiser.');
  $('newRoda').disabled=owned.length>=ownerRoomLimit || networkAtLimit;
  $('quotaNotice').hidden=!networkAtLimit || owned.length>=ownerRoomLimit;
  if(!owned.length && networkAtLimit)setText($('createHint'),'Criar sala');
}
async function refreshCounts(){
  if(refreshing)return;
  refreshing=true;
  const version=ownershipVersion;
  try{
    const directory=await requestJson('/api/rooms?directory=1');
    if(version!==ownershipVersion)return;
    if(!directory?.counts || !Array.isArray(directory.rodas) || !(directory.capacity>0)){
      throw new Error('Diretório de salas indisponível');
    }
    counts=directory.counts;
    roomCapacity=directory.capacity;
    recentCounts=directory.recent || {};
    featuredIds=directory.featured || [];
    recurring=directory.recurring;
    directoryReady=true;
    ownerRoomLimit=directory.ownerRoomLimit ?? 5;
    networkAtLimit=directory.networkAtLimit;
    const previewRooms=featuredIds.length?[]:availablePreview([...directory.rodas,...rooms]).map(room=>room.id);
    const fullIds=Object.keys(counts).filter(id=>counts[id]>=roomCapacity).sort();
    const nextKey=JSON.stringify([featuredIds,recurring,previewRooms,fullIds,directory.rodas.map(room=>[room,(counts[room.id]||0)+(recentCounts[room.id]||0)===1])]);
    if(nextKey!==directoryKey){
      directoryKey=nextKey;
      rodas=directory.rodas.map(toRoom);
      renderCards();
    }else updateCounts();
    renderOwnedRooms();
    lastDirectoryUpdate=new Date();
    $('directoryStatus').hidden=true;
  }catch{
    if(version!==ownershipVersion)return;
    const status=$('directoryStatus');
    const time=lastDirectoryUpdate?.toLocaleTimeString('pt-BR');
    setText(status,time
      ? 'Não foi possível atualizar o saguão. As salas e as vagas exibidas são das '+time+'. Tentando novamente…'
      : 'Não foi possível carregar as salas. Tentando novamente…');
    status.hidden=false;
    if(!directoryReady){
      directoryReady=true;
      renderCards();
    }
  }finally{
    refreshing=false;
  }
}
for(const label of ['Todas','Rodas',...new Set(rooms.map(r=>r.group))]){
  const b=elem('button',label);b.setAttribute('aria-pressed',label===group);
  b.onclick=()=>{group=label;for(const peer of b.parentNode.children)peer.setAttribute('aria-pressed',peer===b);renderCards()};
  document.querySelector('.filters').append(b);
}
$('query').oninput=renderCards;
$('allRooms').onclick=()=>{
  browseAll=true;
  renderCards();
  $('listTitle').focus();
};
document.querySelector('.skip').onclick=event=>{
  event.preventDefault();
  $('main').focus();
};
function updateProfile(){
  const profile=$('profile');
  profile.querySelector('span').textContent=alias||'Meu apelido';
  profile.disabled=Boolean(active);
  profile.title=active?'Para mudar seu apelido, volte ao saguão.':'Editar apelido';
}
function editName(room=null){
  if(active)return;
  pending=room;
  $('nickForm').elements.nicknameColor.value=preferredColor;
  $('nickHelp').textContent=(room?.host?'Roda criada por '+room.host+'. ':'')+'Esse apelido acompanha suas mensagens nas salas.';
  $('nickTitle').textContent=room?'Entre em '+room.name:'Como quer aparecer?';$('alias').value=alias;$('confirm').textContent=room?'Entrar na sala':'Salvar apelido';$('nickname').showModal()}
$('profile').onclick=()=>editName();$('cancel').onclick=()=>$('nickname').close();
  $('nickname').onclose=()=>{if(pending && !$('nickname').open){pending=null;location.hash=directoryPage}};
$('alias').oninput=()=>$('alias').setCustomValidity('');
$('nickForm').onsubmit=e=>{e.preventDefault();if(active)return;const name=$('alias').value.trim();if(name.length<2){$('alias').setCustomValidity('Use pelo menos dois caracteres.');$('alias').reportValidity();return}
  saveAppearance(name,$('nickForm').elements.nicknameColor.value);const next=pending;pending=null;$('nickname').close();if(next)openRoom(next);
};
async function post(room,body,options={}){
  return requestJson('/api/rooms/'+room.id,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),...options});
}
function leave(){
  if(!active)return;
  const room=active;active=null;epoch++;
  updateProfile();
  post(room,{action:'leave'},{keepalive:true}).catch(()=>{});
}
function renderMessages(result){
  const log=$('messages'),atEnd=log.scrollHeight-log.scrollTop-log.clientHeight<60;
  historySince=Math.max(historySince,result.historySince || 0);
  for(const id of result.removed || [])removedMessages.add(id);
  for(const item of Array.from(log.children)){
    if(Number(item.dataset.sent)<=historySince || (!item.dataset.event && removedMessages.has(Number(item.dataset.id)))){
      seen.delete(item.dataset.event?'event-'+item.dataset.id:Number(item.dataset.id));
      item.remove();
    }
  }
  for(const m of [...result.messages,...(result.events || [])]){
    if(m.receipt)confirmDraft(active.id,m.receipt);
    const key=m.kind?'event-'+m.id:m.id;
    if(m.kind)lastEvent=Math.max(lastEvent,m.id);
    else lastId=Math.max(lastId,m.id);
    if(m.sent<=historySince || seen.has(key) || (!m.kind && removedMessages.has(m.id)))continue;
    seen.add(key);
    const item=elem('div',null,m.kind?'room-event':'message'+(m.mine?' mine':''));
    item.dataset.id=m.id;
    item.dataset.sent=m.sent;
    const time=new Date(m.sent).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'});
    if(m.kind){
      item.dataset.event=m.kind;
      item.textContent=time+' · '+m.nickname+(m.kind==='join'?' entrou na sala.':' saiu da sala.');
    }else{
      const address=m.recipientName?' para '+m.recipientName+(m.forMe?' (você)':''):'';
      if(m.forMe)item.classList.add('addressed');
      if(m.recipientName && m.recipientColor){
        item.classList.add('directed');
        applyNicknameColor(item,m.recipientColor);
      }
      const label=elem('small',m.nickname+(m.mine?' (você)':'')+address+' · '+time);
      if(m.mine)item.append(label);
      else {
        const header=elem('div',null,'message-meta');
        header.append(label);
        moderation.decorate(item,header,m);
        item.append(header);
      }
      item.append(elem('p',m.body));
    }
    const next=Array.from(log.children).find(el=>{
      const sent=Number(el.dataset.sent);
      if(sent!==m.sent)return sent>m.sent;
      if(Boolean(el.dataset.event)!==Boolean(m.kind))return Boolean(m.kind);
      return Number(el.dataset.id)>m.id;
    });
    log.insertBefore(item,next||null);
  }
  if(atEnd)log.scrollTop=log.scrollHeight;
  setText($('status'),seen.size?'':'A sala está aberta. Comece a conversa!');
}
function renderPresence(result){
  const self=result.participants.find(p=>p.mine);
  if(self && self.nickname!==alias){alias=self.nickname;updateProfile()}
  participants.update(result.participants);
  const recent=result.participants.filter(p=>!p.mine && p.recent).map(p=>p.nickname);
  setText($('arrival'),recent.length?'Por aqui há pouco: '+recent.join(', ')+'.':'');
}
let pollingEpoch=-1;
let confirmEntryColor=false;
async function poll(){
  if(!active||pollingEpoch===epoch)return;const id=epoch;pollingEpoch=id;
  try{
    const result=await post(active,{action:'poll',nickname:alias,color:preferredColor,confirmColor:confirmEntryColor,after:lastId,afterEvent:lastEvent});
    if(id===epoch){
      confirmEntryColor=false;
      renderMessages(result);renderPresence(result);$('messages').setAttribute('aria-live','polite');
    }
  }
  catch(error){
    const notice=id===epoch && roomDrafts[active?.id]?.nonce
      ? 'Envio sem confirmação. '+error.message : error.message;
    if(id===epoch && error.status===409)showFullRoom(notice);
    else if(id===epoch && error.status===410)showRoomNotice(notice);
    else if(id===epoch)$('status').textContent='Conexão interrompida. Tentando reconectar…';
  }
  finally{if(pollingEpoch===id)pollingEpoch=-1}
}
function openRoom(room){
  historySince=0;
  confirmEntryColor=true;
  active=room;epoch++;lastId=0;seen.clear();lastEvent=null;$('arrival').textContent='';$('messages').setAttribute('aria-live','off');$('messages').replaceChildren();$('status').textContent='Conectando…';
  updateProfile();
  removedMessages.clear();
  moderation.open(room);
  $('report').hidden=room.group!=='Rodas';
  $('report').disabled=reportedRooms.has(room.id);
  $('reportStatus').textContent=$('report').disabled?'Denúncia registrada.':'';
  $('chatTitle').textContent=room.name;$('chatDesc').textContent=room.description;$('chatArt').replaceChildren(tile(room));participants.reset();
  $('emojiPicker').open=false;
  $('draft').value=roomDrafts[room.id]?.text || '';
  participants.restoreMentions(roomDrafts[room.id]?.literalMentions);
  updateComposer();
  $('lobby').hidden=true;$('roomView').hidden=false;document.title=room.name+' · Terraço';$('main').focus();poll();
}
const draftField=$('draft');
const participants=initParticipants(recipient=>{
  if(!active || draftField.readOnly)return;
  storeEditedDraft(recipient);
},literalMentions=>{
  if(active)saveDraft(active.id,{...roomDrafts[active.id],text:draftField.value,literalMentions});
});
function storeEditedDraft(recipient){
  const draft=editDraft(roomDrafts[active.id],draftField.value,recipient);
  const literalMentions=participants.syncMentions();
  saveDraft(active.id,{...draft,literalMentions});
  updateComposer();
}
for(const [symbol,label] of [
  ['😂','Rindo às lágrimas'],['❤️','Coração vermelho'],['🤣','Rolando de rir'],
  ['👍','Joinha'],['😭','Aos prantos'],['🙏','Mãos juntas'],['😘','Mandando um beijo'],
  ['🥰','Rosto com corações'],['😍','Olhos de coração'],['😊','Sorriso']
]){
  const choice=elem('button');
  choice.type='button';
  choice.setAttribute('aria-label','Inserir emoji: '+label);
  choice.title=label;
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  const use=document.createElementNS(svg.namespaceURI,'use');
  use.setAttribute('href','/emoji.svg#e'+symbol.codePointAt(0).toString(16));
  svg.setAttribute('aria-hidden','true');
  svg.append(use);
  choice.append(svg);
  choice.onmousedown=event=>{
    if(document.activeElement===draftField)event.preventDefault();
  };
  choice.onclick=()=>{
    if(!active || draftField.readOnly)return;
    const start=draftField.selectionStart, end=draftField.selectionEnd;
    draftField.focus();
    if(draftField.value.length-(end-start)+symbol.length>draftField.maxLength){
      setText($('sendStatus'),'O emoji não cabe na mensagem. Encurte o texto para inseri-lo.');
      return;
    }
    draftField.setRangeText(symbol,start,end,'end');
    $('emojiPicker').open=false;
    draftField.dispatchEvent(new Event('input',{bubbles:true}));
  };
  $('emojiChoices').append(choice);
}
function updateComposer(){
  const busy=sending.has(active.id);
  const recipient=roomDrafts[active.id]?.recipient;
  $('recipientBar').hidden=!recipient;
  if(recipient){
    setText($('recipientLabel'),'Para @'+(recipient.label || recipient.nickname)+' · Visível para a sala');
  }
  draftField.setAttribute('aria-describedby',recipient?'recipientLabel sendStatus':'sendStatus');
  $('clearRecipient').disabled=busy;
  if(busy)participants.close();
  const button=$('composer').querySelector('button[type="submit"]');
  for(const choice of $('emojiChoices').children)choice.disabled=busy;
  renderSendControls(draftField,button,$('sendStatus'),roomDrafts[active.id],busy);
}
$('draft').oninput=()=>{
  if(active)storeEditedDraft(roomDrafts[active.id]?.recipient);
};
$('composer').onsubmit=async event=>{
  event.preventDefault();
  if(participants.requestMentionChoice())return;
  const room=active, roomEpoch=epoch, text=$('draft').value, body=text.trim();
  if(!room || !body || sending.has(room.id))return;
  const previous=roomDrafts[room.id];
  const recipient=previous?.recipient;
  const draft=editDraft(previous,text,recipient);
  try{
    const {nonce,result,failed,status,cancelled}=await deliverDraft(draft,{
      online:navigator.onLine!==false,
      confirmResend:()=>window.confirm('A mensagem pode já ter sido publicada. O histórico da sala dura duas horas. Quer publicar a mensagem novamente?'),
      onPending(attempt){
        saveDraft(room.id,attempt);
        sending.add(room.id);
        updateComposer();
      },
      send:nonce=>post(room,{action:'send',nickname:alias,color:preferredColor,body,nonce,recipient:recipient?.id,after:lastId,afterEvent:lastEvent})
    });
    if(cancelled)return;
    if(failed){
      // A poll can confirm delivery before the original request times out.
      if(nonce && roomDrafts[room.id]?.nonce!==nonce)return;
      saveDraft(room.id,failed);
      if(epoch===roomEpoch && status===409)showFullRoom(failed.sendError);
      else if(epoch===roomEpoch && status===410)showRoomNotice(failed.sendError);
      return;
    }
    confirmDraft(room.id,nonce);
    if(active?.id===room.id){
      if(epoch===roomEpoch)renderMessages(result);
      $('messages').scrollTop=$('messages').scrollHeight;
      $('draft').focus();
    }
  }finally{
    sending.delete(room.id);
    if(active?.id===room.id)updateComposer();
  }
};
function showFullRoom(message){
  active=null;
  updateProfile();
  epoch++;
  history.replaceState(null,'','#'+directoryPage);
  route();
  $('routeNotice').textContent=message;
  $('routeNotice').hidden=false;
}
function showRoomNotice(message){
  moderation.close();
  leave();
  $('roomView').hidden=true;
  $('lobby').hidden=false;
  $('routeNotice').textContent=message;
  $('routeNotice').hidden=false;
  document.title='Convite · Terraço';
  ($('ownedRooms').querySelector('a') || $('newRoda')).focus();
  refreshCounts();
}
async function route(createdRoom=null){
  const version=++routeVersion;
  const previousDirectory=directoryPage;
  const roomId=location.hash.startsWith('#sala/')?location.hash.slice(6):null;
  if(active){
    if(active.id===roomId)return;
    if(!window.confirm('Sair da sala “'+active.name+'”?')){
      history.replaceState(null,'','#sala/'+active.id);
      return;
    }
  }
  moderation.close();
  if(roomId){
    returnRoom=roomId;
    document.querySelector('.back').href='#'+directoryPage;
  }else{
    const nextPage=favPage()?'favoritas':'salas';
    if(nextPage!==directoryPage){
      directoryViews.set(directoryPage,{group,query:$('query').value});
      directoryPage=nextPage;
      const saved=directoryViews.get(nextPage);
      group=saved?.group || 'Todas';
      $('query').value=saved?.query || '';
    }
  }
  leave();
  for(const dialog of [$('shareDialog'),$('createDialog')])if(dialog.open)dialog.close();
  $('routeNotice').hidden=true;
  let room=createdRoom?.id===roomId?createdRoom:rooms.find(candidate=>candidate.id===roomId);
  if($('nickname').open){pending=null;$('nickname').close()}
  $('lobby').hidden=false;$('roomView').hidden=true;
  const directoryLink=$('directoryLink');
  directoryLink.href=favPage()?'#salas':'#favoritas';
  directoryLink.replaceChildren(icon(favPage()?'back':'star'),favPage()?'Saguão':'Favoritas');
  document.querySelector('.hero').hidden=favPage();
  document.querySelector('.directory').style.paddingTop=favPage()?'32px':'';
  document.title=favPage()?'Salas favoritas · Terraço':'Terraço · Salas de bate-papo';
  for(const button of document.querySelector('.filters').children)button.setAttribute('aria-pressed',button.textContent===group);
  renderCards();
  $('createBar').hidden=favPage();
  if(roomId && !room){
    try{
      const result=await requestJson('/api/rooms/'+encodeURIComponent(roomId));
      if(version!==routeVersion)return;
      room=toRoom(result);
    }catch(error){
      if(version===routeVersion)showRoomNotice([404,410].includes(error.status)?error.message:'Não foi possível abrir o convite. Atualize a página para tentar novamente.');
      return;
    }
  }
  if(room){
    if(room===createdRoom)openRoom(room);
    else editName(room);
  }else{
    if(returnRoom){
      const origin=[...document.querySelectorAll('.card-link')].find(link=>link.hash==='#sala/'+returnRoom);
      (origin || $('query')).focus();
      returnRoom=null;
    }else if(directoryPage!==previousDirectory) $('listTitle').focus();
    refreshCounts();
  }
}
for(const button of document.querySelectorAll('[data-close]'))button.onclick=()=>button.closest('dialog').close();
const topicIdeas=[
  'Torcida de sofá',
  'Mesa do Brasileirão',
  'Resenha pós-jogo',
  'Palpites da rodada',
  'Mercado da bola',
  'Camisas históricas',
  'Clássico de domingo',
  'Seleção dos sonhos',
  'Futebol de várzea',
  'Lendas da Copa',
  'Vôlei na rede',
  'Grid de largada',
  'Basquete de rua',
  'Pelotão da corrida',
  'Trilha de bike',
  'Roda de skate',
  'Noite do UFC',
  'Tênis em pauta',
  'Futsal de quinta',
  'Surfe de verão',
  'Som da vez',
  'Roda de samba',
  'Pagode de domingo',
  'Baile do funk',
  'Sertanejo de boteco',
  'Garimpo de vinil',
  'Batalha de rimas',
  'Forró na praça',
  'Karaokê sem vergonha',
  'Clube do rock',
  'Cinema sem spoiler',
  'Sessão de terror',
  'Oscar de boteco',
  'Maratona de séries',
  'Clube do dorama',
  'Filmes nacionais',
  'Teorias do final',
  'Trilhas de cinema',
  'Comédias românticas',
  'Batalha de vilões',
  'Plantão da novela',
  'Sofá do BBB',
  'Bolão do paredão',
  'Reality de cozinha',
  'Memes do dia',
  'Vídeos da semana',
  'Nostalgia da internet',
  'Pérolas da dublagem',
  'Bastidores da TV',
  'Desenhos da infância',
  'Dupla pra ranked',
  'Mesa de RPG',
  'Minecraft entre amigos',
  'Clássicos do fliperama',
  'Jogos de infância',
  'Indies escondidos',
  'Arena do Valorant',
  'Resenha do LoL',
  'Esquadrão Free Fire',
  'Jogos de tabuleiro',
  'Anime sem spoiler',
  'Mangá da semana',
  'Teorias de anime',
  'Cosplay de garagem',
  'Heróis dos quadrinhos',
  'Clube da leitura',
  'Fantasia brasileira',
  'Romances de banca',
  'Mistérios de detetive',
  'Troca de livros',
  'Cozinha de casa',
  'Receitas de vó',
  'Clube da airfryer',
  'Doces da internet',
  'Churrasco de domingo',
  'Café coado',
  'Marmita caprichada',
  'Pizza caseira',
  'Comida de feira',
  'Pão de queijo',
  'Rolê do bairro',
  'Papo de boteco',
  'Plantão da madrugada',
  'Shows de graça',
  'Praias escondidas',
  'Mochilão pelo Brasil',
  'Trilhas de domingo',
  'Bloco de carnaval',
  'Achados do brechó',
  'Turma do camping',
  'Bichos de estimação',
  'Cantinho das plantas',
  'Gatos bagunceiros',
  'Cachorros no parque',
  'Horta na varanda',
  'Fotografia de rua',
  'Crochê sem pressa',
  'Carros antigos',
  'Gambiarras caseiras',
  'Coleção de figurinhas'
];
let remainingIdeas=[];
$('newRoda').onclick=()=>{
  if(!remainingIdeas.length)remainingIdeas=[...topicIdeas];
  const field=$('topic');
  const choices=remainingIdeas.filter(idea=>idea!==field.placeholder);
  const idea=choices[Math.floor(Math.random()*choices.length)];
  remainingIdeas.splice(remainingIdeas.indexOf(idea),1);
  field.placeholder=idea;
  $('createForm').reset();$('hostName').value=alias;$('createStatus').textContent='';
  $('createForm').elements.nicknameColor.value=preferredColor;
  $('hostName').readOnly=Boolean(active);
  $('createDialog').showModal();
};
$('createForm').onsubmit=async event=>{
  event.preventDefault();
  const name=$('topic').value.trim(), nickname=$('hostName').value.trim();
  const color=$('createForm').elements.nicknameColor.value;
  if(!name || nickname.length<2){$('createStatus').textContent='Escreva o assunto e um apelido de pelo menos dois caracteres.';return}
  $('createSubmit').disabled=true;
  try{
    const result=await requestJson('/api/rooms',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'create',name,nickname})});
    const room=toRoom({...result,mine:true});
    ownershipVersion++;
    rodas=[room,...rodas.filter(other=>other.id!==room.id)];
    directoryKey='';
    renderOwnedRooms();
    if(!$('createDialog').open)return;
    saveAppearance(nickname,color);
    $('createDialog').close();
    history.pushState(null,'','#sala/'+result.id);
    await route(room);
  }catch(error){
    $('createStatus').textContent=error.status && error.status<500?error.message:'Não foi possível confirmar a criação. Confira suas rodas no saguão quando a conexão voltar.';
    refreshCounts();
  }
  finally{$('createSubmit').disabled=false}
};
$('invite').onclick=async()=>{
  if(!active)return;
  const room=active;
  const url=new URL(location.href);
  url.hash='sala/'+room.id;
  const text=alias+' te chamou para a sala “'+room.name+'” no Terraço.'+(room.host?' Roda criada por '+room.host+'.':'');
  if(typeof navigator.share==='function' && matchMedia('(pointer: coarse)').matches){
    try{await navigator.share({title:room.name+' · Terraço',text,url:url.href});return}
    catch(error){if(error.name==='AbortError')return}
  }
  if(active!==room)return;
  $('inviteText').value=text+'\n'+url.href;
  $('copyStatus').textContent='';
  $('shareDialog').showModal();
};
$('copyInvite').onclick=async()=>{
  try{await navigator.clipboard.writeText($('inviteText').value);$('copyStatus').textContent='Convite copiado.'}
  catch{$('inviteText').focus();$('inviteText').select();$('copyStatus').textContent='Selecione a opção Copiar do navegador para copiar o convite.'}
};
$('report').onclick=async()=>{
  const room=active;
  if(!room)return;
  $('report').disabled=true;
  try{
    await post(room,{action:'report'});reportedRooms.add(room.id);
    if(active===room)$('reportStatus').textContent='Denúncia registrada.';
  }catch{
    if(active===room){$('report').disabled=false;$('reportStatus').textContent='Não foi possível registrar. Tente novamente.'}
  }
};
window.addEventListener('beforeunload',event=>{
  if(active){event.preventDefault();event.returnValue=true}
});
window.addEventListener('hashchange',()=>route());updateProfile();route();
setInterval(()=>{if(document.hidden)return;if(active)poll();else refreshCounts()},4000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&active)poll()});
