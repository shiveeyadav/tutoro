// Lesson reminders (24 h and 1 h before) and calendar files. Starts its own mail mock and server:
//   node tools/remind-test.js
const http = require('http'), { spawn } = require('child_process'), path = require('path'), fs = require('fs');
const P = 3917, B = `http://localhost:${P}/api/`, mails = []; let ok = 0, bad = 0; const t = (n, c, x) => { c ? ok++ : bad++; if (!c) console.log('FAIL', n, x || ''); else console.log('PASS', n); };
const mock = http.createServer((q, r) => { let b = ''; q.on('data', c => b += c); q.on('end', () => { const j = JSON.parse(b); mails.push({ to: j.to[0], subject: j.subject, html: j.html }); r.writeHead(200); r.end('{"id":"m"}'); }); }).listen(4719);
const dd = '/tmp/tu-remind'; fs.rmSync(dd, { recursive: true, force: true });
const srv = spawn('node', ['server.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, PORT: P, DATA_DIR: dd, TEST_MODE: '1', RESEND_API_KEY: 'k', RESEND_API: 'http://localhost:4719/emails', PUBLIC_URL: 'https://tutoro.test', REMIND_EVERY_MS: '600000' }, stdio: 'ignore' });
const call = async (p, o = {}, tok) => { const r = await fetch(B + p, { method: o.method || (o.body ? 'POST' : 'GET'), headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}) }, body: o.body ? JSON.stringify(o.body) : undefined }); return { s: r.status, j: await r.json() }; };
const wait = ms => new Promise(r => setTimeout(r, ms));
(async () => { await wait(1500);
  const sfx = Date.now() % 1e6, st = (await call('register', { body: { email: 'rs' + sfx + '@x.io', name: 'rs' + sfx, password: 'secret1', tzOffset: -330 } })).j.token, te = (await call('register', { body: { email: 'rt' + sfx + '@x.io', name: 'rt' + sfx, password: 'secret1', tzOffset: 0 } })).j.token, T = 'rt' + sfx;
  const av = {}; for (let d = 0; d < 7; d++) av[d] = Array.from({ length: 48 }, (_, i) => i);
  await call('me/tutor', { method: 'PUT', body: { subjects: ['Maths'], price: 20, trial: 5, availability: av } }, te); await call('wallet/topup', { body: { amount: 200 } }, st);
  const slots = (await call('tutors/' + T + '/slots?minutes=50')).j.slots, soon = slots[0], later = slots.find(x => x > Date.now() + 3 * 864e5);
  let r = await call('lessons', { body: { tutor: T, start: soon } }, st); t('book a lesson within a day', r.s === 200, JSON.stringify(r.j).slice(0, 150));
  r = await call('lessons', { body: { tutor: T, start: later } }, st); t('book a lesson in 3+ days', r.s === 200);
  r = await call('test/remind', { body: {} }, st); t('sweep sends the 24 h reminder for the near lesson only', r.j.sent === 1, JSON.stringify(r.j)); await wait(300);
  t('student and tutor both e-mailed', mails.filter(m => /starts tomorrow/.test(m.subject)).map(m => m.to).sort().join() === ['rs' + sfx + '@x.io', 'rt' + sfx + '@x.io'].sort().join(), JSON.stringify(mails.map(m => [m.to, m.subject])));
  t('e-mail links to My lessons', mails.every(m => m.html.includes('https://tutoro.test/lessons')));
  r = await call('test/remind', { body: {} }, st); t('no second 24 h reminder', r.j.sent === 0);
  r = await call('test/remind', { body: { now: soon - 50 * 6e4 } }, st); await wait(300); t('1 h reminder 50 min before', r.j.sent === 1 && mails.filter(m => /starts in 1 hour/.test(m.subject)).length === 2, JSON.stringify(r.j));
  r = await call('test/remind', { body: { now: later - 30 * 6e4 } }, st); await wait(300); t('a lesson first seen inside the last hour gets only the 1 h reminder', r.j.sent === 1 && mails.filter(m => /tomorrow/.test(m.subject)).length === 2, mails.length);
  r = await call('notifications', {}, st).catch(() => ({ j: {} })); const me = await call('me', {}, st); t('student has in-app notifications', me.j.unread >= 2, JSON.stringify(me.j).slice(0, 200));
  console.log(ok + ' passed, ' + bad + ' failed'); srv.kill(); mock.close(); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); srv.kill(); process.exit(1); });
