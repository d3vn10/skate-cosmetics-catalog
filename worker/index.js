// Serves /img/* from the private R2 bucket (binding IMAGES) and everything else from the static assets.
// Keys are the game's texture names plus an extension, e.g. /img/thumbnail/tool/own_sticker_adidas_00001.webp.
const TYPES = { webp: 'image/webp', avif: 'image/avif', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg' };

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/img/')) return env.ASSETS.fetch(request);
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405 });

    let key;
    try { key = decodeURIComponent(url.pathname.slice('/img/'.length)); } catch { return new Response('Bad path', { status: 400 }); }
    if (!key || key.includes('..') || key.startsWith('/')) return new Response('Bad path', { status: 400 });

    const object = await env.IMAGES.get(key);
    if (!object) return new Response('Not found', { status: 404 });

    const ext = key.split('.').pop().toLowerCase();
    const headers = new Headers();
    headers.set('content-type', object.httpMetadata?.contentType || TYPES[ext] || 'application/octet-stream');
    headers.set('cache-control', 'public, max-age=86400');
    headers.set('etag', object.httpEtag);
    return new Response(request.method === 'HEAD' ? null : object.body, { headers });
  },
};
