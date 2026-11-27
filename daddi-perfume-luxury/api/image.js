import { one, init } from './_lib/db.js';
// Serves product images (/uploads/<name>) with long-lived caching
export default {
  async fetch(request) {
    const name = new URL(request.url).searchParams.get('name') || '';
    if (!/^[0-9a-f-]{36}\.webp$/i.test(name)) return new Response('Not found', { status: 404 });
    try {
      await init();
      const r = await one('SELECT type,data FROM images WHERE name=?', [name]);
      if (!r) return new Response('Not found', { status: 404 });
      return new Response(Buffer.from(r.data, 'base64'), { headers: {
        'Content-Type': r.type || 'image/webp',
        'Cache-Control': 'public, max-age=31536000, s-maxage=31536000, immutable'
      }});
    } catch { return new Response('Error', { status: 500 }); }
  }
};
