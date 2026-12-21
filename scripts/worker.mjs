import {api, purgeExpiredMessages} from '../api.mjs';
import assets from 'terraco:assets';
import {securityHeaders} from './http-assets.mjs';

export {api, purgeExpiredMessages};

export default {
  async scheduled(event, env) {
    await purgeExpiredMessages(env.DB);
  },
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    if (path.startsWith('/api/')) {
      return api(request, env.DB, request.headers.get('CF-Connecting-IP'));
    }
    const file = assets[path === '/' ? '/index.html' : path];
    if (!Array.isArray(file)) return new Response('Página inexistente', {status: 404, headers: {'X-Content-Type-Options': 'nosniff'}});
    return new Response(file[1], {headers: {...securityHeaders, 'Content-Type': file[0] + '; charset=utf-8'}});
  }
};
