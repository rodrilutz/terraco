import http from 'node:http';
import { execFile } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { api, purgeExpiredMessages } from '../api.mjs';
import {maxBodyBytes} from '../api-protection.mjs';
const root = new URL('../',import.meta.url);
mkdirSync(new URL('.chat-data/',root),{recursive:true});
const sqlite = new DatabaseSync(fileURLToPath(new URL('.chat-data/terraco.sqlite',root)));
sqlite.exec('CREATE TABLE IF NOT EXISTS local_migrations (file TEXT PRIMARY KEY)');
sqlite.exec('BEGIN IMMEDIATE');
try {
  for (const file of readdirSync(new URL('drizzle/',root)).filter(name=>name.endsWith('.sql')).sort()) {
    if(sqlite.prepare('SELECT 1 FROM local_migrations WHERE file=?').get(file))continue;
    sqlite.exec(readFileSync(new URL('drizzle/'+file,root),'utf8'));
    sqlite.prepare('INSERT INTO local_migrations VALUES (?)').run(file);
  }
  sqlite.exec('COMMIT');
}catch(error){sqlite.exec('ROLLBACK');throw error}
const db={prepare(sql){const statement=sqlite.prepare(sql);return {bind(...args){return {
  all:()=>({results:statement.all(...args)}),run:()=>statement.run(...args)
}}}}};
await purgeExpiredMessages(db);
setInterval(()=>purgeExpiredMessages(db).catch(console.error),60000).unref();
const types={'html':'text/html','js':'text/javascript','css':'text/css','svg':'image/svg+xml'};
const paths=new Set(['/index.html','/app.js','/rooms.js','/art.js','/moderation.js','/participants.js','/colors.js','/message-delivery.js','/room-api.js','/style.css','/favicon.svg','/emoji.svg']);
const server=http.createServer(async (req,res)=>{
  try {
    const url=new URL(req.url,'http://'+req.headers.host);
    if(url.pathname.startsWith('/api/')){
      const buffers=[];let size=0;
      for await(const chunk of req){
        size+=chunk.length;
        if(size>maxBodyBytes){
          res.writeHead(413,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}).end(JSON.stringify({error:'O pedido ultrapassa o limite de 8 KiB.'}));
          return;
        }
        buffers.push(chunk);
      }
      const request=new Request(url,{method:req.method,headers:req.headers,body:buffers.length?Buffer.concat(buffers):undefined});
      const response=await api(request,db,req.socket.remoteAddress);
      res.writeHead(response.status,Object.fromEntries(response.headers));
      res.end(await response.text());return;
    }
    const path=url.pathname==='/'?'/index.html':url.pathname;
    if(!paths.has(path)){res.writeHead(404).end();return}
    res.setHeader('Content-Type',types[path.split('.').pop()]+'; charset=utf-8');
    res.end(readFileSync(new URL('public'+path,root)));
  } catch(error){console.error(error.message);res.writeHead(500).end('Serviço indisponível.')}
});
server.listen(Number(process.env.PORT||4173),process.env.HOST||'127.0.0.1',()=>{
  const url = new URL('http://' + server.address().address.replace(/^.*:.*$/, '[$&]') + ':' + server.address().port);
  console.log('Terraço em ' + url.href);
  if (process.platform === 'win32' && process.argv.includes('--open')) {
    execFile('rundll32.exe', ['url.dll,FileProtocolHandler', url.href], error => {
      if (error) console.error('Abra o Terraço no navegador em ' + url.href);
    });
  }
});
