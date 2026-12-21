import test from 'node:test';
import assert from 'node:assert/strict';
import {api as handleRequest, purgeExpiredMessages} from '../api.mjs';
import {deliverDraft, editDraft, renderSendControls} from '../public/message-delivery.js';
import {openMigratedDb} from './sqlite-db.mjs';

const api=(request,db,address='192.0.2.10',now)=>handleRequest(request,db,address,now);

function chatDatabase(){
  return openMigratedDb(':memory:');
}

async function issuedToken(db) {
  const response = await api(new Request('https://localhost/api/rooms'), db);
  assert.equal(response.status, 200);
  return response.headers.get('Set-Cookie').split(';')[0].slice('terraco='.length);
}

test('lost response after a real insert can be retried without posting the message twice',async()=>{
  const {sqlite,db}=chatDatabase();
  const guest=await issuedToken(db),field={},button={},status={};
  const post=nonce=>api(new Request('http://localhost/api/rooms/livre',{
    method:'POST',headers:{Cookie:'terraco='+guest,'Content-Type':'application/json'},
    body:JSON.stringify({action:'send',body:'Até já!',nickname:'Rui',nonce})
  }),db);
  const onPending=attempt=>{
    renderSendControls(field,button,status,attempt,true);
    assert.equal(button.disabled,true);
    assert.equal(field.readOnly,true);
    assert.equal(status.textContent,'Enviando mensagem…');
  };
  try{
    const lost=await deliverDraft({text:'Até já!'},{online:true,onPending,send:async nonce=>{
      assert.equal((await post(nonce)).status,200);
      throw new TypeError('Failed to fetch');
    }});
    renderSendControls(field,button,status,lost.failed,false);
    assert.match(status.textContent,/Falha de comunicação.*pode ter chegado/);
    assert.equal(lost.failed.text,'Até já!');
    assert.equal(button.disabled,false);
    const restored=JSON.parse(JSON.stringify(lost.failed));
    const retry=await deliverDraft(editDraft(restored,restored.text,restored.recipient),{online:true,onPending,send:async nonce=>(await post(nonce)).json()});
    assert.equal(retry.nonce,lost.nonce);
    assert.equal(retry.result.messages.length,1);
    assert.equal(retry.result.messages[0].receipt,lost.nonce);
  }finally{sqlite.close()}
});

test('uncertain retries require confirmation after two hours or when their age is unknown',async t=>{
  const start=Date.now(), limit=2*60*60*1000;
  let now=start;
  t.mock.method(Date,'now',()=>now);
  const {sqlite,db}=chatDatabase();
  try{
    const guest=await issuedToken(db);
    const send=async nonce=>{
      const response=await api(new Request('http://localhost/api/rooms/livre',{
        method:'POST',headers:{Cookie:'terraco='+guest,'Content-Type':'application/json'},
        body:JSON.stringify({action:'send',body:'Uma vez',nickname:'Rui',nonce})
      }),db);
      assert.equal(response.status,200);
      return response.json();
    };
    const loseResponse=async nonce=>{await send(nonce);throw new Error('resposta perdida')};
    const first=await deliverDraft({text:'Uma vez'},{online:true,onPending(){},send:loseResponse});
    now=start+limit-1;
    const retry=await deliverDraft(first.failed,{online:true,onPending(){},send:loseResponse,confirmResend:assert.fail});
    assert.equal(retry.failed.attemptedAt,start);
    assert.equal(retry.nonce,first.nonce);
    now++;
    const count=()=>sqlite.prepare('SELECT COUNT(*) AS n FROM messages').get().n;
    assert.equal(count(),1); // Expired but still physically present between sweeps.
    for(const attemptedAt of [start,undefined,now+1]){
      let prompts=0;
      const cancelled=await deliverDraft({...retry.failed,attemptedAt},{
        online:true,onPending:assert.fail,send:assert.fail,confirmResend:()=>{prompts++;return false}
      });
      assert.equal(cancelled.cancelled,true);
      assert.equal(prompts,1);
    }
    const confirmed=await deliverDraft(retry.failed,{
      online:true,onPending:a=>assert.equal(a.attemptedAt,now),send,confirmResend:()=>true
    });
    assert.equal(confirmed.nonce,first.nonce);
    assert.equal(confirmed.result.sendReceipt,first.nonce);
    assert.equal(confirmed.result.messages.length,1);
    assert.equal(confirmed.result.messages[0].sent,now);
    await purgeExpiredMessages(db);
    assert.equal(count(),1);
  }finally{sqlite.close()}
});

test('visitor sessions require a server signature and expire after 30 days', async t => {
  const {sqlite, db} = chatDatabase();
  const now = Date.now();
  const clock = t.mock.method(Date, 'now', () => now);
  const directory = cookie => api(new Request('https://localhost/api/rooms?directory=1', {
    headers: {Cookie:'terraco=' + cookie}
  }), db);
  try {
    const token = await issuedToken(db);
    const [guest, expires] = token.split('.');
    sqlite.prepare('INSERT INTO rodas(id,owner,name,host,expires) VALUES (?,?,?,?,?)')
      .run('fixture',guest,'Roda de teste','Lia',Number(expires)*1000 + 60000);
    const accepted = await directory(token);
    assert.equal(accepted.headers.get('Set-Cookie'), null);
    assert.equal((await accepted.json()).rodas[0].mine, 1);
    const changed = token.slice(0,-1) + (token.endsWith('0') ? '1' : '0');
    for (const invalid of [guest, changed]) {
      const response = await directory(invalid);
      assert.equal((await response.json()).rodas[0].mine, 0);
      assert.match(response.headers.get('Set-Cookie'), /HttpOnly; SameSite=Strict; Secure/);
    }
    clock.mock.mockImplementation(() => Number(expires)*1000);
    const expired = await directory(token);
    assert.equal((await expired.json()).rodas[0].mine, 0);
    assert.ok(expired.headers.get('Set-Cookie'));
  } finally { sqlite.close(); }
});

test('API limits JSON bytes including bodies with no declared length', async () => {
  const {sqlite, db} = chatDatabase();
  const send = (body, headers={}) => api(new Request('https://localhost/api/rooms/livre', {
    method:'POST', headers:{'Content-Type':'application/json', ...headers}, body, duplex:'half'
  }), db);
  try {
    const json = JSON.stringify({action:'poll', nickname:'Lia'});
    assert.equal((await send(json.padEnd(8192))).status, 200);
    assert.equal((await send(json, {'Content-Length':'8193'})).status, 413);
    const body = new ReadableStream({start(controller) {
      controller.enqueue(new TextEncoder().encode(json.padEnd(8191)));
      controller.enqueue(new TextEncoder().encode('á'));
      controller.close();
    }});
    assert.equal((await send(body)).status, 413);
  } finally { sqlite.close(); }
});

test('rate limits are atomic, shared by network and reset in the next minute', async t => {
  const {sqlite, db} = chatDatabase();
  const start = Math.floor(Date.now()/60000)*60000;
  const clock = t.mock.method(Date, 'now', () => start);
  const send = (token, address) => api(new Request('https://localhost/api/rooms/livre', {
    method:'POST', headers:{Cookie:'terraco='+token,'Content-Type':'application/json'},
    body: JSON.stringify({action:'send', nickname:'Lia', body:'Olá', nonce:crypto.randomUUID()})
  }), db, address);
  try {
    const a = await issuedToken(db), b = await issuedToken(db);
    const address = '192.0.2.10';
    assert.equal((await send(a,address)).status, 200);
    sqlite.prepare("UPDATE api_rate_windows SET hits=29 WHERE subject=? AND operation='send'").run('guest:'+a.split('.')[0]);
    const pair = await Promise.all([send(a,address), send(a,address)]);
    assert.deepEqual(pair.map(r=>r.status).sort(), [200,429]);
    assert.equal(pair.find(r=>r.status===429).headers.get('Retry-After'), '60');
    assert.equal((await send(b,address)).status, 200);
    sqlite.exec("UPDATE api_rate_windows SET hits=300 WHERE subject LIKE 'network:%' AND operation='send'");
    assert.equal((await send(b,address)).status, 429);
    assert.equal((await send(b,'192.0.2.11')).status, 200);
    assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM messages').get().n, 4);
    clock.mock.mockImplementation(() => start + 60000);
    assert.equal((await send(a,address)).status, 200);
  } finally { sqlite.close(); }
});

test('open rooms reserve equivalent names across owners, including permanent and legacy rooms',async()=>{
  const {sqlite,db}=chatDatabase();
  const create=name=>api(new Request('http://localhost/api/rooms',{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'create',name,nickname:'Lia'})
  }),db);
  try{
    const permanent=await create('  CAFE   DA TARDE ');
    assert.equal(permanent.status,409);
    assert.match((await permanent.json()).error,/Já existe uma sala/);
    sqlite.prepare('INSERT INTO rodas(id,owner,name,host,expires) VALUES (?,?,?,?,?)')
      .run('legacy','host','Café com prosa','Ana',Date.now()+60000);
    assert.equal((await create('Cafe com PROSA')).status,409);
    const attempts=await Promise.all([create('Roda de violão'),create('roda  de VIOLAO')]);
    assert.deepEqual(attempts.map(r=>r.status).sort(),[201,409]);
    assert.match((await attempts.find(r=>r.status===409).json()).error,/Já existe uma sala/);
    sqlite.prepare('UPDATE rodas SET expires=0').run();
    assert.equal((await create('Café com prosa')).status,201);
    assert.equal((await create('Roda de violão')).status,201);
  }finally{sqlite.close()}
});

test('each owner can have five open rodas, released only by expiry',async()=>{
  const {sqlite,db}=chatDatabase();
  const owner=await issuedToken(db),visitor=await issuedToken(db);
  const call=(path,guest,body)=>api(new Request('http://localhost/api/rooms'+path,{
    method:'POST',headers:{Cookie:'terraco='+guest,'Content-Type':'application/json'},body:JSON.stringify(body)
  }),db,guest===owner?'192.0.2.10':'192.0.2.11');
  const create={action:'create',nickname:'Lia',name:'Café'};
  try{
    const names=['Amigos da Fé','Cinema','Leitura','Domingo','Culinária','Música'];
    const attempts=await Promise.all(names.map(name=>call('',owner,{...create,name})));
    assert.deepEqual(attempts.map(r=>r.status).sort(),[201,201,201,201,201,409]);
    assert.match((await attempts.find(r=>r.status===409).json()).error,/cinco rodas/);
    const created=await Promise.all(attempts.filter(r=>r.status===201).map(r=>r.json()));
    assert.equal((await call('',visitor,{...create,name:'Outra roda'})).status,201);
    const directory=await (await api(new Request('http://localhost/api/rooms?directory=1',{
      headers:{Cookie:'terraco='+owner}
    }),db)).json();
    assert.deepEqual(directory.rodas.filter(r=>r.mine).map(r=>r.name).sort(),created.map(r=>r.name).sort());
    const path='/'+created[0].id;
    assert.equal((await call(path,visitor,{action:'close'})).status,403);
    assert.equal((await call(path,owner,{action:'close'})).status,403);
    assert.equal((await call(path,visitor,{action:'poll',nickname:'Rui'})).status,200);
    sqlite.prepare('UPDATE rodas SET expires=0 WHERE id=?').run(created[0].id);
    assert.equal((await call('',owner,create)).status,201);
  }finally{sqlite.close()}
});

test('new sessions on the same connection share the five-room limit without sharing ownership',async()=>{
  const {sqlite,db}=chatDatabase();
  const create=(name,address)=>handleRequest(new Request('http://localhost/api/rooms',{
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({action:'create',name,nickname:'Lia'})
  }),db,address);
  try{
    const same='192.0.2.5';
    const attempts=await Promise.all(Array.from({length:7},(_,i)=>create('Roda '+i,i%2?same:'::ffff:c000:205')));
    assert.deepEqual(attempts.map(r=>r.status).sort(),[201,201,201,201,201,409,409]);
    const directory=await (await api(new Request('http://localhost/api/rooms?directory=1'),db,same)).json();
    assert.equal(directory.networkAtLimit,true);
    assert.equal(directory.rodas.filter(r=>r.mine).length,0);
    assert.match((await attempts.find(r=>r.status===409).json()).error,/conexão/);
    assert.equal((await create('Outra rede','2001:db8::2')).status,201);
    assert.equal((await create('Sem endereço',null)).status,503);
    const networks=sqlite.prepare('SELECT DISTINCT creation_network FROM rodas').all();
    assert.equal(networks.length,2);
    assert.ok(networks.every(row=>/^[0-9a-f]{64}$/.test(row.creation_network)));
    const {id}=await attempts.find(r=>r.status===201).json();
    sqlite.prepare('UPDATE rodas SET expires=0 WHERE id=?').run(id);
    assert.equal((await create('Nova vaga',same)).status,201);
  }finally{sqlite.close()}
});

test('room history records each admission and departure once, including room changes and timeouts',async()=>{
  const {sqlite,db}=chatDatabase();
  const guest=await issuedToken(db), reader=await issuedToken(db);
  const call=async(room,who,nickname,body={})=>{
    const response=await api(new Request('http://localhost/api/rooms/'+room,{
      method:'POST',headers:{Cookie:'terraco='+who,'Content-Type':'application/json'},
      body:JSON.stringify({action:'poll',nickname,...body})
    }),db);
    assert.equal(response.status,200);
    return response.json();
  };
  try{
    const first=await call('livre',reader,'Rui');
    assert.deepEqual(first.events.map(e=>[e.kind,e.nickname]),[['join','Rui']]);
    const afterEvent=first.events[0].id;
    await call('livre',guest,'Lia');
    await call('livre',guest,'Bia');
    await call('games',guest,'Bia');
    await call('livre',guest,'Bia',{action:'leave'}); // late request for the previous room
    const view=await call('livre',reader,'Rui',{afterEvent});
    // Presence keeps the admitted nickname for the whole visit to this room.
    assert.deepEqual(view.events.map(e=>[e.kind,e.nickname]),[['join','Lia'],['leave','Lia']]);
    assert.deepEqual((await call('livre',reader,'Rui',{afterEvent:view.events.at(-1).id})).events,[]);
    await call('games',guest,'Bia',{action:'leave'});
    await call('games',guest,'Bia',{action:'leave'});
    const again=await call('games',guest,'Bia');
    assert.deepEqual(again.events.map(e=>e.kind),['join','leave','join']);
    // Simulate the last heartbeat having arrived 36 seconds ago.
    sqlite.prepare('UPDATE presence SET seen=? WHERE guest=?').run(Date.now()-36000,guest.split('.')[0]);
    const expired=await call('games',reader,'Rui');
    assert.equal(expired.events.filter(e=>e.kind==='leave' && e.nickname==='Bia').length,2);
    const rejoined=await call('games',guest,'Bia',{afterEvent:expired.events.at(-1).id});
    assert.deepEqual(rejoined.events.map(e=>[e.kind,e.nickname]),[['join','Bia']]);
    assert.deepEqual(rejoined.messages,[]);
    assert.equal(sqlite.prepare('SELECT SUM(messages) AS n FROM room_activity').get().n,0);
  }finally{sqlite.close()}
});

test('message moderation uses room-specific authors and a private review queue',async()=>{
  const {db,sqlite}=chatDatabase();
  const sender=await issuedToken(db), reader=await issuedToken(db), other=await issuedToken(db);
  const call=(room,guest,data)=>api(new Request('http://localhost/api/rooms/'+room,{
    method:'POST',headers:{Cookie:'terraco='+guest,'Content-Type':'application/json'},
    body:JSON.stringify({nickname:'Mesmo apelido',...data})
  }),db);
  const poll={action:'poll'};
  const send={action:'send',nonce:crypto.randomUUID(),body:'Texto original'};
  try {
    const roda='roda-'+crypto.randomUUID();
    sqlite.prepare('INSERT INTO rodas(id,owner,name,host,expires) VALUES (?,?,?,?,?)').run(roda,sender.split('.')[0],'Teste','Lia',Date.now()+60000);
    for(const room of ['livre',roda]){
      const payload={...send,nonce:crypto.randomUUID()};
      const sent=await (await call(room,sender,payload)).json();
      const id=sent.messages.at(-1).id;
      const report={action:'reportMessage',reason:'spam',messageId:id};
      assert.equal((await call(room,sender,report)).status,404);
      assert.equal((await call(room,reader,report)).status,404);
      const history=await (await call(room,reader,poll)).json();
      const m=history.messages.at(-1);
      assert.match(m.author,/^[0-9a-f]{64}$/);
      assert.ok(!JSON.stringify(m).includes(sender.split('.')[0]));
      assert.equal(m.receipt,null);
      assert.equal((await call('games',reader,report)).status,404);
      assert.equal((await call(room,reader,{...report,reason:'inválido'})).status,400);
      await call(room,other,poll);
      for(const guest of [reader,reader,other])assert.equal((await call(room,guest,report)).status,200);
      const queued=sqlite.prepare('SELECT * FROM moderation_queue WHERE message_id=?').get(id);
      assert.equal(queued.reports,2);
      assert.equal(queued.body,send.body);
      const decision=room==='livre'?'remover':'arquivar';
      sqlite.prepare('INSERT INTO message_reviews VALUES (?,?,?)').run(id,decision,Date.now());
      assert.equal(sqlite.prepare('SELECT * FROM moderation_queue WHERE message_id=?').get(id),undefined);
      const result=await (await call(room,sender,payload)).json();
      assert.equal(result.messages.some(msg=>msg.id===id),decision==='arquivar');
      assert.equal(result.removed.includes(id),decision==='remover');
      assert.equal(sqlite.prepare('SELECT body FROM messages WHERE id=?').get(id).body,decision==='remover'?'':send.body);
    }
    const first=await (await call('games',sender,send)).json();
    const second=await (await call('games',other,{...send,nonce:crypto.randomUUID()})).json();
    assert.notEqual(first.messages[0].author,second.messages.at(-1).author);
    const again=await (await call('games',sender,{...send,nickname:'Novo nome',nonce:crypto.randomUUID()})).json();
    assert.equal(again.messages.at(-1).author,first.messages[0].author);
    const elsewhere=await (await call('cafe',sender,{...send,nonce:crypto.randomUUID()})).json();
    assert.notEqual(elsewhere.messages[0].author,first.messages[0].author);
    const id=elsewhere.messages[0].id;
    await call('cafe',reader,poll);
    await call('cafe',reader,{action:'reportMessage',messageId:id,reason:'outro'});
    sqlite.prepare("UPDATE messages SET sent=CAST(unixepoch('subsec')*1000 AS INTEGER)-7201000 WHERE id=?").run(id);
    assert.equal(sqlite.prepare('SELECT body FROM moderation_queue WHERE message_id=?').get(id).body,null);
    await purgeExpiredMessages(db);
    assert.equal(sqlite.prepare('SELECT body FROM moderation_queue WHERE message_id=?').get(id).body,null);
  } finally { sqlite.close() }
});

test('the lobby highlights available rooms with recurring activity, then live company',async()=>{
  const {sqlite,db}=chatDatabase();
  const directory=async()=> (await api(new Request('http://localhost/api/rooms?directory=1'),db)).json();
  const post=(id,guest,body)=>api(new Request('http://localhost/api/rooms/'+id,{
    method:'POST',headers:{Cookie:'terraco='+guest,'Content-Type':'application/json'},
    body:JSON.stringify({nickname:'Lia',...body})
  }),db);
  try {
    assert.deepEqual((await directory()).featured,[]);
    const guest=await issuedToken(db);
    const message={action:'send',nonce:crypto.randomUUID(),body:'Oi'};
    await post('livre',guest,message);
    await post('livre',guest,message);
    await post('livre',guest,{action:'poll'});
    assert.deepEqual({...sqlite.prepare("SELECT visits,messages FROM room_activity WHERE room='livre'").get()},{visits:1,messages:1});
    await post('livre',await issuedToken(db),{action:'poll'});
    const live=await directory();
    assert.deepEqual(live.featured,['livre']);
    assert.equal(live.recurring,false);
    const day=Math.floor(Date.now()/86400000);
    const history=sqlite.prepare('INSERT INTO room_activity(day,room,visits,messages) VALUES (?,?,?,?)');
    for(const [room,visits] of [['livre',10],['games',5],['musica',3],['cinema',1]]){
      if(room!=='livre')await post(room,await issuedToken(db),{action:'poll'});
      history.run(day-1,room,visits,8);
    }
    history.run(day-2,'games',2,1);
    history.run(day-1,'cafe',60,60); // empty today
    const ranked=await directory();
    assert.equal(ranked.recurring,true);
    assert.deepEqual(ranked.featured,['games','livre','musica']);
    for(let i=1;i<30;i++)await post('games',await issuedToken(db),{action:'poll'});
    assert.deepEqual((await directory()).featured,['livre','musica','cinema']);
  } finally {sqlite.close()}
});

test('two-hour retention hides expired history and deletes it across all rooms',async()=>{
  const {sqlite,db}=chatDatabase();
  try {
    const now=Date.now(), cutoff=now-7200000;
    const guest=await issuedToken(db), roda='roda-'+crypto.randomUUID();
    sqlite.prepare('INSERT INTO rodas(id,owner,name,host,expires) VALUES (?,?,?,?,?)').run(roda,guest.split('.')[0],'Conversa','Lia',now+60000);
    // Prime the request sweep before seeding data to test the read boundary independently.
    await api(new Request('http://localhost/api/rooms'),db);
    const insert=sqlite.prepare('INSERT INTO messages(room,guest,nickname,body,sent,nonce) VALUES (?,?,?,?,?,?)');
    for(const room of ['livre',roda]){
      for(const sent of [cutoff-1,cutoff,now-60000])insert.run(room,guest.split('.')[0],'Lia','texto',sent,crypto.randomUUID());
      for(const after of [0,1]){
        const response=await api(new Request('http://localhost/api/rooms/'+room,{method:'POST',
          headers:{Cookie:'terraco='+guest,'Content-Type':'application/json'},
          body:JSON.stringify({action:'poll',nickname:'Lia',after})}),db);
        const view=await response.json();
        assert.deepEqual(view.messages.map(m=>m.sent),[now-60000]);
      }
    }
    assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM messages').get().n,6);
    await purgeExpiredMessages(db,now);
    await purgeExpiredMessages(db,now);
    assert.equal(sqlite.prepare('SELECT COUNT(*) n FROM messages').get().n,2);
    assert.equal(sqlite.prepare('SELECT SUM(messages) n FROM room_activity').get().n,6);
  } finally {sqlite.close()}
});

test('public mentions reach the room and highlight only the chosen participant',async()=>{
  const {sqlite,db}=chatDatabase();
  const [sender,target,observer]=await Promise.all(Array.from({length:3},()=>issuedToken(db)));
  const call=(visitor,nickname,extra={},room='livre')=>api(new Request('http://localhost/api/rooms/'+room,{
    method:'POST',headers:{Cookie:'terraco='+visitor,'Content-Type':'application/json'},
    body:JSON.stringify({action:'poll',nickname,...extra})
  }),db);
  try{
    const first=await (await call(target,'Ana')).json();
    const id=first.participants.find(p=>p.mine).id;
    await call(observer,'Ana');
    const roster=await (await call(sender,'Rui')).json();
    assert.equal(new Set(roster.participants.map(p=>p.id)).size,3);
    assert.ok(!JSON.stringify(roster.participants).includes(target));
    const send={action:'send',body:'Você viu?',nonce:crypto.randomUUID(),recipient:id};
    const sent=await (await call(sender,'Rui',send)).json();
    assert.equal(sent.messages[0].recipientName,'Ana');
    assert.equal(sent.messages[0].forMe,0);
    const received=await (await call(target,'Ana Maria')).json();
    assert.equal(received.messages[0].forMe,1);
    const publicView=await (await call(observer,'Ana')).json();
    assert.equal(publicView.messages[0].body,send.body);
    assert.equal(publicView.messages[0].forMe,0);
    await call(target,'Ana Maria',{action:'leave'});
    assert.equal((await call(sender,'Rui',send)).status,200);
    assert.equal((await call(sender,'Rui',{...send,nonce:crypto.randomUUID()})).status,422);
    await call(target,'Ana Maria',{},'cafe');
    assert.equal((await call(sender,'Rui',{...send,nonce:crypto.randomUUID()},'cafe')).status,422);
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM messages').get().n,1);
  }finally{sqlite.close()}
});

test('directed messages keep each recipient’s chosen color after they leave or change it',async()=>{
  const {sqlite,db}=chatDatabase();
  try{
    const [sender,first,second]=await Promise.all(Array.from({length:3},()=>issuedToken(db)));
    const visit=async(token,extra={})=>{
      const response=await api(new Request('http://localhost/api/rooms/livre',{
        method:'POST',headers:{Cookie:'terraco='+token,'Content-Type':'application/json'},
        body:JSON.stringify({nickname:'Ana',action:'poll',...extra})
      }),db);
      assert.equal(response.status,200);
      return response.json();
    };
    const green=(await visit(first,{color:'verde'})).participants.find(p=>p.mine);
    const purple=(await visit(second,{color:'roxo'})).participants.find(p=>p.mine);
    const reentry=await visit(first,{color:'rosa',confirmColor:true});
    assert.equal(reentry.participants.find(p=>p.mine).color,'rosa');
    const heartbeat=await visit(first,{color:'verde'});
    assert.equal(heartbeat.participants.find(p=>p.mine).color,'rosa');
    await visit(first,{color:'verde',confirmColor:true});
    const roster=await visit(sender,{color:'desconhecida'});
    assert.equal(roster.participants.find(p=>p.mine).color,'azul');
    for(const person of [green,purple]){
      await visit(sender,{action:'send',recipient:person.id,recipientColor:'rosa',body:'Olá!',nonce:crypto.randomUUID()});
    }
    await visit(first,{action:'leave'});
    const rejoined=await visit(first,{color:'rosa'});
    assert.equal(rejoined.participants.find(p=>p.mine).color,'rosa');
    for(const token of [sender,first,second]){
      const history=await visit(token);
      assert.deepEqual(history.messages.map(m=>m.recipientColor),['verde','roxo']);
    }
  }finally{sqlite.close()}
});

test('two guests share room messages while other rooms stay separate',async()=>{
  const {sqlite,db}=chatDatabase();
  const lobby=()=>api(new Request('http://localhost/api/rooms'),db);
  const cookie=async()=>(await lobby()).headers.get('Set-Cookie').split(';')[0];
  const a=await cookie(),b=await cookie();
  const post=(room,session,data)=>api(new Request('http://localhost/api/rooms/'+room,{method:'POST',headers:{Cookie:session,'Content-Type':'application/json'},body:JSON.stringify(data)}),db);
  const payload={action:'send',nickname:'Lia',body:'Oi! :) 👋',nonce:crypto.randomUUID()};
  const sent=await (await post('livre',a,payload)).json();
  assert.equal(sent.messages[0].mine,1);
  assert.equal(sent.messages[0].receipt,payload.nonce);
  await post('livre',a,payload);
  const received=await (await post('livre',b,{action:'poll',nickname:'Rui'})).json();
  assert.equal(received.messages.length,1);
  assert.equal(received.messages[0].body,payload.body);
  assert.equal(received.messages[0].mine,0);
  assert.equal(received.messages[0].receipt,null);
  assert.deepEqual(received.participants.filter(p=>!p.recent).map(p=>p.nickname),['Lia','Rui']);
  assert.equal((await (await lobby()).json()).livre,2);
  const other=await (await post('games',b,{action:'poll',nickname:'Rui'})).json();
  assert.deepEqual(other.messages,[]);
  await post('livre',a,{action:'leave'});
  assert.deepEqual(await (await lobby()).json(),{games:1});
  assert.equal((await post('games',b,{...payload,body:' '})).status,400);
  assert.equal((await post('games',b,{...payload,body:{file:'foto.png'}})).status,400);
  sqlite.close();
});

test('a shared roda welcomes a friend, records reports and closes after standing empty',async()=>{
  const {sqlite,db}=chatDatabase();
  const call=(path,session,body)=>api(new Request('http://localhost/api/rooms'+path,{
    method:body?'POST':'GET',headers:{Cookie:session,'Content-Type':'application/json'},body:JSON.stringify(body)
  }),db);
  const host='terraco='+await issuedToken(db), friend='terraco='+await issuedToken(db);
  const create={action:'create',nickname:'Dani',name:'Uma música para hoje?'};
  assert.equal((await call('',host,{...create,name:' '.repeat(4)})).status,400);
  assert.equal((await call('',host,{...create,name:'x'.repeat(61)})).status,400);
  const attempts=await Promise.all([call('',host,create),call('',host,create)]);
  assert.deepEqual(attempts.map(r=>r.status).sort(),[201,409]);
  const {id}=await attempts.find(r=>r.status===201).json();
  const path='/'+id;
  assert.equal((await (await call(path,friend)).json()).name,create.name);
  const poll={action:'poll',nickname:'Dani'};
  await call(path,host,poll);
  const directory=async()=> (await call('?directory=1',friend)).json();
  const initial=await directory();
  assert.equal(initial.rodas[0].welcomed,0);
  assert.equal(initial.counts[id],1);
  assert.equal(initial.rodas[0].mine,0);
  const hostDirectory=await (await call('?directory=1',host)).json();
  assert.equal(hostDirectory.rodas[0].mine,1);
  assert.equal((await (await call(path,friend)).json()).host,'Dani');
  sqlite.prepare('UPDATE presence SET seen=? WHERE room=?').run(Date.now()-45000,id);
  const whileSharing=await directory();
  assert.equal(whileSharing.counts[id],undefined);
  assert.equal(whileSharing.recent[id],1);
  const visitor=await (await call(path,friend,{action:'poll',nickname:'Bia'})).json();
  assert.deepEqual(visitor.participants.filter(p=>!p.recent).map(p=>p.nickname),['Bia']);
  assert.equal(visitor.participants.find(p=>p.nickname==='Dani').recent,1);
  assert.equal(visitor.participants.find(p=>p.nickname==='Bia').mine,1);
  sqlite.prepare('UPDATE presence SET seen=? WHERE nickname=?').run(Date.now()-125000,'Dani');
  const afterGrace=await (await call(path,friend,{action:'poll',nickname:'Bia'})).json();
  assert.deepEqual(afterGrace.participants.map(p=>p.nickname),['Bia']);
  const message={action:'send',nickname:'Bia',body:'Cheguei pelo convite!',nonce:crypto.randomUUID()};
  await call(path,friend,message);
  assert.equal((await (await call(path,host,poll)).json()).messages[0].body,message.body);
  assert.equal((await directory()).rodas[0].welcomed,1);
  for(let n=0;n<2;n++)assert.equal((await call(path,friend,{action:'report'})).status,200);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM room_reports').get().n,1);
  await call(path,friend,{action:'leave'});
  const before=Date.now();
  await call(path,host,{action:'leave'});
  const expires=sqlite.prepare('SELECT expires FROM rodas WHERE id=?').get(id).expires;
  assert.ok(expires>=before+1800000 && expires<=Date.now()+1800000);
  sqlite.prepare('UPDATE rodas SET expires=? WHERE id=?').run(Date.now()-1,id);
  assert.equal((await directory()).rodas.length,0);
  assert.equal((await call(path,friend)).status,410);
  assert.equal((await call(path,friend,poll)).status,410);
  const next=await call('',host,create);
  assert.equal(next.status,201);
  assert.notEqual((await next.json()).id,id);
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM messages WHERE room=?').get(id).n,0);
  assert.equal((await call(path,friend)).status,410);
  sqlite.close();
});

for (const kind of ['fixed room','roda']) {
  test(kind+' admits only one visitor to the last seat and releases inactive seats',async()=>{
    const {sqlite,db}=chatDatabase();
    const guests=await Promise.all(Array.from({length:32},()=>issuedToken(db)));
    const post=(path,guest,body)=>api(new Request('http://localhost/api/rooms'+path,{
      method:'POST',headers:{Cookie:'terraco='+guest,'Content-Type':'application/json'},
      body:JSON.stringify({nickname:'Visitante',...body})
    }),db);
    try {
      const room=kind==='roda'?(await (await post('',guests[0],{action:'create',name:'Teste'})).json()).id:'livre';
      const join=guest=>post('/'+room,guest,{action:'poll'});
      const send=(guest,body)=>post('/'+room,guest,{action:'send',body,nonce:crypto.randomUUID()});
      for(const guest of guests.slice(0,29))assert.equal((await join(guest)).status,200);
      const contenders=guests.slice(29);
      const attempts=await Promise.all(contenders.map(join));
      assert.deepEqual(attempts.map(res=>res.status).sort(),[200,409,409]);
      const outsider=contenders[attempts.findIndex(res=>res.status===409)];
      const directory=await (await api(new Request('http://localhost/api/rooms?directory=1'),db)).json();
      assert.equal(directory.capacity,30);
      assert.equal(directory.counts[room],30);
      assert.equal((await send(guests[0],'Estou na sala')).status,200);
      assert.equal((await post('/games',outsider,{action:'poll'})).status,200);
      assert.equal((await send(outsider,'Sem vaga')).status,409);
      assert.equal(sqlite.prepare('SELECT room FROM presence WHERE guest=?').get(outsider.split('.')[0]).room,'games');
      assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM messages WHERE room=?').get(room).n,1);
      assert.equal((await post('/'+room,guests[0],{action:'leave'})).status,200);
      assert.equal((await join(outsider)).status,200);
      assert.equal((await join(guests[0])).status,409);
      sqlite.prepare('UPDATE presence SET seen=? WHERE guest=?').run(Date.now()-35000,guests[1].split('.')[0]);
      const reentry=await join(guests[0]);
      assert.equal(reentry.status,200);
      const view=await reentry.json();
      assert.equal(view.participants.filter(p=>!p.recent).length,30);
      assert.equal(view.participants.filter(p=>p.recent).length,1);
      assert.equal((await join(guests[1])).status,409);
    } finally {sqlite.close()}
  });
}

test('IPv6 /64 prefixes share quotas, cookie-less session floods are capped, and cross-site POSTs fail',async()=>{
  const {sqlite,db}=chatDatabase();
  const create=(name,address)=>handleRequest(new Request('https://localhost/api/rooms',{
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({action:'create',name,nickname:'Lia'})
  }),db,address);
  try{
    const hosts=[
      '2001:db8:abcd:12::1',
      '2001:0db8:abcd:0012:ffff:1111:2222:3333',
      '2001:db8:abcd:12:1::9',
      '2001:db8:abcd:12:2::9',
      '2001:db8:abcd:12:3::9',
      '2001:db8:abcd:12:4::9'
    ];
    const results=[];
    for(let i=0;i<hosts.length;i++)results.push((await create('Subrede '+i,hosts[i])).status);
    assert.deepEqual(results,[201,201,201,201,201,409]);
    assert.equal((await create('Outra subrede','2001:db8:abcd:13::1')).status,201);
    const lanResults=[];
    for(let i=0;i<6;i++)lanResults.push((await create('LAN '+i,i%2?'fe80::1234:5678%14':'fe80::abcd:ef01%eth0')).status);
    assert.deepEqual(lanResults,[201,201,201,201,201,409]);

    const crossSite=await handleRequest(new Request('https://localhost/api/rooms/livre',{
      method:'POST',
      headers:{'Content-Type':'application/json','Sec-Fetch-Site':'cross-site'},
      body:JSON.stringify({action:'poll',nickname:'Lia'})
    }),db,'198.51.100.20');
    assert.equal(crossSite.status,400);

    const floodIp='198.51.100.77';
    for(let i=0;i<60;i++){
      const res=await handleRequest(new Request('https://localhost/api/rooms/livre',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({action:'poll',nickname:'Bot'})
      }),db,floodIp);
      assert.ok([200,409].includes(res.status));
    }
    const blocked=await handleRequest(new Request('https://localhost/api/rooms/games',{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({action:'poll',nickname:'Bot'})
    }),db,floodIp);
    assert.equal(blocked.status,429);
    assert.equal(blocked.headers.get('Set-Cookie'),null);
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM presence WHERE room='games'").get().n,0);
  }finally{sqlite.close()}
});

test('stale fixed-room presence is indexed and purged without duplicating departure events',async()=>{
  const {sqlite,db}=chatDatabase();
  try{
    const plan=sqlite.prepare("EXPLAIN QUERY PLAN SELECT COUNT(*) FROM presence WHERE room='livre' AND seen>0").all();
    assert.match(JSON.stringify(plan),/presence_room_seen/);
    const guest=await issuedToken(db);
    const res=await api(new Request('http://localhost/api/rooms/livre',{
      method:'POST',headers:{Cookie:'terraco='+guest,'Content-Type':'application/json'},
      body:JSON.stringify({action:'poll',nickname:'Lia'})
    }),db);
    assert.equal(res.status,200);
    const now=Date.now();
    sqlite.prepare('UPDATE presence SET seen=? WHERE guest=?').run(now-121000,guest.split('.')[0]);
    await purgeExpiredMessages(db,now);
    await purgeExpiredMessages(db,now);
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM presence').get().n,0);
    const events=sqlite.prepare("SELECT kind,nickname FROM room_events WHERE room='livre' ORDER BY id").all();
    assert.deepEqual(events.map(e=>[e.kind,e.nickname]),[['join','Lia'],['leave','Lia']]);
  }finally{sqlite.close()}
});

test('background heartbeats from an older tab do not steal presence or inflate room activity',async()=>{
  const {sqlite,db}=chatDatabase();
  const guest=await issuedToken(db);
  const poll=(room,extra={})=>api(new Request('http://localhost/api/rooms/'+room,{
    method:'POST',headers:{Cookie:'terraco='+guest,'Content-Type':'application/json'},
    body:JSON.stringify({action:'poll',nickname:'Lia',...extra})
  }),db);
  try{
    assert.equal((await poll('livre',{confirmColor:true})).status,200);
    assert.equal((await poll('cinema',{confirmColor:true})).status,200);
    const staleTab=await poll('livre',{heartbeat:true});
    assert.equal(staleTab.status,409);
    assert.match((await staleTab.json()).error,/outra aba/);
    assert.equal(sqlite.prepare('SELECT room FROM presence WHERE guest=?').get(guest.split('.')[0]).room,'cinema');
    assert.equal(sqlite.prepare("SELECT visits FROM room_activity WHERE room='livre'").get().visits,1);
    assert.equal(sqlite.prepare("SELECT visits FROM room_activity WHERE room='cinema'").get().visits,1);
    const events=sqlite.prepare("SELECT room,kind FROM room_events ORDER BY id").all();
    assert.deepEqual(events.map(e=>[e.room,e.kind]),[['livre','join'],['livre','leave'],['cinema','join']]);

    sqlite.prepare('UPDATE presence SET seen=? WHERE guest=?').run(Date.now()-36000,guest.split('.')[0]);
    assert.equal((await poll('livre',{heartbeat:true})).status,200);
  }finally{sqlite.close()}
});

test('api accepts an explicit injected clock without monkey-patching Date.now',async()=>{
  const {sqlite,db}=chatDatabase();
  try{
    const t0=1_800_000_000_000;
    const res1=await api(new Request('https://localhost/api/rooms'),db,'192.0.2.50',t0);
    const token=res1.headers.get('Set-Cookie').split(';')[0].slice('terraco='.length);
    const expiredAt=t0+30*24*60*60*1000+1000;
    const res2=await api(new Request('https://localhost/api/rooms',{
      headers:{Cookie:'terraco='+token}
    }),db,'192.0.2.50',expiredAt);
    assert.ok(res2.headers.get('Set-Cookie'));
  }finally{sqlite.close()}
});

test('leaving uses the injected clock for departures and roda expiry, far from wall-clock time',async()=>{
  const {sqlite,db}=chatDatabase();
  const t0=1_900_000_000_000, addr='192.0.2.60';
  const call=async(path,cookie,body,now)=>handleRequest(new Request('http://localhost/api/rooms'+path,{
    method:'POST',headers:{Cookie:'terraco='+cookie,'Content-Type':'application/json'},body:JSON.stringify(body)
  }),db,addr,now);
  try{
    const first=await handleRequest(new Request('http://localhost/api/rooms'),db,addr,t0);
    const token=first.headers.get('Set-Cookie').split(';')[0].slice('terraco='.length);
    const created=await (await call('',token,{action:'create',name:'Roda no futuro',nickname:'Lia'},t0)).json();
    assert.equal((await call('/'+created.id,token,{action:'poll',nickname:'Lia'},t0+1000)).status,200);
    assert.equal((await call('/'+created.id,token,{action:'leave'},t0+2000)).status,200);
    assert.equal(sqlite.prepare('SELECT expires FROM rodas WHERE id=?').get(created.id).expires,t0+2000+1800000);
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM presence').get().n,0);
    const leave=sqlite.prepare("SELECT sent FROM room_events WHERE room=? AND kind='leave'").all(created.id);
    assert.deepEqual(leave.map(e=>e.sent),[t0+2000]);
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM room_departures').get().n,0);
  }finally{sqlite.close()}
});

test('API rejects control characters, malformed recipients and unsafe cursors at the edge',async()=>{
  const {sqlite,db}=chatDatabase();
  const token=await issuedToken(db);
  const post=(path,body)=>api(new Request('http://localhost/api/rooms'+path,{
    method:'POST',headers:{Cookie:'terraco='+token,'Content-Type':'application/json'},body:JSON.stringify(body)
  }),db);
  try{
    assert.equal((await post('/livre',{action:'poll',nickname:'Li\na'})).status,400);
    assert.equal((await post('/livre',{action:'poll',nickname:'Li\u202ea'})).status,400);
    assert.equal((await post('',{action:'create',name:'Sala\u0000x',nickname:'Lia'})).status,400);
    const send={action:'send',nickname:'Lia',nonce:crypto.randomUUID()};
    assert.equal((await post('/livre',{...send,body:'oi\u0007'})).status,400);
    assert.equal((await post('/livre',{...send,body:'família 👨\u200d👩\u200d👧'})).status,200);
    for(const recipient of ['',7,{},'abc'])assert.equal((await post('/livre',{...send,nonce:crypto.randomUUID(),body:'oi',recipient})).status,400);
    const view=await (await post('/livre',{action:'poll',nickname:'Lia',after:'Infinity',afterEvent:1.5})).json();
    assert.equal(view.messages.length,1);
  }finally{sqlite.close()}
});
