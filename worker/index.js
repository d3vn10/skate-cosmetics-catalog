// Serves game files from the private R2 bucket (binding IMAGES) and everything else from the static assets.
// ROUTES maps a URL prefix to a key prefix in the bucket:
//   /img/<texture name>.webp -> <texture name>.webp          e.g. /img/thumbnail/tool/own_sticker_adidas_00001.webp
//   /3d/<model key>.glb      -> models/<model key>.glb       e.g. /3d/items/cust_hats/own_hat_x.glb
// Add a route here and in wrangler.jsonc (assets.run_worker_first) to serve another kind of file.
const ROUTES = { '/img/': '', '/3d/': 'models/' };
const TYPES = {
  webp: 'image/webp', avif: 'image/avif', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
  glb: 'model/gltf-binary', gltf: 'model/gltf+json', ktx2: 'image/ktx2', bin: 'application/octet-stream',
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const route = Object.keys(ROUTES).find(p => url.pathname.startsWith(p));
    if (!route) return env.ASSETS.fetch(request);
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405 });

    let key;
    try { key = decodeURIComponent(url.pathname.slice(route.length)); } catch { return new Response('Bad path', { status: 400 }); }
    if (!key || key.includes('..') || key.startsWith('/')) return new Response('Bad path', { status: 400 });

    const object = await env.IMAGES.get(ROUTES[route] + key);
    if (!object) return new Response('Not found', { status: 404 });

    const ext = key.split('.').pop().toLowerCase();
    const headers = new Headers();
    headers.set('content-type', object.httpMetadata?.contentType || TYPES[ext] || 'application/octet-stream');
    headers.set('cache-control', 'public, max-age=86400');
    headers.set('etag', object.httpEtag);
    return new Response(request.method === 'HEAD' ? null : object.body, { headers });
  },
};
