// Runs the worker locally against a pretend Midtrans. No account, key or money involved.
//   npx wrangler d1 execute family-fund --local --file schema.sql --persist-to /tmp/fund && node test/run.mjs /tmp/fund
import { spawn } from 'node:child_process';
import http from 'node:http';
import { createHash } from 'node:crypto';
const PORT = 8787, MOCK = 8790, U = `http://localhost:${PORT}`, CLAIM = 'owner-key-for-tests-only', SERVER = 'SB-test-key', pays = {}, bodies = [];
let down = false;
const mock = http.createServer((q, r) => { let b = ''; q.on('data', x => b += x).on('end', () => {
  const send = (c, o) => { r.writeHead(c, {'content-type': 'application/json'}); r.end(JSON.stringify(o)); };
  if (q.headers.authorization !== 'Basic ' + Buffer.from(SERVER + ':').toString('base64')) return send(401, {status_code: '401'});
  if (q.url === '/snap/v1/transactions') { if (down) return send(500, {}); const p = JSON.parse(b); bodies.push(p); return send(201, {token: 't', redirect_url: `http://localhost:${MOCK}/pay/${p.transaction_details.order_id}`}); }
  const id = q.url.match(/^\/v2\/(.+)\/status$/)?.[1], p = pays[id]; p ? send(200, {status_code: '200', order_id: id, gross_amount: p.amount + '.00', transaction_status: p.status, settlement_time: p.time}) : send(200, {status_code: '404'}); }); }).listen(MOCK);
const wr = spawn('npx', ['wrangler', 'dev', '--local', '--port', PORT, '--persist-to', process.argv[2], '--var', `OWNER_KEY:${CLAIM}`, `MIDTRANS_SERVER_KEY:${SERVER}`, `MIDTRANS_SNAP:http://localhost:${MOCK}`, `MIDTRANS_API:http://localhost:${MOCK}`], {stdio: ['ignore', 'pipe', 'pipe'], detached: true});
let log = ''; wr.stdout.on('data', x => log += x); wr.stderr.on('data', x => log += x);
let bad = 0; const ok = (n, c, x = '') => { if (!c) bad++; console.log(c ? 'ok  ' : 'FAIL', n, c ? '' : x); };
const call = (path, {key, form, origin = U, ...o} = {}) => fetch(U + path, {redirect: 'manual', method: form ? 'POST' : 'GET', headers: {cookie: key ? `key=${key}; lang=en` : 'lang=en', ...(form ? {origin} : {})}, body: form && new URLSearchParams(form), ...o});
const text = async (...a) => (await call(...a)).text(), idOf = h => h.match(/name="id" value="([^"]+)"/)?.[1], total = h => h.match(/class="big">Rp([\d.]+)/)?.[1];
const notify = (id, amount, key = SERVER) => { const g = amount + '.00'; return fetch(U + '/midtrans', {method: 'POST', body: JSON.stringify({order_id: id, status_code: '200', gross_amount: g, transaction_status: 'settlement', signature_key: createHash('sha512').update(id + '200' + g + key).digest('hex')})}); };
const jakarta = (ms = 0) => new Date(Date.now() + 7 * 36e5 + ms).toISOString().slice(0, 19).replace('T', ' ');
try {
  for (let i = 0; i < 120; i++) { try { await fetch(U); break; } catch { await new Promise(r => setTimeout(r, 250)); } }
  ok('strangers see no fund', (await call('/')).status === 401 && !(await text('/')).includes('collected'));
  ok('made-up link refused', (await call('/j/aaaaaaaaaaaaaaaaaaaaaaaaaaaa')).status === 404);
  ok('opening the owner link does not use it up', (await text('/j/' + CLAIM)).includes('/claim') && (await text('/j/' + CLAIM)).includes('/claim'));
  const js = await Promise.all([1, 2, 3].map(() => call('/claim', {form: {key: CLAIM}}))), won = js.filter(x => x.status === 303); ok('it can be claimed only once', won.length === 1, won.length);
  ok('sign-in cookie is protected', /HttpOnly; SameSite=Lax/.test(won[0].headers.get('set-cookie')));
  let OWNER = won[0].headers.get('set-cookie').match(/key=([0-9a-f]{32})/)[1];
  ok('used owner link is dead', (await call('/j/' + CLAIM)).status === 404 && (await call('/', {key: CLAIM})).status === 401);
  const add = async n => (await text('/people/add', {key: OWNER, form: {name: n}})).match(/\/j\/([0-9a-f]{32})/)[1];
  const [ani, budi, xss] = await Promise.all(['Ani', 'Budi', '<b>Cici'].map(add));
  ok('member page', (await text('/', {key: ani})).includes('Add to the fund')); ok('members can\'t see people tools', !(await text('/', {key: ani})).includes('/people/add'));
  ok('members can\'t add people', (await call('/people/add', {key: ani, form: {name: 'X'}})).status === 403);
  ok('names escaped', !(await text('/', {key: OWNER})).includes('<b>Cici'));
  ok('other sites can\'t post', (await call('/donate', {key: ani, origin: 'https://evil.example', form: {amount: 1000}})).status === 403);
  let h = await text('/', {key: ani}), id = idOf(h), r = await call('/donate', {key: ani, form: {id, amount: 5000, note: '<i>cake</i>'}});
  ok('goes to payment page', r.headers.get('location') === `http://localhost:${MOCK}/pay/${id}`, r.headers.get('location'));
  const p = bodies[0]; ok('Midtrans gets amount only, no name or note', p.transaction_details.gross_amount === 5000 && !/Ani|cake/.test(JSON.stringify(p)));
  r = await call('/donate', {key: ani, form: {id, amount: 5000}}); ok('same form twice is one payment', r.headers.get('location').endsWith(id) && bodies.length === 1);
  h = await text('/', {key: ani}); ok('unpaid is not counted', total(h) === '0' && h.includes('Finish paying Rp5.000'));
  ok('forged notification refused', (await notify(id, 5000, 'wrong')).status === 403);
  await notify(id, 5000); ok('signed notification alone does not mark paid', total(await text('/', {key: budi})) === '0');
  pays[id] = {amount: 9000, status: 'settlement', time: jakarta()}; ok('wrong amount refused', (await notify(id, 5000)).status === 503);
  pays[id] = {amount: 5000, status: 'settlement', time: jakarta()}; await notify(id, 5000); await notify(id, 5000);
  h = await text('/', {key: budi}); ok('paid once, visible to others, note escaped', total(h) === '5.000' && h.includes('&#60;i&#62;cake') && !h.includes('<i>cake'), total(h));
  h = await text('/', {key: ani}); ok('only 5k left', h.includes('Rp5.000 more') && /value="10000"[^>]*disabled/.test(h));
  const many = await Promise.all(Array.from({length: 8}, () => call('/donate', {key: ani, form: {id: crypto.randomUUID(), amount: 2000}}))), got = many.filter(x => x.headers.get('location').includes('/pay/')).length;
  ok('8 taps at once stay within the limit', got === 2, got);
  ok('over the limit refused', (await call('/donate', {key: ani, form: {id: crypto.randomUUID(), amount: 2000}})).headers.get('location') === '/?m=limit');
  ok('odd amounts refused', (await Promise.all(['0', '-5000', '999999', '1e4x', '1500'].map(a => call('/donate', {key: budi, form: {id: crypto.randomUUID(), amount: a}})))).every(x => x.headers.get('location') === '/?m=amount'));
  const b1 = crypto.randomUUID(); r = await call('/donate', {key: budi, form: {id: b1, amount: 10000, note: 'School shoes'}}); ok('limits are per person', r.headers.get('location').includes('/pay/'));
  pays[b1] = {amount: 10000, status: 'settlement', time: jakarta(-25 * 36e5)}; h = await text('/', {key: budi}); ok('missed notification caught on page view', total(h) === '15.000', total(h));
  ok('limit frees after 24 hours', h.includes('Up to Rp10.000') && !/value="10000"[^>]*disabled/.test(h));
  const b2 = crypto.randomUUID(); await call('/donate', {key: budi, form: {id: b2, amount: 10000}}); pays[b2] = {amount: 10000, status: 'expire'}; h = await text('/', {key: budi}); ok('expired payment gives the limit back', total(h) === '15.000' && !/value="10000"[^>]*disabled/.test(h));
  pays[b2].status = 'settlement'; pays[b2].time = jakarta(); await notify(b2, 10000); ok('late payment still counted', total(await text('/', {key: budi})) === '25.000');
  h = await text('/', {key: budi}); ok('says when to come back', h.includes('You can give again from'));
  pays[b2].status = 'refund'; await notify(b2, 10000); ok('refund leaves the total', total(await text('/', {key: budi})) === '15.000');
  down = true; r = await call('/donate', {key: xss, form: {id: crypto.randomUUID(), amount: 10000}}); down = false; h = await text('/', {key: xss}); ok('Midtrans down: clear message, limit kept', r.headers.get('location') === '/?m=error' && !/value="10000"[^>]*disabled/.test(h));
  const mid = (await text('/', {key: OWNER})).match(/<p>Ani<\/p>.*?name="member" value="(\d+)"/)[1], nl = (await text('/people/link', {key: OWNER, form: {member: mid}})).match(/\/j\/([0-9a-f]{32})/)[1];
  ok('new link replaces the old', (await call('/', {key: ani})).status === 401 && (await call('/', {key: nl})).status === 200);
  await call('/people/remove', {key: OWNER, form: {member: mid}}); ok('removed member is out, donation stays', (await call('/', {key: nl})).status === 401 && total(await text('/', {key: OWNER})) === '15.000');
  ok('owner can\'t be removed', (await call('/people/remove', {key: OWNER, form: {member: 1}})) && (await call('/', {key: OWNER})).status === 200);
  const own = await call('/people/link', {key: OWNER, form: {member: 1}}), nk = own.headers.get('set-cookie').match(/key=([0-9a-f]{32})/)[1]; ok('owner can link another device and stays signed in', (await own.text()).includes('/j/' + nk) && (await call('/', {key: OWNER})).status === 401 && (await call('/people/add', {key: nk, form: {name: 'Dedi'}})).status === 200); OWNER = nk;
  if (process.env.SHOTS) await (await import(process.env.SHOTS)).default(U, OWNER, budi, xss);
} catch (e) { bad++; console.log('FAIL', e.stack, log.slice(-1500)); }
console.log(bad ? bad + ' failed' : 'all passed'); process.kill(-wr.pid); process.exit(bad ? 1 : 0);
