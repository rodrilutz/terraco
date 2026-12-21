import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync, spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {DatabaseSync} from 'node:sqlite';
import {api as handleRequest} from '../api.mjs';
import {openMigratedDb} from './sqlite-db.mjs';

const api=(request,db,address='192.0.2.10',now)=>handleRequest(request,db,address,now);

async function issuedToken(db) {
  const response = await api(new Request('https://localhost/api/rooms'), db);
  assert.equal(response.status, 200);
  return response.headers.get('Set-Cookie').split(';')[0].slice('terraco='.length);
}

test('moderar CLI lists and closes reported rodas while keeping message moderation intact',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'terraco-moderar-'));
  const dbPath=join(dir,'terraco.sqlite');
  const {sqlite,db}=openMigratedDb(dbPath);
  const script=fileURLToPath(new URL('./moderar.mjs',import.meta.url));
  const runCli=(...args)=>execFileSync(process.execPath,[script,...args],{
    env:{...process.env,TERRACO_DB:dbPath},encoding:'utf8'
  }).trim();
  try{
    const host=await issuedToken(db), reporter=await issuedToken(db);
    const created=await (await api(new Request('http://localhost/api/rooms',{
      method:'POST',headers:{Cookie:'terraco='+host,'Content-Type':'application/json'},
      body:JSON.stringify({action:'create',name:'Roda suspeita',nickname:'Autor'})
    }),db)).json();
    await api(new Request('http://localhost/api/rooms/'+created.id,{
      method:'POST',headers:{Cookie:'terraco='+host,'Content-Type':'application/json'},
      body:JSON.stringify({action:'send',nickname:'Autor',body:'Mensagem na roda',nonce:crypto.randomUUID()})
    }),db);
    const reportRes=await api(new Request('http://localhost/api/rooms/'+created.id,{
      method:'POST',headers:{Cookie:'terraco='+reporter,'Content-Type':'application/json'},
      body:JSON.stringify({action:'report'})
    }),db);
    assert.equal(reportRes.status,200);
    sqlite.close();

    const listed=JSON.parse(runCli('listar'));
    assert.equal(listed.tipo,'roda');
    assert.equal(listed.id,created.id);
    assert.equal(listed.denúncias,1);
    assert.equal(listed.ativa,true);

    assert.match(runCli('arquivar',created.id),/Revisão da roda registrada/);
    assert.equal(runCli('listar'),'Nenhuma denúncia pendente.');

    assert.match(runCli('encerrar',created.id),/Revisão da roda registrada/);
    const verify=new DatabaseSync(dbPath,{readOnly:true});
    try{
      assert.equal(verify.prepare('SELECT COUNT(*) AS n FROM rodas WHERE id=?').get(created.id).n,0);
      assert.equal(verify.prepare('SELECT COUNT(*) AS n FROM messages WHERE room=?').get(created.id).n,0);
    }finally{verify.close()}
  }finally{
    try{sqlite.close()}catch{}
    rmSync(dir,{recursive:true,force:true});
  }
});

test('local HTTP server sets security headers and returns 413 without ECONNRESET on large payloads',async()=>{
  const script=fileURLToPath(new URL('./local.mjs',import.meta.url));
  const child=spawn(process.execPath,[script],{
    env:{...process.env,PORT:'0',HOST:'127.0.0.1',TERRACO_DB:':memory:'},
    stdio:['ignore','pipe','pipe']
  });
  try{
    const url=await new Promise((resolve,reject)=>{
      let out='';
      child.stdout.setEncoding('utf8');
      child.stdout.on('data',chunk=>{
        out+=chunk;
        const match=out.match(/Terraço em (http:\/\/[^\s]+)/);
        if(match)resolve(match[1]);
      });
      child.once('exit',code=>reject(new Error('local.mjs exited early: '+code)));
    });
    const home=await fetch(url);
    assert.equal(home.status,200);
    assert.match(home.headers.get('Content-Security-Policy')||'',/default-src 'self'/);
    assert.equal(home.headers.get('X-Content-Type-Options'),'nosniff');
    const lobby=await fetch(new URL('/api/rooms',url));
    assert.match(lobby.headers.getSetCookie()[0]||'',/^terraco=/);

    const fixedLarge=await fetch(new URL('/api/rooms/livre',url),{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({action:'send',body:'a'.repeat(262144)})
    });
    assert.equal(fixedLarge.status,413);
    assert.match((await fixedLarge.json()).error,/8 KiB/);

    const streamedLarge=await fetch(new URL('/api/rooms/livre',url),{
      method:'POST',headers:{'Content-Type':'application/json'},duplex:'half',
      body:new ReadableStream({
        start(controller){
          for(let i=0;i<16;i++)controller.enqueue(new Uint8Array(16384).fill(97));
          controller.close();
        }
      })
    });
    assert.equal(streamedLarge.status,413);
  }finally{
    child.kill();
    await once(child,'exit').catch(()=>{});
  }
});
