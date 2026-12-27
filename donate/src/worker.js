// A private family fund. Members sign in with a personal link, and Midtrans takes the payment (GoPay or QRIS).
import { page, closed, welcome } from './page.js';
import { AMOUNTS, LIMIT } from './limits.js';

const DAY = 864e5;
const HOLD = 35 * 60e3; // an unpaid donation keeps its share of the limit this long: 15 minutes to choose, 15 to pay, and slack

const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const digest = async (alg, s) => hex(await crypto.subtle.digest(alg, new TextEncoder().encode(s)));
const newKey = () => hex(crypto.getRandomValues(new Uint8Array(16)));
const isTest = env => +!/^https:\/\/api\.midtrans\.com$/.test(env.MIDTRANS_API);
const auth = env => 'Basic ' + btoa(env.MIDTRANS_SERVER_KEY + ':');
const cookies = req => Object.fromEntries((req.headers.get('cookie') ?? '').split(/; */).map(c => c.split('=')).filter(c => c[1]));

const head = env => ({
  'content-type': 'text/html;charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'same-origin', 'x-content-type-options': 'nosniff', 'x-robots-tag': 'noindex',
  // Chrome applies form-action to the redirect as well, so Midtrans has to be listed.
  'content-security-policy': `default-src 'none'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; form-action 'self' ${env.MIDTRANS_SNAP}; base-uri 'none'; frame-ancestors 'none'`});
const html = (env, body, status = 200) => new Response(body, {status, headers: head(env)});
const go = (to, set = []) => { const r = new Response(null, {status: 303, headers: {location: to, 'cache-control': 'no-store', 'referrer-policy': 'same-origin'}}); for (const c of set) r.headers.append('set-cookie', c); return r; };

async function who(env, key) {
  if (!key || !/^[\w-]{16,100}$/.test(key)) return null;
  return env.DB.prepare('SELECT * FROM members WHERE key_hash=? AND active=1').bind(await digest('SHA-256', key)).first();
}
// OWNER_KEY works once, to claim the fund. After that the owner has a key of their own, like everyone else.
const unclaimed = async (env, key) => !!env.OWNER_KEY && await digest('SHA-256', key) === await digest('SHA-256', env.OWNER_KEY) && !!await env.DB.prepare('SELECT 1 FROM members WHERE owner=1 AND key_hash IS NULL').first();

// What this member has used of the limit: paid in the last 24 hours, plus payments still open.
const USED = `(status='paid' AND paid>?2-${DAY}) OR (status='pending' AND created>?2-${HOLD})`;

async function donate(env, me, form, origin, lang) {
  const id = String(form.get('id')), amount = Number(form.get('amount')), note = String(form.get('note') ?? '').replace(/\s+/g, ' ').trim().slice(0, 140), now = Date.now(), test = isTest(env);
  if (!env.MIDTRANS_SERVER_KEY) return '/?m=off';
  if (!/^[0-9a-f-]{36}$/.test(id) || !AMOUNTS.includes(amount)) return '/?m=amount';
  // The limit is checked inside the insert, so two taps at once can't both get through.
  const put = await env.DB.prepare(`INSERT INTO donations(id,member,amount,note,created,test) SELECT ?3,?1,?4,?5,?2,?6
    WHERE (SELECT COALESCE(SUM(amount),0) FROM donations WHERE member=?1 AND test=?6 AND (${USED}))+?4<=${LIMIT} ON CONFLICT(id) DO NOTHING`).bind(me.id, now, id, amount, note, test).run();
  if (!put.meta.changes) { // the same form sent twice, or over the limit
    const d = await env.DB.prepare("SELECT url FROM donations WHERE id=? AND member=? AND status='pending'").bind(id, me.id).first();
    return d ? d.url ?? '/' : '/?m=limit';
  }
  try {
    const r = await fetch(env.MIDTRANS_SNAP + '/snap/v1/transactions', {method: 'POST', signal: AbortSignal.timeout(15000), headers: {authorization: auth(env), 'content-type': 'application/json', accept: 'application/json'},
      body: JSON.stringify({transaction_details: {order_id: id, gross_amount: amount}, enabled_payments: ['gopay', 'other_qris'], expiry: {unit: 'minutes', duration: 15}, page_expiry: {unit: 'minutes', duration: 15}, callbacks: {finish: `${origin}/?m=back&lang=${lang}`}})});
    const url = r.ok && (await r.json()).redirect_url;
    if (!url || new URL(url).origin !== new URL(env.MIDTRANS_SNAP).origin) throw new Error('Midtrans answered ' + r.status);
    await env.DB.prepare('UPDATE donations SET url=? WHERE id=?').bind(url, id).run();
    return url;
  } catch (e) {
    console.error('create payment:', e.message);
    await env.DB.prepare("UPDATE donations SET status='failed' WHERE id=?").bind(id).run();
    return '/?m=error';
  }
}

// Ask Midtrans what became of a donation. This, not the notification or the return page, is what marks it paid.
async function refresh(env, d) {
  if (!env.MIDTRANS_SERVER_KEY || d.test !== isTest(env)) return;
  const r = await fetch(`${env.MIDTRANS_API}/v2/${d.id}/status`, {signal: AbortSignal.timeout(10000), headers: {authorization: auth(env), accept: 'application/json'}}), s = await r.json(), now = Date.now();
  const set = (status, from, paid = null) => env.DB.prepare(`UPDATE donations SET status=?1,paid=COALESCE(?2,paid) WHERE id=?3 AND status IN(${from})`).bind(status, paid, d.id).run();
  if (String(s.status_code) === '404') { if (now > d.created + HOLD) await set('failed', "'pending'"); return; } // no way to pay was chosen
  if (!s.transaction_status) throw new Error('Midtrans status ' + s.status_code);
  if (s.order_id !== d.id || Number(s.gross_amount) !== d.amount) throw new Error('Midtrans returned a different payment');
  const t = s.transaction_status;
  if (t === 'settlement') await set('paid', "'pending','failed'", Math.min(now, Date.parse(String(s.settlement_time).replace(' ', 'T') + '+07:00') || now)); // Midtrans gives Jakarta time
  else if (['expire', 'cancel', 'deny', 'failure'].includes(t)) await set('failed', "'pending'");
  else if (t === 'refund') await set('refunded', "'paid','pending'");
}

async function notified(env, req) {
  let n; try { n = await req.json(); } catch { return new Response('bad request', {status: 400}); }
  if (!env.MIDTRANS_SERVER_KEY || n?.signature_key !== await digest('SHA-512', `${n?.order_id}${n?.status_code}${n?.gross_amount}${env.MIDTRANS_SERVER_KEY}`)) return new Response('bad signature', {status: 403});
  const d = await env.DB.prepare('SELECT * FROM donations WHERE id=?').bind(String(n.order_id)).first();
  if (d) try { await refresh(env, d); } catch (e) { console.error('notification:', e.message); return new Response('try again', {status: 503}); }
  return new Response('ok');
}

async function home(env, me, lang, msg, link) {
  const now = Date.now(), test = isTest(env), db = env.DB;
  // Catch up on open payments in case a notification went missing.
  const open = (await db.prepare("SELECT * FROM donations WHERE status='pending' AND test=? ORDER BY member=? DESC,created DESC LIMIT 8").bind(test, me.id).all()).results;
  await Promise.all(open.map(d => refresh(env, d).catch(e => console.error('refresh:', e.message))));
  const [sum, list, mine, people] = await db.batch([
    db.prepare("SELECT COALESCE(SUM(amount),0) total,COUNT(*) n,COUNT(DISTINCT member) givers FROM donations WHERE status='paid' AND test=?").bind(test),
    db.prepare("SELECT d.amount,d.note,d.paid,m.name FROM donations d JOIN members m ON m.id=d.member WHERE d.status='paid' AND d.test=? ORDER BY d.paid DESC LIMIT 200").bind(test),
    db.prepare(`SELECT amount,note,status,paid,url,created FROM donations WHERE member=?1 AND test=?3 AND (${USED}) ORDER BY COALESCE(paid,created)`).bind(me.id, now, test),
    db.prepare('SELECT id,name,owner FROM members WHERE active=1 ORDER BY id')]);
  const m = mine.results, used = m.reduce((a, d) => a + d.amount, 0), paid = m.filter(d => d.status === 'paid');
  return html(env, page({lang, me, msg, link, test, ready: !!env.MIDTRANS_SERVER_KEY, id: crypto.randomUUID(), left: LIMIT - used, again: paid[0] && paid[0].paid + DAY, open: m.find(d => d.status === 'pending' && d.url), ...sum.results[0], list: list.results, people: me.owner ? people.results : null}));
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url), jar = cookies(req), path = url.pathname, post = req.method === 'POST';
    if (path === '/midtrans' && post) return notified(env, req);
    const want = url.searchParams.get('lang'), lang = ['en', 'id'].includes(want) ? want : jar.lang ?? (/^(id|ms)/i.test(req.headers.get('accept-language') ?? '') ? 'id' : 'en');
    const keep = (k, v) => `${k}=${v}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax${url.protocol === 'https:' ? '; Secure' : ''}`;
    if (!post && path.startsWith('/j/')) { const k = path.slice(3); if (await unclaimed(env, k)) return html(env, welcome(lang, k)); return await who(env, k) ? go('/', [keep('key', k)]) : html(env, closed(lang, true), 404); }
    if (!post && want === lang && jar.lang !== lang) { url.searchParams.delete('lang'); return go(url.pathname + url.search, [keep('lang', lang)]); }
    if (post && req.headers.get('origin') !== url.origin) return new Response('wrong origin', {status: 403});
    if (post && path === '/claim') { // a button press, so a link preview can't use the link up
      const k = String((await req.formData()).get('key')), mine = newKey();
      const done = await unclaimed(env, k) && (await env.DB.prepare('UPDATE members SET key_hash=? WHERE owner=1 AND key_hash IS NULL').bind(await digest('SHA-256', mine)).run()).meta.changes;
      return done ? go('/', [keep('key', mine)]) : html(env, closed(lang, true), 404);
    }
    const me = await who(env, jar.key);
    if (!me) return html(env, closed(lang), 401);
    if (!post) return path === '/' ? home(env, me, lang, url.searchParams.get('m')) : go('/');
    const form = await req.formData(), name = String(form.get('name') ?? '').replace(/\s+/g, ' ').trim().slice(0, 30);
    if (path === '/donate') return go(await donate(env, me, form, url.origin, lang));
    if (path === '/name') { if (name) await env.DB.prepare('UPDATE members SET name=? WHERE id=?').bind(name, me.id).run(); return go('/'); }
    if (path === '/leave') return go('/', ['key=; Path=/; Max-Age=0']);
    if (!me.owner) return new Response('owner only', {status: 403});
    const key = newKey(), hash = await digest('SHA-256', key), id = Number(form.get('member'));
    if (path === '/people/add' && name) { await env.DB.prepare('INSERT INTO members(name,key_hash) VALUES(?,?)').bind(name, hash).run(); return home(env, me, lang, null, {name, url: `${url.origin}/j/${key}`}); }
    if (path === '/people/link') { const p = await env.DB.prepare('UPDATE members SET key_hash=? WHERE id=? AND active=1 RETURNING name').bind(hash, id).first(); if (p) { const r = await home(env, me, lang, null, {name: p.name, url: `${url.origin}/j/${key}`}); if (id === me.id) r.headers.append('set-cookie', keep('key', key)); return r; } } // stay signed in here after replacing your own
    if (path === '/people/remove') await env.DB.prepare('UPDATE members SET active=0,key_hash=NULL WHERE id=? AND owner=0').bind(id).run();
    return go('/');
  }
};
