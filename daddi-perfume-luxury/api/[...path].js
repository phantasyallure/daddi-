import { q, one, init } from './_lib/db.js';

const J = (d, s = 200, h = {}) => new Response(JSON.stringify(d), { status: s, headers: { 'Content-Type': 'application/json', ...h } });
const enc = new TextEncoder();
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
async function sign(v, secret) {
  const k = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', k, enc.encode(v)));
}
async function authed(req) {
  const t = (req.headers.get('cookie') || '').match(/(?:^|;\s*)t=([^;]+)/)?.[1];
  if (!t || !process.env.ADMIN_PASSWORD) return false;
  const [exp, sig] = t.split('.');
  return Number(exp) > Date.now() && sig === await sign(exp, process.env.ADMIN_PASSWORD);
}
const day = (back = 0) => new Date(Date.now() + 36e5 - back * 864e5).toISOString().slice(0, 10); // Algeria time (UTC+1)
const SKEYS = ['whatsapp', 'phone', 'email', 'address', 'hours', 'facebook', 'instagram', 'tiktok', 'youtube', 'fb_pixel', 'tiktok_pixel', 'delivery'];
const STATUS = ['new', 'confirmed', 'delivered', 'canceled'];
const out = r => ({ id: r.id, name: r.name, price: r.price, category: r.category, description: r.description, size: r.size, soldOut: !!r.sold_out, image: r.image });
const size = v => { v = String(v || '').trim().slice(0, 30); return /^\d+(\.\d+)?$/.test(v) ? v + ' ml' : v; };
const fields = f => ({
  name: String(f.get('name') || '').trim().slice(0, 80),
  price: Math.max(0, parseInt(f.get('price')) || 0),
  category: ['Homme', 'Femme', 'Coffrets'].includes(f.get('category')) ? f.get('category') : 'Homme',
  description: String(f.get('description') || '').trim().slice(0, 400),
  size: size(f.get('size')), sold: f.get('soldOut') === 'true' ? 1 : 0
});
// Images are stored in the database (base64) and served from /uploads/<name>
async function saveImage(file) {
  if (!file || typeof file === 'string') return null;
  if (!['image/webp', 'image/jpeg', 'image/png'].includes(file.type) || file.size > 4e6) throw new Error('Image must be WebP, JPG or PNG under 4 MB');
  const name = crypto.randomUUID() + '.webp';
  const data = Buffer.from(await file.arrayBuffer()).toString('base64');
  await q('INSERT INTO images (name,type,data) VALUES (?,?,?)', [name, file.type, data]);
  return name;
}
const delImage = name => q('DELETE FROM images WHERE name=?', [name]).catch(() => {});
async function settings() {
  const rows = await q('SELECT key,value FROM settings');
  const s = Object.fromEntries(SKEYS.map(k => [k, '']));
  rows.forEach(r => { if (r.key in s) s[r.key] = r.value; });
  if (!s.whatsapp) s.whatsapp = process.env.WHATSAPP || '';
  return s;
}
// delivery = { "<wilaya 1-69>": { h: homePrice, o: officePrice } }; a missing key = not offered, 0 = free
function cleanDelivery(v) {
  let o = {};
  try { o = typeof v === 'string' ? JSON.parse(v || '{}') : (v || {}); } catch { o = {}; }
  const num = x => { if (x === '' || x == null) return null; const n = parseInt(x); return Number.isFinite(n) && n >= 0 ? Math.min(n, 100000) : null; };
  const r = {};
  for (let i = 1; i <= 69; i++) {
    const x = o[i]; if (x == null) continue;
    const e = typeof x === 'object' ? { h: num(x.h), o: num(x.o) } : { h: num(x), o: num(x) };
    const c = {}; if (e.h != null) c.h = e.h; if (e.o != null) c.o = e.o;
    if (Object.keys(c).length) r[i] = c;
  }
  return JSON.stringify(r);
}
function cleanSetting(k, v) {
  if (k === 'delivery') return cleanDelivery(v);
  v = String(v ?? '').trim();
  if (k === 'whatsapp') return v.replace(/\D/g, '').slice(0, 15);
  if (['facebook', 'instagram', 'tiktok', 'youtube'].includes(k)) {
    if (!v) return '';
    if (!/^https?:\/\//i.test(v)) v = 'https://' + v;
    if (!/^https?:\/\/[^\s"'<>]+$/.test(v)) throw new Error('Invalid link for ' + k);
    return v.slice(0, 200);
  }
  if (k === 'fb_pixel' || k === 'tiktok_pixel') {
    if (!/^[A-Za-z0-9]{0,30}$/.test(v)) throw new Error('Pixel ID should contain letters and numbers only');
    return v;
  }
  return v.slice(0, 200);
}
const h = s => String(s ?? '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
// Telegram alert. The token is an environment variable, never stored in the database or sent to the browser.
async function tg(text) {
  const token = process.env.TELEGRAM_BOT_TOKEN, chat = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chat) return { ok: false, error: 'Telegram is not set up yet (bot token or chat ID missing)' };
  const ids = String(chat).split(',').map(x => x.trim()).filter(Boolean);
  const rs = await Promise.all(ids.map(chat_id =>
    fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id, text, parse_mode: 'HTML', disable_web_page_preview: true })
    }).then(r => r.json()).catch(() => ({ ok: false, description: 'Could not reach Telegram' }))));
  const bad = rs.find(r => !r.ok);
  return bad ? { ok: false, error: bad.description || 'Telegram error' } : { ok: true };
}

export default {
  async fetch(request) {
    const url = new URL(request.url), m = request.method;
    const route = url.pathname.replace(/^\/api\/?/, '').replace(/\/+$/, '');
    const parts = route.split('/').filter(Boolean);
    try {
      await init();
      // ---------- public ----------
      if (route === 'settings') return J(await settings(), 200, { 'Cache-Control': 'public, s-maxage=15, max-age=15' });
      if (route === 'products' && m === 'GET') {
        const rows = await q('SELECT * FROM products ORDER BY seq DESC');
        return J(rows.map(out), 200, { 'Cache-Control': 'public, s-maxage=15, max-age=15' });
      }
      if (route === 'track' && m === 'POST') {
        const { vid } = await request.json().catch(() => ({}));
        if (typeof vid === 'string' && /^[\w-]{8,40}$/.test(vid)) await q('INSERT INTO events (day,vid) VALUES (?,?)', [day(), vid]);
        return J({ ok: true });
      }
      if (route === 'order' && m === 'POST') {
        const b = await request.json().catch(() => ({}));
        const p = await one('SELECT * FROM products WHERE id=?', [String(b.productId || '')]);
        if (!p || p.sold_out) return J({ error: 'Produit indisponible' }, 400);
        const qty = Math.min(10, Math.max(1, parseInt(b.qty) || 1));
        const name = String(b.name || '').trim().slice(0, 60), wilaya = String(b.wilaya || '').trim().slice(0, 60);
        const note = String(b.note || '').trim().slice(0, 300), commune = String(b.commune || '').trim().slice(0, 60);
        const dtype = b.dtype === 'office' ? 'office' : 'home';
        let delivery = null;
        try { const dm = JSON.parse(cleanDelivery((await settings()).delivery)); const e = dm[parseInt(wilaya)]; if (e) { const v = e[dtype === 'office' ? 'o' : 'h']; if (v != null) delivery = v; } } catch {}
        const phone = String(b.phone || '').replace(/[^\d+]/g, '').slice(0, 16);
        if (name.length < 2 || phone.replace(/\D/g, '').length < 8 || !wilaya) return J({ error: 'Vérifiez votre nom, téléphone et wilaya' }, 400);
        const id = crypto.randomUUID();
        await q('INSERT INTO orders (id,day,product_id,product_name,size,price,qty,name,phone,wilaya,note,commune,delivery,dtype) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
          [id, day(), p.id, p.name, p.size, p.price, qty, name, phone, wilaya, note, commune, delivery, dtype]);
        const total = p.price * qty + (delivery || 0);
        const host = request.headers.get('x-forwarded-host') || request.headers.get('host') || url.host;
        const admin = 'https://' + host + '/admin';
        await tg(`🛍 <b>Nouvelle commande</b>\n\n<b>${h(p.name)}</b>${p.size ? ' · ' + h(p.size) : ''} × ${qty}\n💰 <b>${total.toLocaleString('fr-DZ')} DA</b>${delivery == null ? '' : ' (' + ((dtype === 'office' ? 'bureau' : 'domicile') + ' : ' + (delivery ? delivery.toLocaleString('fr-DZ') + ' DA' : 'gratuite')) + ')'}\n\n👤 ${h(name)}\n📞 ${h(phone)}\n📍 ${h(wilaya)}${commune ? ', ' + h(commune) : ''}${note ? '\n💬 ' + h(note) : ''}\n\n<a href="${admin}">Ouvrir l'administration</a>`);
        return J({ id, total, delivery, dtype });
      }
      if (route === 'login' && m === 'POST') {
        const { password } = await request.json().catch(() => ({}));
        if (!process.env.ADMIN_PASSWORD || password !== process.env.ADMIN_PASSWORD) return J({ error: 'Wrong password' }, 401);
        const exp = String(Date.now() + 7 * 864e5);
        return J({ ok: true }, 200, { 'Set-Cookie': `t=${exp}.${await sign(exp, process.env.ADMIN_PASSWORD)}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=604800` });
      }
      if (route === 'logout') return J({ ok: true }, 200, { 'Set-Cookie': 't=; Max-Age=0; Path=/' });

      // ---------- admin ----------
      if (!(await authed(request))) return J({ error: 'Not logged in' }, 401);
      if (route === 'me') return J({ ok: true });

      if (route === 'admin/telegram-test' && m === 'POST') {
        const r = await tg('✅ <b>Daddi Perfume Luxury</b> : Telegram est bien connecté. Vous recevrez ici chaque nouvelle commande.');
        return r.ok ? J({ ok: true }) : J({ error: r.error }, 400);
      }
      if (route === 'admin/settings') {
        if (m === 'GET') return J(await settings());
        const b = await request.json();
        for (const k of SKEYS) if (k in b) await q('INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value', [k, cleanSetting(k, b[k])]);
        return J({ ok: true });
      }
      if (route === 'admin/stats') {
        const ranges = {};
        await Promise.all([1, 7, 30].map(async n => {
          const d = day(n - 1);
          const [ev, od] = await Promise.all([
            one('SELECT COUNT(DISTINCT vid)::int AS v, COUNT(*)::int AS views FROM events WHERE day>=?', [d]),
            one("SELECT COUNT(*)::int AS n, COALESCE(SUM(CASE WHEN status='delivered' THEN price*qty END),0)::float8 AS earn, COALESCE(SUM(CASE WHEN status IN ('new','confirmed') THEN price*qty END),0)::float8 AS pend FROM orders WHERE day>=? AND status!='canceled'", [d])
          ]);
          ranges[n] = { ...ev, ...od };
        }));
        const [dayRows, top] = await Promise.all([
          q('SELECT day, COUNT(DISTINCT vid)::int AS v FROM events WHERE day>=? GROUP BY day', [day(13)]),
          q("SELECT product_name AS name, SUM(qty)::int AS n FROM orders WHERE day>=? AND status!='canceled' GROUP BY product_id, product_name ORDER BY n DESC LIMIT 5", [day(29)])
        ]);
        const byDay = Object.fromEntries(dayRows.map(x => [x.day, x.v]));
        const daily = Array.from({ length: 14 }, (_, i) => { const d = day(13 - i); return { day: d, v: byDay[d] || 0 }; });
        return J({ ranges, daily, top });
      }
      if (route === 'admin/orders' && m === 'GET') return J(await q('SELECT * FROM orders ORDER BY seq DESC LIMIT 100'));
      if (parts[0] === 'admin' && parts[1] === 'orders' && parts[2]) {
        if (m === 'PUT') {
          const { status } = await request.json();
          if (!STATUS.includes(status)) return J({ error: 'Bad status' }, 400);
          await q('UPDATE orders SET status=? WHERE id=?', [status, parts[2]]);
          return J({ ok: true });
        }
        if (m === 'DELETE') { await q('DELETE FROM orders WHERE id=?', [parts[2]]); return J({ ok: true }); }
      }
      if (route === 'admin/products' && m === 'POST') {
        const f = await request.formData(), v = fields(f);
        if (!v.name) return J({ error: 'Add a name' }, 400);
        const image = await saveImage(f.get('image'));
        if (!image) return J({ error: 'Add a product image' }, 400);
        const id = crypto.randomUUID();
        await q('INSERT INTO products (id,name,price,category,description,sold_out,image,size) VALUES (?,?,?,?,?,?,?,?)',
          [id, v.name, v.price, v.category, v.description, v.sold, image, v.size]);
        return J({ id });
      }
      if (parts[0] === 'admin' && parts[1] === 'products' && parts[2]) {
        const id = parts[2], row = await one('SELECT * FROM products WHERE id=?', [id]);
        if (!row) return J({ error: 'Not found' }, 404);
        if (m === 'PUT') {
          const f = await request.formData(), v = fields(f), image = await saveImage(f.get('image'));
          await q('UPDATE products SET name=?,price=?,category=?,description=?,sold_out=?,image=?,size=? WHERE id=?',
            [v.name || row.name, v.price, v.category, v.description, v.sold, image || row.image, v.size, id]);
          if (image) await delImage(row.image);
          return J({ ok: true });
        }
        if (m === 'DELETE') {
          await q('DELETE FROM products WHERE id=?', [id]);
          await delImage(row.image);
          return J({ ok: true });
        }
      }
      return J({ error: 'Not found' }, 404);
    } catch (e) { return J({ error: e.message || 'Server error' }, 400); }
  }
};
