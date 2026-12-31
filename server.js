// Tutoro — a Preply-style tutoring marketplace with 1-on-1 lessons AND group classes.
// Zero dependencies (Node 18+). Data in DATA_DIR/db.json.
//  - Tutors: profile, subjects, languages, hourly price, trial price, weekly availability, intro video
//  - Students: find tutors (filters), book trial / 1-on-1 lessons from free slots, join group classes
//  - Group classes: tutor sets title, level, date/time, seats, price per seat, optional weekly series
//  - Lesson room (video via Jitsi Meet), messages, reviews after a lesson, cancel with refund (>12 h before)
//  - Wallet with credits (DEMO top-up until a payment provider is connected), tutor earnings
// SEED_DEMO=1 adds a few clearly-labelled demo tutors and classes so the marketplace isn't empty.
const http = require('http'), crypto = require('crypto'), fs = require('fs'), path = require('path'), zlib = require('zlib');
const PORT = process.env.PORT || 3000, DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data'), PUB = path.join(__dirname, 'public');
const FEE = +(process.env.PLATFORM_FEE || 0.15); // share kept by the platform from each lesson
const STRIPE = process.env.STRIPE_SECRET_KEY || '', CURRENCY = (process.env.CURRENCY || 'usd').toLowerCase(), PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/$/, '');
// e-mail through Resend (optional): password reset links
const RESEND = process.env.RESEND_API_KEY || '', MAIL_FROM = process.env.MAIL_FROM || 'Tutoro <onboarding@resend.dev>', EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
async function mail(to, subject, html) { if (!RESEND || !to) return false; try { const r = await fetch(process.env.RESEND_API || 'https://api.resend.com/emails', { method: 'POST', headers: { Authorization: 'Bearer ' + RESEND, 'Content-Type': 'application/json' }, body: JSON.stringify({ from: MAIL_FROM, to: [to], subject, html }), signal: AbortSignal.timeout(10000) }); return r.ok; } catch (e) { return false; } }
const PACKS = [{ size: 5, off: 0 }, { size: 10, off: 0.05 }, { size: 20, off: 0.1 }];
const PERIODS = { morning: [6, 12], afternoon: [12, 17], evening: [17, 22], night: [22, 30] };
fs.mkdirSync(DATA_DIR, { recursive: true });
const DB_FILE = path.join(DATA_DIR, 'db.json');
let db = { users: {}, sessions: {}, lessons: {}, classes: {}, messages: [], reviews: [], payments: {}, payouts: [], boards: {} };
try { db = { ...db, ...JSON.parse(fs.readFileSync(DB_FILE, 'utf8')) }; } catch (_) {}
let saveT; const save = () => { clearTimeout(saveT); saveT = setTimeout(() => { fs.writeFileSync(DB_FILE + '.tmp', JSON.stringify(db)); fs.renameSync(DB_FILE + '.tmp', DB_FILE); }, 120); };

// write pending changes before a redeploy or restart stops the server
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { try { clearTimeout(saveT); fs.writeFileSync(DB_FILE, JSON.stringify(db)); } catch (_) {} process.exit(0); });
const hash = (pw, salt = crypto.randomBytes(16).toString('hex')) => salt + ':' + crypto.scryptSync(pw, salt, 32).toString('hex');
const checkPw = (pw, h) => { const [salt, x] = String(h).split(':'); const y = crypto.scryptSync(pw, salt, 32).toString('hex'); return x && x.length === y.length && crypto.timingSafeEqual(Buffer.from(x, 'hex'), Buffer.from(y, 'hex')); };
const id = (n = 8) => crypto.randomBytes(n).toString('base64url');
const clean = (s, n) => String(s ?? '').replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim().slice(0, n);
const HOUR = 3600e3;
const SUBJECTS = ['English', 'Spanish', 'French', 'German', 'Portuguese', 'Italian', 'Hindi', 'Arabic', 'Chinese', 'Japanese', 'Maths', 'Physics', 'Chemistry', 'Biology', 'Programming', 'Music', 'Business English', 'IELTS prep', 'Art'];
const LEVELS = ['Beginner', 'Intermediate', 'Advanced', 'All levels'];

// ---------- helpers ----------
const tutorStats = name => {
  const rv = db.reviews.filter(r => r.tutor === name);
  const done = Object.values(db.lessons).filter(l => l.tutor === name && l.status !== 'cancelled' && l.start < Date.now()).length
    + Object.values(db.classes).filter(c => c.tutor === name && c.start < Date.now()).reduce((n, c) => n + c.students.length, 0);
  return { rating: rv.length ? Math.round(rv.reduce((a, r) => a + r.stars, 0) / rv.length * 10) / 10 : null, reviews: rv.length, lessons: done,
    students: new Set([...Object.values(db.lessons).filter(l => l.tutor === name).map(l => l.student), ...Object.values(db.classes).filter(c => c.tutor === name).flatMap(c => c.students)]).size };
};
const tutorPub = (u, full) => ({
  name: u.name, display: u.display || u.name, headline: u.tutor.headline, subjects: u.tutor.subjects, speaks: u.tutor.speaks, country: u.tutor.country,
  price: u.tutor.price, trial: u.tutor.trial, hue: u.hue, demo: !!u.demo, video: full ? u.tutor.video : undefined, bio: full ? u.tutor.bio : (u.tutor.bio || '').slice(0, 220),
  availability: full ? u.tutor.availability : undefined, tz: u.tz, ...tutorStats(u.name), since: u.created, tzOffset: u.tzOffset || 0,
  saves: Object.values(db.users).filter(x => (x.saved || []).includes(u.name)).length,
});
const withBadges = (t, me) => ({ ...t, saved: !!(me && (me.saved || []).includes(t.name)), super: !!(t.rating >= 4.8 && t.reviews >= 5 && t.lessons >= 10), fresh: Date.now() - t.since < 30 * 864e5 && t.lessons < 5,
  pack: me && me.packages ? me.packages[t.name] || 0 : 0 });
// does the tutor teach in the viewer's chosen parts of the day / days of the week? (viewer offset in minutes east of UTC)
function fitsTimes(u, periods, days, viewerOff) {
  if (!periods.length && !days.length) return true;
  const av = u.tutor.availability || {}, off = u.tzOffset || 0;
  for (const d in av) for (const sl of av[d]) {
    const m = ((+d * 1440 + sl * 30 - off + viewerOff) % 10080 + 10080) % 10080, vd = Math.floor(m / 1440), h = (m % 1440) / 60;
    if (days.length && !days.includes(vd)) continue;
    if (!periods.length || periods.some(p => { const [a, z] = PERIODS[p]; return (h >= a && h < z) || (h + 24 >= a && h + 24 < z); })) return true;
  }
  return false;
}
const lessonPub = (l, me) => ({ ...l, notes: l.notes, homework: l.homework, room: (l.student === me.name || l.tutor === me.name) ? l.room : undefined,
  tutorDisplay: db.users[l.tutor] ? db.users[l.tutor].display || l.tutor : l.tutor, studentDisplay: db.users[l.student] ? db.users[l.student].display || l.student : l.student,
  reviewed: db.reviews.some(r => r.lesson === l.id) });
const classPub = (c, me) => ({ ...c, students: undefined, taken: c.students.length, joined: !!(me && c.students.includes(me.name)), mine: !!(me && me.name === c.tutor),
  room: me && (c.students.includes(me.name) || me.name === c.tutor) ? c.room : undefined, tutorDisplay: db.users[c.tutor] ? db.users[c.tutor].display || c.tutor : c.tutor, hue: db.users[c.tutor] && db.users[c.tutor].hue,
  roster: me && me.name === c.tutor ? c.students.map(n => db.users[n] ? db.users[n].display || n : n) : undefined });
// Is the tutor free for [start, start+len)? Checks weekly availability (in the tutor's own UTC offset) and existing bookings.
function tutorFree(t, start, len) {
  const av = t.tutor.availability || {}; const off = (t.tzOffset || 0) * 6e4; // minutes east of UTC
  for (let s = start; s < start + len; s += 30 * 6e4) {
    const local = new Date(s + off); const day = local.getUTCDay(), slot = local.getUTCHours() * 2 + (local.getUTCMinutes() >= 30 ? 1 : 0);
    if (!(av[day] || []).includes(slot)) return false;
  }
  const end = start + len;
  if (Object.values(db.lessons).some(l => l.tutor === t.name && l.status !== 'cancelled' && l.start < end && l.start + l.minutes * 6e4 > start)) return false;
  if (Object.values(db.classes).some(c => c.tutor === t.name && c.start < end && c.start + c.minutes * 6e4 > start)) return false;
  return true;
}
function notify(to, text, link) { const u = db.users[to]; if (!u) return; (u.notes = u.notes || []).unshift({ id: id(5), text, link, at: Date.now(), read: false }); u.notes = u.notes.slice(0, 50); }
const ledger = (u, amount, what) => { u.wallet = Math.round(((u.wallet || 0) + amount) * 100) / 100; (u.ledger = u.ledger || []).unshift({ at: Date.now(), amount, what }); u.ledger = u.ledger.slice(0, 100); };

// what a tutor can withdraw: their share of finished lessons and classes, minus payouts already asked for
function payoutBalance(u) {
  const now = Date.now(), ls = Object.values(db.lessons).filter(l => l.tutor === u.name && l.status !== 'cancelled' && l.start + l.minutes * 6e4 < now).reduce((n, l) => n + l.price, 0);
  const cs = Object.values(db.classes).filter(c => c.tutor === u.name && c.start + c.minutes * 6e4 < now).reduce((n, c) => n + c.price * c.students.length, 0);
  const out = db.payouts.filter(x => x.tutor === u.name && x.status !== 'rejected').reduce((n, x) => n + x.amount, 0);
  return Math.max(0, Math.round(((ls + cs) * (1 - FEE) - out) * 100) / 100);
}
// ---------- demo data ----------
if (process.env.SEED_DEMO && !Object.values(db.users).some(u => u.demo)) {
  const demo = [
    ['demo_ana', 'Ana (demo)', 'Certified English teacher · conversation & IELTS', ['English', 'IELTS prep', 'Business English'], ['English', 'Portuguese'], 'Portugal', 18, 6],
    ['demo_raj', 'Rajesh (demo)', 'Maths & Physics made simple for school and college', ['Maths', 'Physics'], ['English', 'Hindi'], 'India', 12, 4],
    ['demo_lucia', 'Lucía (demo)', 'Learn Spanish by speaking from lesson one', ['Spanish'], ['Spanish', 'English'], 'Spain', 15, 5],
    ['demo_kenji', 'Kenji (demo)', 'Japanese for travellers and anime fans', ['Japanese'], ['Japanese', 'English'], 'Japan', 20, 7],
    ['demo_sam', 'Sam (demo)', 'Python & web development, beginner friendly', ['Programming'], ['English'], 'United Kingdom', 25, 8],
    ['demo_claire', 'Claire (demo)', 'French with a native Parisian, all levels', ['French'], ['French', 'English'], 'France', 17, 6],
  ];
  const week = {}; for (let d = 1; d <= 6; d++) week[d] = Array.from({ length: 22 }, (_, i) => 16 + i); // 08:00–19:00 Mon–Sat
  for (const [name, display, headline, subjects, speaks, country, price, trial] of demo) {
    db.users[name] = { name, display, pw: hash(id(12)), created: Date.now(), demo: true, hue: Math.floor(Math.random() * 360), wallet: 0, tzOffset: 0,
      tutor: { headline, subjects, speaks, country, price, trial, bio: `This is a demo tutor profile to show how Tutoro works. ${headline}. Real tutors create their own profile from "Become a tutor".`, availability: week, video: '' } };
  }
  const mk = (tutor, title, subject, level, days, hour, seats, price, desc) => { const start = new Date(); start.setUTCDate(start.getUTCDate() + days); start.setUTCHours(hour, 0, 0, 0);
    const c = { id: id(6), tutor, title, subject, level, desc, start: start.getTime(), minutes: 60, seats, price, students: [], room: 'tutoro-' + id(9), created: Date.now(), demo: true }; db.classes[c.id] = c; };
  mk('demo_ana', 'Speaking club: travel English', 'English', 'Intermediate', 1, 17, 8, 6, 'Practise real conversations about airports, hotels and asking for directions. Small group, lots of speaking.');
  mk('demo_lucia', 'Spanish for total beginners', 'Spanish', 'Beginner', 2, 18, 10, 5, 'Greetings, numbers and ordering food. No Spanish needed.');
  mk('demo_raj', 'Algebra crash course', 'Maths', 'Intermediate', 3, 14, 12, 4, 'Equations, inequalities and word problems with step-by-step practice.');
  mk('demo_sam', 'Build your first website', 'Programming', 'Beginner', 4, 16, 15, 7, 'HTML and CSS from zero; you leave with a live page.');
  save();
}

// ---------- http ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.xml': 'application/xml', '.txt': 'text/plain; charset=utf-8' };
const send = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
const userOf = req => { const t = (req.headers.authorization || '').replace(/^Bearer /, ''); const n = db.sessions[t]; return n && db.users[n] ? db.users[n] : null; };
async function body(req) { const ch = []; let n = 0; for await (const c of req) { n += c.length; if (n > 2e5) throw new Error('too big'); ch.push(c); } try { return JSON.parse(Buffer.concat(ch).toString() || '{}'); } catch { return {}; } }
const rate = new Map();
const meOut = u => ({ name: u.name, email: u.email || '', display: u.display || u.name, wallet: u.wallet || 0, isTutor: !!u.tutor, tutor: u.tutor, hue: u.hue, tzOffset: u.tzOffset || 0, unread: (u.notes || []).filter(n => !n.read).length });

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x'), p = url.pathname;
  res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  try {
    if (p.startsWith('/api/')) {
      const me = userOf(req), b = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) ? await body(req) : {};
      const M = (method, re) => req.method === method && (typeof re === 'string' ? p === re : p.match(re));
      if (M('GET', '/api/meta')) return send(res, 200, { subjects: SUBJECTS, levels: LEVELS, fee: FEE, payments: STRIPE ? 'stripe' : 'demo', currency: CURRENCY });
      // auth
      if (M('POST', '/api/forgot')) { // e-mail a one-hour reset link; same answer whether or not the account exists
        const ip0 = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress), f0 = (rate.get('f:' + ip0) || []).filter(t => Date.now() - t < 36e5); if (f0.length >= 5) return send(res, 429, { error: 'Too many tries. Wait a while and try again.' }); f0.push(Date.now()); rate.set('f:' + ip0, f0);
        if (!RESEND) return send(res, 400, { error: 'Password reset by e-mail is not switched on yet. Contact support.' });
        const w = clean(b.who, 120).toLowerCase(), u = db.users[w] || Object.values(db.users).find(x => x.email && x.email === w);
        if (u && u.email && !u.demo) { const t = id(24); db.resets = db.resets || {}; for (const [k, v] of Object.entries(db.resets)) if (Date.now() - v.at > 36e5 || v.user === u.name) delete db.resets[k]; db.resets[t] = { user: u.name, at: Date.now() }; save();
          const link = (PUBLIC_URL || `${(req.headers['x-forwarded-proto'] || 'http').split(',')[0]}://${req.headers.host}`) + '/reset?t=' + t;
          mail(u.email, 'Reset your Tutoro password', `<div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;padding:24px;color:#173b36"><h2 style="margin:0 0 12px">Reset your password</h2><p>Someone (hopefully you) asked to reset the password for the Tutoro account <b>${u.name}</b>. The link works for 1 hour.</p><p style="margin:24px 0"><a href="${link}" style="background:#1f3d39;color:#fff;padding:12px 20px;border-radius:999px;text-decoration:none;font-weight:700">Choose a new password</a></p><p style="color:#667;font-size:13px">If you did not ask for this, ignore this e-mail.</p></div>`); }
        return send(res, 200, { ok: true });
      }
      if (M('POST', '/api/reset')) {
        const r = (db.resets || {})[String(b.t || '')]; if (!r || Date.now() - r.at > 36e5 || !db.users[r.user]) return send(res, 400, { error: 'This link has expired. Ask for a new one.' });
        const pw = String(b.password || ''); if (pw.length < 6) return send(res, 400, { error: 'Password: at least 6 characters' });
        const u = db.users[r.user]; u.pw = hash(pw); delete db.resets[String(b.t)]; for (const [k, v] of Object.entries(db.sessions)) if (v === u.name) delete db.sessions[k];
        const tok = id(24); db.sessions[tok] = u.name; save(); return send(res, 200, { token: tok, me: meOut(u) });
      }
      if (M('POST', '/api/register') || M('POST', '/api/login')) {
        const ip = req.headers['x-forwarded-for'] || req.socket.remoteAddress, rec = (rate.get(ip) || []).filter(t => Date.now() - t < 6e5); if (rec.length > 25) return send(res, 429, { error: 'Too many tries. Wait a few minutes.' }); rec.push(Date.now()); rate.set(ip, rec);
        let name = clean(b.name, 120).toLowerCase(); const pw = String(b.password || ''), email = clean(b.email, 120).toLowerCase();
        if (p === '/api/login' && name.includes('@')) { const u = Object.values(db.users).find(x => x.email === name); name = u ? u.name : ''; } // log in with username or e-mail
        if (p === '/api/register' && !/^[a-z0-9_]{3,24}$/.test(name)) return send(res, 400, { error: 'Username: 3–24 letters, numbers or _' });
        if (pw.length < 6) return send(res, 400, { error: 'Password: at least 6 characters' });
        if (p === '/api/register' && !EMAIL_RE.test(email)) return send(res, 400, { error: 'Add your e-mail: lesson news and password resets go there.' });
        if (p === '/api/register' && Object.values(db.users).some(x => x.email === email)) return send(res, 409, { error: 'That e-mail already has an account. Log in instead.' });
        if (p === '/api/register') { if (db.users[name]) return send(res, 409, { error: 'That username is taken.' }); db.users[name] = { email, name, display: clean(b.display, 40) || name, pw: hash(pw), created: Date.now(), hue: Math.floor(Math.random() * 360), wallet: 0, tzOffset: +b.tzOffset || 0 }; }
        else if (!db.users[name] || db.users[name].demo || !checkPw(pw, db.users[name].pw)) return send(res, 401, { error: 'Wrong username or password. Forgot it? Use "Forgot password".' });
        const tok = id(24); db.sessions[tok] = name; if (b.tzOffset !== undefined) db.users[name].tzOffset = +b.tzOffset || 0; save();
        return send(res, 200, { token: tok, me: meOut(db.users[name]) });
      }
      // public browsing
      if (M('GET', '/api/tutors')) {
        const q = clean(url.searchParams.get('q'), 60).toLowerCase(), subj = url.searchParams.get('subject'), speaks = url.searchParams.get('speaks'), max = +url.searchParams.get('max') || 0, sort = url.searchParams.get('sort');
        const periods = (url.searchParams.get('times') || '').split(',').filter(x => PERIODS[x]), days = (url.searchParams.get('days') || '').split(',').filter(x => x !== '').map(Number).filter(n => n >= 0 && n < 7), vOff = +url.searchParams.get('tz') || 0, onlySaved = url.searchParams.get('saved') === '1';
        let list = Object.values(db.users).filter(u => u.tutor && u.tutor.listed !== false && (!subj || u.tutor.subjects.includes(subj)) && (!speaks || u.tutor.speaks.includes(speaks)) && (!max || u.tutor.price <= max)
          && (!q || `${u.display} ${u.tutor.headline} ${u.tutor.subjects.join(' ')} ${u.tutor.country}`.toLowerCase().includes(q)) && fitsTimes(u, periods, days, vOff) && (!onlySaved || (me && (me.saved || []).includes(u.name)))).map(u => withBadges(tutorPub(u), me));
        list.sort(sort === 'price' ? (a, b) => a.price - b.price : sort === 'rating' ? (a, b) => (b.rating || 0) - (a.rating || 0) : (a, b) => (b.lessons + b.reviews * 3 - (b.demo ? 50 : 0)) - (a.lessons + a.reviews * 3 - (a.demo ? 50 : 0)));
        return send(res, 200, { tutors: list });
      }
      let m;
      if ((m = M('GET', /^\/api\/tutors\/([a-z0-9_]+)$/))) {
        const t = db.users[m[1]]; if (!t || !t.tutor) return send(res, 404, { error: 'Tutor not found' });
        return send(res, 200, { tutor: withBadges(tutorPub(t, true), me), packs: PACKS.map(x => ({ ...x, price: Math.round(t.tutor.price * x.size * (1 - x.off) * 100) / 100 })), reviews: db.reviews.filter(r => r.tutor === t.name).slice(-30).reverse().map(r => ({ ...r, by: db.users[r.student] ? db.users[r.student].display : r.student })),
          classes: Object.values(db.classes).filter(c => c.tutor === t.name && c.start > Date.now()).sort((a, b) => a.start - b.start).map(c => classPub(c, me)) });
      }
      if ((m = M('GET', /^\/api\/tutors\/([a-z0-9_]+)\/slots$/))) {
        const t = db.users[m[1]]; if (!t || !t.tutor) return send(res, 404, { error: 'Tutor not found' });
        const len = (+url.searchParams.get('minutes') === 25 ? 25 : 50) * 6e4, from = Math.max(Date.now() + 2 * HOUR, +url.searchParams.get('from') || 0), slots = [];
        const t0 = Math.ceil(from / (30 * 6e4)) * 30 * 6e4;
        for (let s = t0; s < t0 + 7 * 24 * HOUR && slots.length < 400; s += 30 * 6e4) if (tutorFree(t, s, len)) slots.push(s);
        return send(res, 200, { slots });
      }
      if (M('GET', '/api/classes')) {
        const subj = url.searchParams.get('subject'), level = url.searchParams.get('level');
        const list = Object.values(db.classes).filter(c => c.start > Date.now() - 30 * 6e4 && (!subj || c.subject === subj) && (!level || c.level === level)).sort((a, b) => a.start - b.start);
        return send(res, 200, { classes: list.map(c => classPub(c, me)) });
      }
      if ((m = M('GET', /^\/api\/classes\/([\w-]+)$/))) { const c = db.classes[m[1]]; if (!c) return send(res, 404, { error: 'Class not found' }); return send(res, 200, { class: classPub(c, me), tutor: db.users[c.tutor] && db.users[c.tutor].tutor ? tutorPub(db.users[c.tutor]) : null }); }

      if (!me) return send(res, 401, { error: 'Please log in.' });
      if (M('PUT', '/api/me/email')) { const e = clean(b.email, 120).toLowerCase(); if (!EMAIL_RE.test(e)) return send(res, 400, { error: 'Enter a valid e-mail.' });
        if (Object.values(db.users).some(x => x.email === e && x.name !== me.name)) return send(res, 409, { error: 'That e-mail is used by another account.' }); me.email = e; save(); return send(res, 200, meOut(me)); }
      if (M('GET', '/api/me')) return send(res, 200, meOut(me));
      if (M('POST', '/api/logout')) { delete db.sessions[(req.headers.authorization || '').slice(7)]; save(); return send(res, 200, { ok: true }); }
      if (M('PATCH', '/api/me')) { if ('display' in b) me.display = clean(b.display, 40) || me.name; if ('tzOffset' in b) me.tzOffset = +b.tzOffset || 0; save(); return send(res, 200, meOut(me)); }
      // become / edit tutor
      if (M('PUT', '/api/me/tutor')) {
        const subjects = (Array.isArray(b.subjects) ? b.subjects : []).map(s => clean(s, 40)).filter(Boolean).slice(0, 6), speaks = (Array.isArray(b.speaks) ? b.speaks : []).map(s => clean(s, 30)).filter(Boolean).slice(0, 6);
        const price = Math.round(+b.price * 100) / 100, trial = Math.round(+b.trial * 100) / 100;
        if (!subjects.length) return send(res, 400, { error: 'Pick at least one subject you teach.' });
        if (!(price >= 1 && price <= 500)) return send(res, 400, { error: 'Lesson price must be between 1 and 500.' });
        if (!(trial >= 0 && trial <= price)) return send(res, 400, { error: 'Trial price must be between 0 and your lesson price.' });
        const av = {}; for (let d = 0; d < 7; d++) av[d] = ((b.availability || {})[d] || []).map(Number).filter(n => n >= 0 && n < 48);
        me.tutor = { headline: clean(b.headline, 90) || subjects.join(', ') + ' tutor', bio: clean(b.bio, 2000), subjects, speaks: speaks.length ? speaks : ['English'], country: clean(b.country, 40), price, trial,
          video: /^https:\/\/(www\.)?(youtube\.com|youtu\.be|vimeo\.com)\//.test(b.video || '') ? clean(b.video, 200) : '', availability: av, listed: b.listed !== false };
        save(); return send(res, 200, meOut(me));
      }
      if ((m = M('POST', /^\/api\/tutors\/([a-z0-9_]+)\/save$/))) { if (!db.users[m[1]] || !db.users[m[1]].tutor) return send(res, 404, { error: 'Tutor not found' }); me.saved = me.saved || []; const i = me.saved.indexOf(m[1]); i < 0 ? me.saved.push(m[1]) : me.saved.splice(i, 1); save(); return send(res, 200, { saved: i < 0 }); }
      if (M('POST', '/api/packages')) {
        const t = db.users[clean(b.tutor, 24)], pk = PACKS.find(x => x.size === +b.size); if (!t || !t.tutor) return send(res, 404, { error: 'Tutor not found' }); if (!pk) return send(res, 400, { error: 'Pick a package.' }); if (t.name === me.name) return send(res, 400, { error: "You can't buy your own lessons." });
        const cost = Math.round(t.tutor.price * pk.size * (1 - pk.off) * 100) / 100; if ((me.wallet || 0) < cost) return send(res, 402, { error: `Not enough credits: ${cost} needed.`, need: cost });
        ledger(me, -cost, `${pk.size}-lesson package with ${t.display || t.name}${pk.off ? ` (${pk.off * 100}% off)` : ''}`); me.packages = me.packages || {}; me.packPrice = me.packPrice || {}; const had = me.packages[t.name] || 0; me.packPrice[t.name] = Math.round(((me.packPrice[t.name] || 0) * had + cost) / (had + pk.size) * 100) / 100; me.packages[t.name] = had + pk.size;
        (t.packSales = t.packSales || []).push({ at: Date.now(), student: me.name, size: pk.size, amount: cost }); notify(t.name, `${me.display || me.name} bought ${pk.size} lessons with you`, '/teach'); save();
        return send(res, 200, { lessonsLeft: me.packages[t.name], wallet: me.wallet });
      }
      if ((m = M('POST', /^\/api\/lessons\/([\w-]+)\/reschedule$/))) {
        const l = db.lessons[m[1]]; if (!l || (l.student !== me.name && l.tutor !== me.name)) return send(res, 404, { error: 'Lesson not found' }); if (l.status === 'cancelled') return send(res, 400, { error: 'This lesson was cancelled.' });
        if (l.start - Date.now() < 12 * HOUR) return send(res, 400, { error: 'Lessons can be moved up to 12 hours before they start.' });
        const t = db.users[l.tutor], to = +b.start; if (!(to > Date.now() + 2 * HOUR)) return send(res, 400, { error: 'Pick a time at least 2 hours from now.' });
        const was = l.status; l.status = 'cancelled'; const ok = tutorFree(t, to, l.minutes * 6e4); l.status = was; if (!ok) return send(res, 409, { error: 'The tutor is not free then. Pick another slot.' });
        const old = l.start; l.start = to; l.moved = (l.moved || 0) + 1; notify(me.name === l.tutor ? l.student : l.tutor, `${me.display || me.name} moved your lesson from ${new Date(old).toUTCString().slice(0, 22)} to ${new Date(to).toUTCString().slice(0, 22)} UTC`, '/lessons'); save();
        return send(res, 200, { lesson: lessonPub(l, me) });
      }
      if ((m = M('PATCH', /^\/api\/lessons\/([\w-]+)\/notes$/))) {
        const l = db.lessons[m[1]]; if (!l || l.tutor !== me.name) return send(res, 404, { error: 'Lesson not found' });
        l.notes = clean(b.notes, 3000); l.homework = clean(b.homework, 1500); notify(l.student, `${me.display || me.name} added notes${l.homework ? ' and homework' : ''} to your lesson`, '/lessons'); save(); return send(res, 200, { lesson: lessonPub(l, me) });
      }
      if (M('GET', '/api/saved')) return send(res, 200, { tutors: (me.saved || []).map(n => db.users[n]).filter(u => u && u.tutor).map(u => withBadges(tutorPub(u), me)), packages: me.packages || {} });
      if (M('POST', '/api/payouts')) {
        if (!me.tutor) return send(res, 403, { error: 'Not a tutor.' }); const bal = payoutBalance(me), amt = Math.round(+b.amount * 100) / 100, method = ['PayPal', 'Bank transfer', 'Wise'].includes(b.method) ? b.method : null, to = clean(b.to, 120);
        if (!method || !to) return send(res, 400, { error: 'Choose how to get paid and where.' }); if (!(amt >= 10)) return send(res, 400, { error: 'Minimum payout is 10.' }); if (amt > bal) return send(res, 400, { error: `You can withdraw up to ${bal}.` });
        const po = { id: id(6), tutor: me.name, amount: amt, method, to, status: 'requested', at: Date.now() }; db.payouts.push(po); save(); return send(res, 200, { payout: po, balance: payoutBalance(me) });
      }
      if (M('POST', '/api/wallet/checkout')) { // real card payment through Stripe Checkout
        if (!STRIPE) return send(res, 400, { error: 'Card payments are not switched on yet.' }); const a = Math.round(+b.amount * 100) / 100; if (!(a >= 5 && a <= 500)) return send(res, 400, { error: 'Add between 5 and 500.' });
        const base = PUBLIC_URL || `${(req.headers['x-forwarded-proto'] || 'http').split(',')[0]}://${req.headers['x-forwarded-host'] || req.headers.host}`;
        const form = new URLSearchParams({ mode: 'payment', success_url: base + '/wallet?paid={CHECKOUT_SESSION_ID}', cancel_url: base + '/wallet', client_reference_id: me.name, 'metadata[user]': me.name,
          'line_items[0][quantity]': '1', 'line_items[0][price_data][currency]': CURRENCY, 'line_items[0][price_data][unit_amount]': String(Math.round(a * 100)), 'line_items[0][price_data][product_data][name]': 'Tutoro lesson credits' });
        const r = await fetch('https://api.stripe.com/v1/checkout/sessions', { method: 'POST', headers: { Authorization: 'Bearer ' + STRIPE, 'Content-Type': 'application/x-www-form-urlencoded' }, body: form });
        const j = await r.json(); if (!r.ok) return send(res, 502, { error: (j.error && j.error.message) || 'Payment service error' }); return send(res, 200, { url: j.url });
      }
      if (M('POST', '/api/wallet/confirm')) {
        if (!STRIPE) return send(res, 400, { error: 'Card payments are off.' }); const sid = clean(b.session, 200); if (!/^cs_/.test(sid)) return send(res, 400, { error: 'Bad payment id.' });
        if (db.payments[sid]) return send(res, 200, { wallet: me.wallet, already: true });
        const r = await fetch('https://api.stripe.com/v1/checkout/sessions/' + encodeURIComponent(sid), { headers: { Authorization: 'Bearer ' + STRIPE } }); const j = await r.json();
        if (!r.ok || j.payment_status !== 'paid' || (j.metadata || {}).user !== me.name) return send(res, 400, { error: 'Payment not completed.' });
        const a = j.amount_total / 100; db.payments[sid] = { user: me.name, amount: a, at: Date.now() }; ledger(me, a, 'Credits added by card'); save(); return send(res, 200, { wallet: me.wallet, added: a });
      }
      // wallet (demo top-up until payments are connected)
      if (M('GET', '/api/wallet')) return send(res, 200, { wallet: me.wallet || 0, ledger: me.ledger || [] });
      if (M('POST', '/api/wallet/topup')) { if (STRIPE) return send(res, 400, { error: 'Add credits with a card.' }); const a = Math.round(+b.amount * 100) / 100; if (!(a >= 5 && a <= 500)) return send(res, 400, { error: 'Top up between 5 and 500.' }); ledger(me, a, 'Credits added (demo — no card charged)'); save(); return send(res, 200, { wallet: me.wallet }); }
      // book a 1-on-1 lesson
      if (process.env.TEST_MODE && M('POST', '/api/test/remind')) return send(res, 200, { sent: remindSweep(+b.now || Date.now()) });
      if (M('POST', '/api/lessons')) {
        const t = db.users[clean(b.tutor, 24)]; if (!t || !t.tutor) return send(res, 404, { error: 'Tutor not found' }); if (t.name === me.name) return send(res, 400, { error: "You can't book yourself." });
        if (t.demo && STRIPE) return send(res, 400, { error: 'This is a demo profile to show how Tutoro works, so it cannot be booked. Pick a real tutor.' });
        const trial = !!b.trial, minutes = trial ? 25 : 50, start = +b.start;
        if (trial && Object.values(db.lessons).some(l => l.tutor === t.name && l.student === me.name && l.trial && l.status !== 'cancelled')) return send(res, 400, { error: 'You already had a trial with this tutor. Book a full lesson.' });
        if (!(start > Date.now() + HOUR) || !tutorFree(t, start, minutes * 6e4)) return send(res, 409, { error: 'That time is no longer free. Pick another slot.' });
        const weeks = trial ? 1 : Math.max(1, Math.min(12, Math.round(+b.weeks || 1))), starts = Array.from({ length: weeks }, (_, w) => start + w * 7 * 24 * HOUR);
        if (!starts.every(st => tutorFree(t, st, minutes * 6e4))) return send(res, 409, { error: weeks > 1 ? 'The tutor is not free at this time every week. Pick fewer weeks or another time.' : 'That time is no longer free. Pick another slot.' });
        const price = trial ? t.tutor.trial : t.tutor.price; me.packages = me.packages || {};
        const fromPack = trial ? 0 : Math.min(me.packages[t.name] || 0, weeks), cash = Math.round(price * (weeks - fromPack) * 100) / 100;
        if ((me.wallet || 0) < cash) return send(res, 402, { error: `Not enough credits: ${cash} needed. Add credits in your wallet.`, need: cash });
        const made = starts.map((st, i) => ({ id: id(7), tutor: t.name, student: me.name, start: st, minutes, price: i < fromPack ? ((me.packPrice || {})[t.name] || price) : price, trial, subject: clean(b.subject, 40) || t.tutor.subjects[0], note: clean(b.note, 400), status: 'booked', room: 'tutoro-' + id(9), created: Date.now(), paid: i < fromPack ? 'package' : 'wallet', series: weeks > 1 ? `${i + 1}/${weeks}` : undefined }));
        made.forEach(l => { db.lessons[l.id] = l; }); if (fromPack) me.packages[t.name] -= fromPack;
        if (cash) ledger(me, -cash, `${trial ? 'Trial' : weeks > 1 ? weeks + ' weekly lessons' : 'Lesson'} with ${t.display || t.name}`);
        notify(t.name, `${me.display || me.name} booked ${weeks > 1 ? weeks + ' weekly lessons' : `a ${trial ? 'trial ' : ''}lesson`} with you`, '/lessons'); save();
        return send(res, 200, { lesson: lessonPub(made[0], me), lessons: made.length, fromPackage: fromPack, wallet: me.wallet });
      }
      if (M('GET', '/api/lessons')) {
        const mine = Object.values(db.lessons).filter(l => l.student === me.name || l.tutor === me.name).sort((a, b) => a.start - b.start).map(l => lessonPub(l, me));
        const cls = Object.values(db.classes).filter(c => c.tutor === me.name || c.students.includes(me.name)).sort((a, b) => a.start - b.start).map(c => classPub(c, me));
        return send(res, 200, { lessons: mine, classes: cls });
      }
      if ((m = M('POST', /^\/api\/lessons\/([\w-]+)\/cancel$/))) {
        const l = db.lessons[m[1]]; if (!l || (l.student !== me.name && l.tutor !== me.name)) return send(res, 404, { error: 'Lesson not found' });
        if (l.status === 'cancelled') return send(res, 400, { error: 'Already cancelled.' }); if (l.start < Date.now()) return send(res, 400, { error: 'This lesson already started.' });
        const refund = me.name === l.tutor || l.start - Date.now() > 12 * HOUR; l.status = 'cancelled'; l.cancelledBy = me.name;
        const st = db.users[l.student]; if (refund && st) { if (l.paid === 'package') { st.packages = st.packages || {}; st.packages[l.tutor] = (st.packages[l.tutor] || 0) + 1; } else ledger(st, l.price, 'Refund: cancelled lesson'); }
        notify(me.name === l.tutor ? l.student : l.tutor, `${me.display || me.name} cancelled the lesson on ${new Date(l.start).toUTCString().slice(0, 22)} UTC${refund ? ' (refunded)' : ''}`, '/lessons'); save();
        return send(res, 200, { ok: true, refunded: refund });
      }
      if ((m = M('POST', /^\/api\/lessons\/([\w-]+)\/review$/))) {
        const l = db.lessons[m[1]]; if (!l || l.student !== me.name) return send(res, 404, { error: 'Lesson not found' }); if (l.start > Date.now()) return send(res, 400, { error: 'You can review after the lesson.' });
        if (db.reviews.some(r => r.lesson === l.id)) return send(res, 400, { error: 'Already reviewed.' }); const stars = Math.max(1, Math.min(5, Math.round(+b.stars || 0)));
        db.reviews.push({ id: id(6), lesson: l.id, tutor: l.tutor, student: me.name, stars, text: clean(b.text, 800), at: Date.now() }); notify(l.tutor, `New ${stars}★ review from ${me.display || me.name}`, '/u/' + l.tutor); save();
        return send(res, 200, { ok: true });
      }
      // group classes
      if (M('POST', '/api/classes')) {
        if (!me.tutor) return send(res, 403, { error: 'Become a tutor first to run group classes.' });
        const title = clean(b.title, 90), start = +b.start, minutes = [30, 45, 60, 90, 120].includes(+b.minutes) ? +b.minutes : 60, seats = Math.max(2, Math.min(50, Math.round(+b.seats || 0))), price = Math.round(+b.price * 100) / 100, weeks = Math.max(1, Math.min(12, Math.round(+b.weeks || 1)));
        if (title.length < 4) return send(res, 400, { error: 'Give the class a title.' }); if (!(start > Date.now() + HOUR)) return send(res, 400, { error: 'Pick a start time at least an hour from now.' });
        if (!(price >= 0 && price <= 200)) return send(res, 400, { error: 'Seat price must be between 0 and 200.' });
        const series = weeks > 1 ? id(5) : undefined, made = [];
        for (let w = 0; w < weeks; w++) { const c = { id: id(6), tutor: me.name, title, subject: SUBJECTS.includes(b.subject) ? b.subject : me.tutor.subjects[0], level: LEVELS.includes(b.level) ? b.level : 'All levels', desc: clean(b.desc, 1500), start: start + w * 7 * 24 * HOUR, minutes, seats, price, students: [], room: 'tutoro-' + id(9), created: Date.now(), series, part: weeks > 1 ? `${w + 1}/${weeks}` : undefined }; db.classes[c.id] = c; made.push(c); }
        save(); return send(res, 200, { classes: made.map(c => classPub(c, me)) });
      }
      if ((m = M('POST', /^\/api\/classes\/([\w-]+)\/join$/))) {
        const c = db.classes[m[1]]; if (!c) return send(res, 404, { error: 'Class not found' }); if (c.tutor === me.name) return send(res, 400, { error: "That's your own class." });
        if (c.demo && STRIPE) return send(res, 400, { error: 'This is a demo class to show how Tutoro works, so it cannot be joined.' });
        if (c.students.includes(me.name)) return send(res, 400, { error: "You're already in." }); if (c.students.length >= c.seats) return send(res, 409, { error: 'This class is full.' }); if (c.start < Date.now()) return send(res, 400, { error: 'This class already started.' });
        const all = b.series && c.series ? Object.values(db.classes).filter(x => x.series === c.series && x.start >= c.start && !x.students.includes(me.name) && x.students.length < x.seats) : [c];
        const cost = all.reduce((n, x) => n + x.price, 0); if ((me.wallet || 0) < cost) return send(res, 402, { error: `Not enough credits: ${cost} needed. Add credits in your wallet.`, need: cost });
        all.forEach(x => x.students.push(me.name)); if (cost) ledger(me, -cost, `Group class: ${c.title}${all.length > 1 ? ` (${all.length} sessions)` : ''}`);
        notify(c.tutor, `${me.display || me.name} joined "${c.title}"`, '/class/' + c.id); save();
        return send(res, 200, { class: classPub(c, me), sessions: all.length, wallet: me.wallet });
      }
      if ((m = M('POST', /^\/api\/classes\/([\w-]+)\/leave$/))) {
        const c = db.classes[m[1]]; if (!c || !c.students.includes(me.name)) return send(res, 404, { error: "You're not in this class." }); if (c.start < Date.now()) return send(res, 400, { error: 'This class already started.' });
        c.students = c.students.filter(n => n !== me.name); const refund = c.start - Date.now() > 12 * HOUR; if (refund && c.price) ledger(me, c.price, `Refund: left "${c.title}"`); save();
        return send(res, 200, { ok: true, refunded: refund });
      }
      if ((m = M('DELETE', /^\/api\/classes\/([\w-]+)$/))) {
        const c = db.classes[m[1]]; if (!c || c.tutor !== me.name) return send(res, 404, { error: 'Class not found' }); if (c.start < Date.now()) return send(res, 400, { error: 'This class already started.' });
        c.students.forEach(n => { const s = db.users[n]; if (s && c.price) ledger(s, c.price, `Refund: "${c.title}" was cancelled`); notify(n, `"${c.title}" was cancelled by the tutor (refunded)`, '/lessons'); });
        delete db.classes[c.id]; save(); return send(res, 200, { ok: true });
      }
      // messages
      if (M('GET', '/api/messages')) {
        const mine = db.messages.filter(x => x.from === me.name || x.to === me.name), threads = {};
        for (const x of mine) { const other = x.from === me.name ? x.to : x.from; const t = threads[other] = threads[other] || { with: other, display: db.users[other] ? db.users[other].display || other : other, hue: db.users[other] && db.users[other].hue, last: null, unread: 0 }; t.last = x; if (x.to === me.name && !x.read) t.unread++; }
        return send(res, 200, { threads: Object.values(threads).sort((a, b) => b.last.at - a.last.at) });
      }
      if ((m = M('GET', /^\/api\/messages\/([a-z0-9_]+)$/))) {
        const other = m[1], list = db.messages.filter(x => (x.from === me.name && x.to === other) || (x.from === other && x.to === me.name));
        list.forEach(x => { if (x.to === me.name) x.read = true; }); save();
        return send(res, 200, { with: other, display: db.users[other] ? db.users[other].display || other : other, messages: list.slice(-200) });
      }
      if ((m = M('POST', /^\/api\/messages\/([a-z0-9_]+)$/))) {
        const to = m[1], text = clean(b.text, 2000); if (!db.users[to] || to === me.name) return send(res, 404, { error: 'User not found' }); if (!text) return send(res, 400, { error: 'Write a message.' });
        if (db.users[to].demo) return send(res, 400, { error: 'This is a demo tutor, so messages are switched off.' });
        db.messages.push({ id: id(6), from: me.name, to, text, at: Date.now(), read: false }); notify(to, `New message from ${me.display || me.name}`, '/messages/' + me.name); save();
        return send(res, 200, { ok: true });
      }
      // classroom: shared whiteboard + lesson chat for the people in a lesson or class (like Preply Space)
      if ((m = p.match(/^\/api\/room\/(tutoro-[\w-]+)$/)) || (m = p.match(/^\/api\/room\/(tutoro-[\w-]+)\/(draw|chat|clear)$/))) {
        const roomId = m[1], l = Object.values(db.lessons).find(x => x.room === roomId), c = !l && Object.values(db.classes).find(x => x.room === roomId);
        const who = l ? [l.tutor, l.student] : c ? [c.tutor, ...c.students] : []; if (!who.includes(me.name)) return send(res, 403, { error: 'This classroom is only for the people in the lesson.' });
        const bd = db.boards[roomId] = db.boards[roomId] || { strokes: [], chat: [], v: 0 }, act = p.split('/')[4];
        if (req.method === 'GET') { const since = +url.searchParams.get('since') || 0; return send(res, 200, { v: bd.v, strokes: since > bd.v ? bd.strokes : bd.strokes.filter(x => x.n > since), chat: bd.chat.slice(-100), title: l ? `${l.trial ? 'Trial lesson' : 'Lesson'} · ${l.subject}` : c.title, tutor: l ? l.tutor : c.tutor, cleared: bd.cleared || 0 }); }
        if (act === 'draw' && req.method === 'POST') { const pts = (Array.isArray(b.pts) ? b.pts : []).slice(0, 400).map(q => [Math.round(+q[0] * 1000) / 1000, Math.round(+q[1] * 1000) / 1000]).filter(q => q.every(Number.isFinite));
          if (pts.length < 1) return send(res, 400, { error: 'Empty stroke' }); bd.v++; bd.strokes.push({ n: bd.v, by: me.name, c: /^#[0-9a-f]{6}$/i.test(b.c) ? b.c : '#0f3b3a', w: Math.max(1, Math.min(30, +b.w || 3)), pts, t: b.t === 'text' ? 'text' : undefined, text: b.t === 'text' ? clean(b.text, 120) : undefined });
          if (bd.strokes.length > 3000) bd.strokes = bd.strokes.slice(-3000); save(); return send(res, 200, { v: bd.v }); }
        if (act === 'clear' && req.method === 'POST') { bd.strokes = []; bd.v++; bd.cleared = bd.v; save(); return send(res, 200, { v: bd.v }); }
        if (act === 'chat' && req.method === 'POST') { const text = clean(b.text, 500); if (!text) return send(res, 400, { error: 'Write something.' }); bd.chat.push({ by: me.display || me.name, me: me.name, text, at: Date.now() }); bd.chat = bd.chat.slice(-300); save(); return send(res, 200, { ok: true }); }
      }
      if (M('GET', '/api/notes')) { const n = me.notes || []; const out = n.slice(0, 20); n.forEach(x => x.read = true); save(); return send(res, 200, { notes: out }); }
      if (M('GET', '/api/payouts')) return send(res, 200, { balance: payoutBalance(me), payouts: db.payouts.filter(x => x.tutor === me.name).reverse() });
      if (M('GET', '/api/earnings')) {
        if (!me.tutor) return send(res, 403, { error: 'Not a tutor.' }); const now = Date.now();
        const ls = Object.values(db.lessons).filter(l => l.tutor === me.name && l.status !== 'cancelled'), cs = Object.values(db.classes).filter(c => c.tutor === me.name);
        const gross = (arr, done) => arr.filter(x => done ? x.start < now : x.start >= now).reduce((n, x) => n + (x.students ? x.price * x.students.length : x.price), 0);
        const earned = gross(ls, true) + gross(cs, true), upcoming = gross(ls, false) + gross(cs, false);
        return send(res, 200, { earned: Math.round(earned * (1 - FEE) * 100) / 100, upcoming: Math.round(upcoming * (1 - FEE) * 100) / 100, fee: FEE, lessons: ls.length, classes: cs.length, students: tutorStats(me.name).students });
      }
      return send(res, 404, { error: 'Not found' });
    }
    // static + SPA
    let f = path.normalize(path.join(PUB, p));
    if (!f.startsWith(PUB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(PUB, 'index.html');
    const ext = path.extname(f), buf = fs.readFileSync(f), head = { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600' };
    if (/\.(js|css|html|svg|json)$/.test(ext) && /gzip/.test(req.headers['accept-encoding'] || '')) { res.writeHead(200, { ...head, 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' }); return res.end(zlib.gzipSync(buf)); }
    res.writeHead(200, head); res.end(buf);
  } catch (e) { console.error(e); if (!res.headersSent) send(res, 500, { error: 'Server error' }); }
});
// Reminders: an e-mail and a notification 24 hours and 1 hour before every lesson and group class, to the student(s) and the tutor.
const REMIND_EVERY = +process.env.REMIND_EVERY_MS || 5 * 6e4;
function remindBox(title, when, link) { return `<div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;padding:24px;color:#173b36"><h2 style="margin:0 0 12px">${title}</h2><p style="font-size:15px">${when}</p><p><a href="${link}" style="display:inline-block;background:#173b36;color:#fff;padding:12px 18px;border-radius:8px;text-decoration:none;font-weight:700">Open My lessons</a></p><p style="font-size:12px;color:#777">The video room opens 15 minutes before the start.</p></div>`; }
function remindSweep(now = Date.now()) {
  const base = PUBLIC_URL || '', link = base + '/lessons', when = (t, u) => new Date(t + ((u && u.tzOffset) || 0) * -6e4).toUTCString().replace(':00 GMT', '') + ((u && u.tzOffset) ? '' : ' (UTC)');
  const send1 = (who, title, start, what, tag) => { const u = db.users[who]; if (!u || u.demo) return; notify(who, `${what} ${tag}`, '/lessons'); if (u.email) mail(u.email, `${what} ${tag}`, remindBox(`${what} ${tag}`, `${title} · ${when(start, u)}`, link)); };
  let n = 0;
  for (const l of Object.values(db.lessons)) { if (l.status === 'cancelled' || l.demo) continue; const left = l.start - now;
    for (const [k, ms, tag] of [['rem24', 864e5, 'starts tomorrow'], ['rem1', 36e5, 'starts in 1 hour']]) if (left > 0 && left <= ms && !l[k] && !(k === 'rem24' && left <= 36e5)) {
      l[k] = now; const title = `${l.trial ? 'Trial lesson' : 'Lesson'} · ${l.subject || ''}`.trim(); send1(l.student, title, l.start, `Your lesson with ${(db.users[l.tutor] || {}).display || l.tutor}`, tag); send1(l.tutor, title, l.start, `Your lesson with ${(db.users[l.student] || {}).display || l.student}`, tag); n++; }
    if (l.start - now <= 36e5 && !l.rem24) l.rem24 = now; }
  for (const c of Object.values(db.classes)) { if (c.cancelled || c.demo || !c.students.length) continue; const left = c.start - now;
    for (const [k, ms, tag] of [['rem24', 864e5, 'starts tomorrow'], ['rem1', 36e5, 'starts in 1 hour']]) if (left > 0 && left <= ms && !c[k] && !(k === 'rem24' && left <= 36e5)) {
      c[k] = now; for (const st of c.students) send1(st, c.title, c.start, `Your group class "${c.title}"`, tag); send1(c.tutor, c.title, c.start, `Your group class "${c.title}" (${c.students.length} students)`, tag); n++; }
    if (c.start - now <= 36e5 && !c.rem24) c.rem24 = now; }
  if (n) save(); return n;
}
setInterval(() => { try { remindSweep(); } catch (e) { console.error('reminders', e.message); } }, REMIND_EVERY).unref();
server.listen(PORT, () => console.log('Tutoro on :' + PORT));
