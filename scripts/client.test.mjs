import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {rooms, roomNameKey, homePreviewRooms, filterRoomCatalog, computeBackoffMs} from '../public/rooms.js';
import {deliverDraft, editDraft, renderSendControls} from '../public/message-delivery.js';
import {requestJson} from '../public/room-api.js';
import {createMentionTracker, initParticipants} from '../public/participants.js';
import {createRoomSession, reconcileTimeline, compareTimelineEntries, createDraftStore, createSyncGate} from '../public/room-session.js';
import {stepBackdropState} from '../public/room-backdrop.js';

test('unfinished HTTP response times out and a subsequent request succeeds',async()=>{
  const server=createServer((req,res)=>{
    if(req.url==='/throttled'){
      res.writeHead(429,{'Content-Type':'application/json','Retry-After':'12'});
      res.end('{"error":"Aguarde."}');
      return;
    }
    if(req.url==='/edge-html-429'){
      res.writeHead(429,{'Content-Type':'text/html; charset=utf-8','Retry-After':'25'});
      res.end('<html><body>Too Many Requests</body></html>');
      return;
    }
    if(req.url==='/edge-502'){
      res.writeHead(502,{'Content-Type':'text/plain'});
      res.end('Bad Gateway');
      return;
    }
    res.writeHead(200,{'Content-Type':'application/json'});
    if(req.url==='/slow')res.write('{"messages":');
    else res.end('{"messages":[]}');
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port;
  try{
    await assert.rejects(requestJson(base+'/slow',{},250),{name:'TimeoutError'});
    await assert.rejects(requestJson(base+'/throttled'),{status:429,retryAfterMs:12000});
    await assert.rejects(requestJson(base+'/edge-html-429'),{
      status:429,
      retryAfterMs:25000,
      message:'Pedido recusado pelo servidor.'
    });
    await assert.rejects(requestJson(base+'/edge-502'),{status:502,message:'Serviço indisponível.'});
    assert.deepEqual(await requestJson(base+'/ready'),{messages:[]});
  }finally{
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
  }
});

test('mention decisions survive focus changes and typing after an accepted literal',t=>{
  const elements=new Map();
  function element(id){
    if(!elements.has(id)){
      elements.set(id,Object.assign(new EventTarget(),{
        hidden:true,children:[],setAttribute(){},removeAttribute(){},replaceChildren(){},
        setSelectionRange(start,end){this.selectionStart=start;this.selectionEnd=end},
        focus(){document.activeElement=this;this.dispatchEvent(new Event('focus'))}
      }));
    }
    return elements.get(id);
  }
  globalThis.document={getElementById:element};
  t.after(()=>{delete globalThis.document});
  const field=element('draft'), controls=element('controls'), keep=element('keepMentionText');
  field.parentElement=controls;
  controls.contains=node=>node===field || node===keep;
  const mentions=initParticipants(assert.fail),popup=element('mentionPopup');
  function type(text){
    field.value=text;field.selectionStart=field.selectionEnd=text.length;
    field.dispatchEvent(new Event('input'));
  }
  field.focus();type('@desconhecido');
  assert.equal(popup.hidden,false);
  controls.dispatchEvent(Object.assign(new Event('focusout'),{relatedTarget:element('emojiPicker')}));
  element('emojiPicker').focus();
  assert.equal(popup.hidden,true);
  assert.equal(mentions.requestMentionChoice(),true);
  assert.equal(document.activeElement,keep);
  controls.dispatchEvent(Object.assign(new Event('keydown',{cancelable:true}),{key:'Escape'}));
  assert.equal(popup.hidden,true);
  assert.equal(mentions.requestMentionChoice(),true);
  keep.onclick();type('@desconhecido chegou');
  assert.equal(popup.hidden,true);
  assert.equal(mentions.requestMentionChoice(),false);
  type('Bom dia @desconhecido chegou');
  assert.equal(popup.hidden,true);
  assert.equal(mentions.requestMentionChoice(),false);
  const saved=structuredClone(mentions.syncMentions());
  mentions.clearDraftMentions();mentions.restoreMentions(saved);
  assert.equal(mentions.requestMentionChoice(),false);
  type('Bom dia @desconhecida chegou');
  field.setSelectionRange(0,0);
  field.dispatchEvent(Object.assign(new Event('keyup'),{key:'Home'}));
  assert.equal(popup.hidden,true);
  assert.equal(mentions.requestMentionChoice(),true);
  assert.equal(document.activeElement,keep);
  keep.onclick();
  type('@desconhecido chegou @outra');
  assert.equal(popup.hidden,false);
  assert.equal(mentions.requestMentionChoice(),true);
});

test('offline submission keeps the text and recipient, offers retry and never starts a request',async()=>{
  const draft={text:'Oi, Lia!',recipient:{id:'lia',nickname:'Lia'}};
  const field={value:draft.text},button={},status={};
  const transport={online:false,onPending:assert.fail,send:assert.fail};
  const {failed}=await deliverDraft(draft,transport);
  renderSendControls(field,button,status,failed,false);
  assert.match(status.textContent,/Mensagem não enviada por falta de conexão/);
  assert.equal(button.textContent,'Tentar novamente');
  assert.equal(button.disabled,false);
  assert.equal(field.readOnly,false);
  assert.equal(field.value,failed.text);
  assert.deepEqual(failed.recipient,draft.recipient);
  assert.equal(failed.nonce,undefined);

  const retry=await deliverDraft({...draft,nonce:'pending-receipt'},transport);
  assert.match(retry.failed.sendError,/primeiro envio continua sem confirmação/);
  assert.equal(retry.failed.nonce,'pending-receipt');
});

test('a lost retry response stays confirmed when its receipt is outside the returned history',async()=>{
  const delivered=await deliverDraft({text:'Mensagem antiga',nonce:'old-receipt-123',attemptedAt:1},{
    online:true,confirmResend:()=>true,onPending(){},
    send:async()=>({sendReceipt:'old-receipt-123',messages:[{receipt:'newer-message'}]})
  });
  assert.equal(delivered.failed,undefined);
  assert.equal(delivered.nonce,'old-receipt-123');
  assert.equal(delivered.result.sendReceipt,'old-receipt-123');
  assert.equal(delivered.result.messages[0].receipt,'newer-message');
});

test('selecting the same recipient again keeps the uncertain send and its original timestamp',()=>{
  const previous={text:'Oi',recipient:{id:'first',nickname:'Ana'},nonce:'pending-receipt',attemptedAt:17,sendError:'Envio sem confirmação'};
  const same=editDraft(previous,'Oi',{id:'first',nickname:'Ana',label:'Ana · a001'});
  assert.equal(same.nonce,previous.nonce);
  assert.equal(same.attemptedAt,17);
  assert.equal(same.sendError,previous.sendError);
  assert.equal(editDraft(same,'Oi',{id:'second',nickname:'Ana'}).nonce,undefined);
  assert.equal(editDraft(same,'Outro texto',same.recipient).nonce,undefined);
});

test('timeout, unavailable service, invalid reply and explicit rejection give distinct send feedback',async()=>{
  const submit=(send,nonce)=>deliverDraft({text:'Oi!',nonce,attemptedAt:Date.now()},{online:true,onPending(){},send});
  const fail=error=>async()=>{throw error};
  const timeout=await submit(fail(new DOMException('timeout','TimeoutError')));
  assert.match(timeout.failed.sendError,/demorou para responder.*confirmar o envio/);
  const unavailable=await submit(fail(Object.assign(new Error(),{status:503})));
  assert.match(unavailable.failed.sendError,/serviço está indisponível.*pode ter chegado/);
  assert.ok((await submit(async()=>({}))).failed.nonce);
  assert.ok((await submit(async()=>({messages:[],sendReceipt:'outro-envio'}))).failed.nonce);
  const rejection=fail(Object.assign(new Error('Essa pessoa saiu da sala.'),{status:422}));
  const refused=await submit(rejection);
  assert.match(refused.failed.sendError,/Mensagem não enviada.*saiu da sala/);
  assert.equal(refused.failed.nonce,undefined);
  const retry=await submit(rejection,timeout.nonce);
  assert.match(retry.failed.sendError,/primeiro envio continua sem confirmação/);
  assert.equal(retry.failed.nonce,timeout.nonce);
});

test('pure lobby model selects 3x3 rooms, excludes full rooms, and computes deterministic backoff',()=>{
  const counts={'porto-alegre':5,'sao-paulo':2,'livre':30,'cinema':1};
  const preview=homePreviewRooms(rooms,{counts,capacity:30,featuredIds:['cafe']});
  assert.equal(preview.length,9);
  assert.equal(preview[0].id,'cafe');
  assert.equal(preview[1].id,'porto-alegre');
  assert.equal(preview[2].id,'sao-paulo');
  assert.equal(preview[3].id,'cinema');
  assert.ok(!preview.some(room=>room.id==='livre'));

  const search=filterRoomCatalog(rooms,{counts,capacity:30,query:'Papo livre'});
  assert.deepEqual(search.filtered,[]);
  const favSearch=filterRoomCatalog(rooms,{
    counts,capacity:30,favOnly:true,favorites:new Set(['livre']),query:'papo'
  });
  assert.deepEqual(favSearch.filtered.map(r=>r.id),['livre']);

  assert.equal(roomNameKey('  Café   com  PÃO  '),'cafe com pao');
  assert.equal(computeBackoffMs(1,0,250),4250);
  assert.equal(computeBackoffMs(3,0,0),16000);
  assert.equal(computeBackoffMs(9,0,0),32000);
  assert.equal(computeBackoffMs(2,18000,500),18000);
});

test('pure mention tracker maps accepted literals and matches participants without DOM mocks',()=>{
  const tracker=createMentionTracker();
  const people=[{id:'1',nickname:'Álvaro',mine:0},{id:'2',nickname:'Eu',mine:1}];
  assert.deepEqual(tracker.findMatches(people,'alvaro').map(p=>p.id),['1']);
  assert.deepEqual(tracker.tokenAtCaret('Oi @outro',9),{start:3,end:9,query:'outro'});
  tracker.accept('Oi @outro',{start:3,end:9});
  assert.equal(tracker.tokenAtCaret('Oi @outro',9),null);
  tracker.sync('Bom dia! Oi @outro');
  tracker.sync('Bom dia! Oi @outro tudo bem?');
  assert.equal(tracker.firstUnmatchedToken('Bom dia! Oi @outro tudo bem?',people),null);
  assert.deepEqual(tracker.firstUnmatchedToken('Bom dia! Oi @outro e @ninguem',people),{start:21,end:29});
});

test('room session reconciles the timeline, drafts and sync gate without a DOM',()=>{
  const session=createRoomSession({id:'livre'});
  const msg=(id,sent,extra={})=>({id,sent,body:'x',...extra});
  let result=reconcileTimeline(session,{
    historySince:100,
    messages:[msg(1,500,{receipt:'r1'}),msg(2,500),msg(3,50)],
    events:[{id:7,sent:500,kind:'join',nickname:'Lia'}]
  });
  assert.deepEqual(result.added.map(e=>e.key),['message-1','message-2','event-7']);
  assert.deepEqual(result.receipts,['r1']);
  assert.equal(result.empty,false);
  assert.equal(session.lastId,3);
  assert.equal(session.lastEvent,7);
  const ordered=[...result.added].sort(compareTimelineEntries).map(e=>e.key);
  assert.deepEqual(ordered,['event-7','message-1','message-2']);

  result=reconcileTimeline(session,{messages:[msg(1,500),msg(4,600)],removed:[2],historySince:100});
  assert.deepEqual(result.dropped,['message-2']);
  assert.deepEqual(result.added.map(e=>e.key),['message-4']);
  result=reconcileTimeline(session,{messages:[msg(2,500)],historySince:550});
  assert.deepEqual(result.dropped.sort(),['event-7','message-1']);
  assert.deepEqual(result.added,[]);
  assert.equal(session.historySince,550);
  assert.equal(reconcileTimeline(session,{messages:[],historySince:700}).empty,true);

  const storage=new Map();
  const fake={getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v)};
  const drafts=createDraftStore(fake);
  drafts.save('livre',{text:'oi',nonce:'abc',recipient:{id:'x'}});
  assert.equal(createDraftStore(fake).get('livre').text,'oi');
  assert.equal(drafts.confirm('livre','outro'),false);
  assert.equal(drafts.confirm('livre','abc'),true);
  assert.deepEqual(drafts.get('livre'),{text:'',recipient:{id:'x'}});
  drafts.save('livre',{text:''});
  assert.equal(drafts.get('livre'),undefined);
  assert.doesNotThrow(()=>createDraftStore(null).save('a',{text:'b'}));

  let clock=1000;
  const gate=createSyncGate({clock:()=>clock,backoff:streak=>streak*1000});
  assert.equal(gate.ready(),true);
  gate.failure(new Error('rede'));gate.failure(new Error('rede'));
  assert.equal(gate.ready(),false);
  clock=3000;assert.equal(gate.ready(),true);
  gate.failure(Object.assign(new Error('429'),{retryAfterMs:10000}));
  clock=5000;
  assert.equal(gate.ready(),false);
  assert.equal(gate.resume(),false);
  gate.success();
  assert.equal(gate.ready(),false);
  clock=13000;
  assert.equal(gate.ready(),true);
  assert.equal(gate.resume(),true);
});

test('room backdrop smoothing converges, tracks drag boost, fades out and respects reduced motion',()=>{
  const state={
    x:100,y:100,tx:100,ty:100,
    targetX:220,targetY:160,
    alpha:0,targetAlpha:1,
    boost:0,targetBoost:0.9,
    dragging:false,reducedMotion:false
  };
  assert.equal(stepBackdropState(state,16),true);
  assert.ok(state.x>100 && state.x<220);
  assert.ok(state.tx>100 && state.tx<state.x);
  assert.ok(state.alpha>0 && state.alpha<1);
  assert.ok(state.boost>0);

  let running=true;
  for(let i=0;i<200 && running;i++)running=stepBackdropState(state,16);
  assert.equal(running,false);
  assert.equal(state.x,220);
  assert.equal(state.y,160);
  assert.equal(state.tx,220);
  assert.equal(state.ty,160);
  assert.equal(state.alpha,1);
  assert.equal(state.boost,0);

  state.dragging=true;
  state.targetBoost=0.85;
  for(let i=0;i<120;i++)stepBackdropState(state,16);
  assert.ok(Math.abs(state.boost-0.75)<0.02);
  assert.ok(Math.abs(state.targetBoost-0.75)<0.02);

  state.dragging=false;
  for(let i=0;i<200;i++)stepBackdropState(state,16);
  assert.equal(state.boost,0);

  state.targetAlpha=0;
  running=true;
  for(let i=0;i<200 && running;i++)running=stepBackdropState(state,16);
  assert.equal(running,false);
  assert.equal(state.alpha,0);

  state.reducedMotion=true;
  state.alpha=0.8;
  state.targetAlpha=1;
  state.boost=0.5;
  state.targetBoost=0.9;
  assert.equal(stepBackdropState(state,16),false);
  assert.equal(state.alpha,0);
  assert.equal(state.targetAlpha,0);
  assert.equal(state.boost,0);
  assert.equal(state.targetBoost,0);
});
