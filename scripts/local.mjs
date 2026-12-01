import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { api } from '../api.mjs';
const root = new URL('../',import.meta.url);
mkdirSync(new URL('.chat-data/',root),{recursive:true});
const sqlite = new DatabaseSync(fileURLToPath(new URL('.chat-data/terraco.sqlite',root)));
sqlite.exec(readFileSync(new URL('drizzle/0000_chat.sql',root),'utf8'));
const db={prepare(sql){const statement=sqlite.prepare(sql);return {bind(...args){return {
  all:()=>({results:statement.all(...args)}),run:()=>statement.run(...args)
}}}}};
const types={'html':'text/html','js':'text/javascript','css':'text/css','svg':'image/svg+xml'};
const paths=new Set(['/index.html','/app.js','/rooms.js','/art.js','/style.css','/favicon.svg']);
const server=http.createServer(async (req,res)=>{
  try {
    const url=new URL(req.url,'http://'+req.headers.host);
    if(url.pathname.startsWith('/api/')){
      const buffers=[];let size=0;
      for await(const chunk of req){size+=chunk.length;if(size>8192){res.writeHead(413).end();return} buffers.push(chunk)}
      const request=new Request(url,{method:req.method,headers:req.headers,body:buffers.length?Buffer.concat(buffers):undefined});
      const response=await api(request,db);
      res.writeHead(response.status,Object.fromEntries(response.headers));
      res.end(await response.text());return;
    }
    const path=url.pathname==='/'?'/index.html':url.pathname;
    if(!paths.has(path)){res.writeHead(404).end();return}
    res.setHeader('Content-Type',types[path.split('.').pop()]+'; charset=utf-8');
    res.end(readFileSync(new URL('public'+path,root)));
  } catch(error){console.error(error.message);res.writeHead(500).end('Serviço indisponível.')}
});
server.listen(Number(process.env.PORT||4173),process.env.HOST||'127.0.0.1',()=>console.log('Terraço em http://'+server.address().address+':'+server.address().port));
