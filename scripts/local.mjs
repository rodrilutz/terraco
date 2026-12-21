import http from 'node:http';
import { execFile } from 'node:child_process';
import { readdirSync, mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { api, purgeExpiredMessages } from '../api.mjs';
import { maxBodyBytes } from '../api-protection.mjs';
import { openMigratedDb } from './sqlite-db.mjs';
import { mimeTypeOf, securityHeaders } from './http-assets.mjs';

const root = new URL('../',import.meta.url);
const dbFile = process.env.TERRACO_DB;
if (!dbFile) mkdirSync(new URL('.chat-data/',root),{recursive:true});
const { db } = openMigratedDb(dbFile || fileURLToPath(new URL('.chat-data/terraco.sqlite',root)));

await purgeExpiredMessages(db);
setInterval(()=>purgeExpiredMessages(db).catch(console.error),60000).unref();

const paths=new Set(
  readdirSync(new URL('public/',root),{withFileTypes:true})
    .filter(entry=>entry.isFile() && mimeTypeOf(entry.name))
    .map(entry=>'/'+entry.name)
);

const server=http.createServer(async (req,res)=>{
  try {
    let url;
    try {
      url=new URL(req.url,'http://'+(req.headers.host||'localhost'));
    } catch {
      res.writeHead(400,{'X-Content-Type-Options':'nosniff'}).end('Requisição inválida.');
      return;
    }
    if(url.pathname.startsWith('/api/')){
      const sendTooLarge=()=>{
        if(!res.headersSent){
          res.writeHead(413,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Connection':'close'})
            .end(JSON.stringify({error:'O pedido ultrapassa o limite de 8 KiB.'}));
        }
      };
      const drainAndReject=()=>{
        let drained=0;
        const killTimer=setTimeout(()=>{sendTooLarge();req.destroy()},2000);
        killTimer.unref();
        req.on('data',chunk=>{
          drained+=chunk.length;
          if(drained>2*1024*1024){clearTimeout(killTimer);sendTooLarge();req.destroy()}
        });
        req.once('end',()=>{clearTimeout(killTimer);sendTooLarge()});
        req.once('close',()=>clearTimeout(killTimer));
        req.resume();
      };
      if(Number(req.headers['content-length'])>maxBodyBytes){
        drainAndReject();
        return;
      }
      const buffers=[];let size=0;
      for await(const chunk of req.iterator({destroyOnReturn:false})){
        size+=chunk.length;
        if(size>maxBodyBytes){
          buffers.length=0;
          drainAndReject();
          return;
        }
        buffers.push(chunk);
      }
      const request=new Request(url,{method:req.method,headers:req.headers,body:buffers.length?Buffer.concat(buffers):undefined});
      const response=await api(request,db,req.socket.remoteAddress);
      const headers=Object.fromEntries(response.headers);
      const cookies=response.headers.getSetCookie();
      if(cookies.length)headers['set-cookie']=cookies;
      res.writeHead(response.status,headers);
      res.end(await response.text());return;
    }
    const path=url.pathname==='/'?'/index.html':url.pathname;
    if(!paths.has(path)){res.writeHead(404,{'X-Content-Type-Options':'nosniff'}).end();return}
    const file=await readFile(new URL('public'+path,root));
    res.writeHead(200,{...securityHeaders,'Content-Type':mimeTypeOf(path)+'; charset=utf-8'});
    res.end(file);
  } catch(error){
    console.error(error.message);
    if(!res.headersSent)res.writeHead(500,{'X-Content-Type-Options':'nosniff'}).end('Serviço indisponível.');
    else res.destroy();
  }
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
