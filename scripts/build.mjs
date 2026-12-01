import {readFileSync,writeFileSync,mkdirSync,readdirSync,copyFileSync} from 'node:fs';
const root=new URL('../',import.meta.url);
const read=path=>readFileSync(new URL(path,root),'utf8');
const mime={html:'text/html',js:'text/javascript',css:'text/css',svg:'image/svg+xml'};
const assets={};
for(const name of readdirSync(new URL('public/',root))) assets['/'+name]=[mime[name.split('.').pop()],read('public/'+name)];
const api=read('api.mjs').replace("import { rooms } from './public/rooms.js';",read('public/rooms.js').replace('export const','const'));
const worker=api+'\nconst assets='+JSON.stringify(assets)+';\n'+`export default {
  async fetch(request,env){
    const path=new URL(request.url).pathname;
    if(path.startsWith('/api/')) return api(request,env.DB);
    const file=assets[path==='/'?'/index.html':path];
    return Array.isArray(file)?new Response(file[1],{headers:{'Content-Type':file[0]+'; charset=utf-8'}}):new Response('Página inexistente',{status:404});
  }
};`;
for(const path of ['dist/server/','dist/.openai/','dist/drizzle/']) mkdirSync(new URL(path,root),{recursive:true});
writeFileSync(new URL('dist/server/index.js',root),worker);
for(const path of ['.openai/hosting.json','drizzle/0000_chat.sql']) copyFileSync(new URL(path,root),new URL('dist/'+path,root));
