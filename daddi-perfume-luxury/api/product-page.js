import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { one, init } from './_lib/db.js';
// Product landing page: /p/<name>-<id>  (serves product.html with this product's title/image for sharing)
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const BRAND = 'Daddi Perfume Luxury';
export default {
  async fetch(request) {
    const u = new URL(request.url);
    const host = request.headers.get('x-forwarded-host') || request.headers.get('host') || u.host;
    const origin = 'https://' + host;
    const m = String(u.searchParams.get('id') || '').match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
    let p = null;
    try { await init(); p = m && await one('SELECT * FROM products WHERE id=?', [m[0]]); } catch {}
    if (!p) return Response.redirect(origin + '/', 302);
    const pr = { id: p.id, name: p.name, price: p.price, category: p.category, description: p.description, size: p.size, soldOut: !!p.sold_out, image: p.image };
    let html = readFileSync(join(process.cwd(), 'public', 'product.html'), 'utf8');
    const desc = (p.description || BRAND + ' — Parfums').slice(0, 200);
    const head = `<title>${esc(p.name)} — ${BRAND}</title>
<meta name="description" content="${esc(desc)}">
<meta property="og:type" content="product"><meta property="og:title" content="${esc(p.name)}">
<meta property="og:description" content="${esc(desc)}"><meta property="og:image" content="${origin}/uploads/${esc(p.image)}">
<meta property="og:url" content="${origin}/p/${esc(u.searchParams.get('id'))}"><meta name="twitter:card" content="summary_large_image">
<script>window.__P=${JSON.stringify(pr).replace(/</g, '\\u003c')}</script>`;
    html = html.replace('<!--HEAD-->', head);
    return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, s-maxage=15, max-age=15' } });
  }
};
