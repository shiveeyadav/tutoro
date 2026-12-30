// Tutoro front end (single page): home, find tutors, tutor profiles with booking, group classes,
// my lessons (join room, cancel, review), messages, wallet, and the "Teach" dashboard
// (tutor profile, weekly availability, earnings, create group classes).
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
let token = localStorage.getItem('tt_token') || '', me = null, META = { subjects: [], levels: [] };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => '$' + (+n || 0).toFixed(+n % 1 ? 2 : 0);
const tzOff = () => -new Date().getTimezoneOffset();
const fmtDay = t => new Date(t).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
const fmtTime = t => new Date(t).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
const fmtWhen = t => `${fmtDay(t)}, ${fmtTime(t)}`;
const av = (name, hue, cls = '') => `<div class="av ${cls}" style="--h:${hue ?? 180}">${esc((name || '?')[0].toUpperCase())}</div>`;
const stars = r => r ? `<span class="stars">${'★'.repeat(Math.round(r))}${'☆'.repeat(5 - Math.round(r))}</span> ${r}` : 'New';
function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(t._t); t._t = setTimeout(() => t.classList.remove('on'), 3400); }
async function api(path, opts = {}) {
  const r = await fetch('/api/' + path, { method: opts.method || (opts.body ? 'POST' : 'GET'), headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const j = await r.json().catch(() => ({})); if (r.status === 401 && token && path !== 'login') { token = ''; localStorage.removeItem('tt_token'); me = null; }
  if (!r.ok) { const e = new Error(j.error || 'Something went wrong'); e.status = r.status; e.data = j; throw e; } return j;
}
function modal(html) { $('#mcard').innerHTML = html; $('#modal').hidden = false; $('#mcard').querySelector('input,textarea,button')?.focus(); }
const closeModal = () => { $('#modal').hidden = true; };
$('#modal').onclick = e => { if (e.target.id === 'modal') closeModal(); };
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });
const need = next => { if (!me) { login(next || location.pathname); return true; } return false; };

// ---------- home ----------
async function home() {
  $('#view').innerHTML = `<section class="hero"><div><h1>Learn with a tutor, <em>one-on-one</em> or in a small group.</h1>
    <p class="lead">Languages, maths, coding and more. Book a private lesson at a time that suits you, or join a live group class for a lower price.</p>
    <p style="margin:0 0 10px"><button class="btn sun" id="quiz" type="button">✨ Find my tutor in 30 seconds</button></p><form class="searchbar" id="hs"><select id="hsSub" aria-label="Subject"><option value="">What do you want to learn?</option>${META.subjects.map(s => `<option>${s}</option>`).join('')}</select><button class="btn go">Find tutors</button></form></div>
    <div class="modes"><a class="mode" href="/tutors" data-nav><i>👤</i><b>1-on-1 lessons</b><span>Your own tutor, your pace. Start with a cheap 25-min trial.</span></a>
      <a class="mode g" href="/classes" data-nav><i>👥</i><b>Group classes</b><span>Live classes of 2–50 people. Learn together, pay less.</span></a></div></section>
    <h2>Popular tutors</h2><div id="ht"><p class="empty">Loading…</p></div>
    <h2>Upcoming group classes</h2><div class="cgrid" id="hc"></div>
    <h2>How it works</h2><div class="steps"><div class="card"><b>1. Pick a tutor or class</b>Filter by subject, price and language. Watch intros and read reviews.</div>
      <div class="card"><b>2. Book a time</b>See free times in your own time zone. Add credits and book in two clicks.</div>
      <div class="card"><b>3. Learn live</b>Join the video room from My lessons. Leave a review after your lesson.</div></div>
    <div class="card" style="margin-top:22px;background:var(--ink);color:#fff"><div class="row between"><div><h3 style="color:#fff">Teach on Tutoro</h3><p style="margin:4px 0 0;opacity:.85">Set your own price and hours. Teach 1-on-1 and run group classes.</p></div><a class="btn sun" href="/teach" data-nav>Become a tutor</a></div></div>`;
  $('#quiz').onclick = () => quiz();
  $('#hs').onsubmit = e => { e.preventDefault(); go('/tutors?subject=' + encodeURIComponent($('#hsSub').value)); };
  const [{ tutors }, { classes }] = await Promise.all([api('tutors'), api('classes')]);
  if (!tutors.some(t => !t.demo)) $('#ht').insertAdjacentHTML('beforebegin', `<div class="founding"><div><b>Tutoro is brand new.</b> The profiles below are samples while our first tutors join. Teach a subject? <a href="/teach" data-nav>Join as one of our first tutors</a>.</div></div>`);
  $('#ht').innerHTML = tutors.length ? tutors.slice(0, 4).map(tcard).join('') : '<p class="empty">No tutors yet. Be the first: <a href="/teach" data-nav>become a tutor</a>.</p>'; bindTcards();
  $('#hc').innerHTML = classes.length ? classes.slice(0, 6).map(ccard).join('') : '<p class="empty">No group classes scheduled yet.</p>';
}

// Preply-style matching quiz: a few taps, then the tutor list already filtered for you
function quiz() {
  const A = {}, steps = [
    ['subject', 'What do you want to learn?', META.subjects.slice(0, 12).map(x => [x, x])],
    ['goal', "What's your goal?", [['conversation', '🗣️ Speak with confidence'], ['exam', '📝 Pass an exam'], ['school', '🎒 Help with school'], ['career', '💼 For my career'], ['fun', '🌍 Travel or fun']]],
    ['level', 'Your level?', [['beginner', 'Beginner'], ['intermediate', 'Intermediate'], ['advanced', 'Advanced']]],
    ['max', 'Budget per 50-min lesson?', [['10', 'Up to $10'], ['20', 'Up to $20'], ['35', 'Up to $35'], ['', 'Any price']]],
    ['times', 'When are you free?', [['morning', 'Morning 6–12'], ['afternoon', 'Afternoon 12–17'], ['evening', 'Evening 17–22'], ['night', 'Night 22–6'], ['', 'Any time']]],
  ];
  const show = i => { const [k, q, opts] = steps[i];
    modal(`<small style="color:var(--dim)">Step ${i + 1} of ${steps.length}</small><div class="qbar"><i style="width:${100 * (i + 1) / steps.length}%"></i></div><h3>${q}</h3><div class="qopts">${opts.map(([v, l]) => `<button class="qopt" data-v="${esc(v)}">${esc(l)}</button>`).join('')}</div>${i ? '<button class="btn ghost small" id="qback">← Back</button>' : ''}`);
    $$('.qopt').forEach(b => b.onclick = () => { A[k] = b.dataset.v; if (i + 1 < steps.length) show(i + 1); else { closeModal(); localStorage.setItem('tt_goal', JSON.stringify(A)); go(`/tutors?subject=${encodeURIComponent(A.subject)}&max=${A.max}&times=${A.times}&match=1`); } });
    if ($('#qback')) $('#qback').onclick = () => show(i - 1); };
  show(0);
}

// ---------- tutors ----------
function tcard(t) {
  return `<article class="tcard"><div class="avwrap">${av(t.display, t.hue)}<button class="heart ${t.saved ? 'on' : ''}" data-save="${t.name}" aria-label="Save tutor">${t.saved ? '♥' : '♡'}</button></div>
    <div><h3><a href="/u/${t.name}" data-nav>${esc(t.display)}</a> ${t.country ? `<small style="color:var(--dim);font-weight:500">· ${esc(t.country)}</small>` : ''}</h3>
      <div class="sub">${esc(t.headline)}</div><div class="tags">${t.super ? '<span class="tag super">★ Super tutor</span>' : ''}${t.fresh && !t.demo ? '<span class="tag">New tutor</span>' : ''}${t.demo ? '<span class="tag demo">Demo profile</span>' : ''}${t.subjects.map(s => `<span class="tag">${esc(s)}</span>`).join('')}</div>
      <p style="margin:8px 0 0;font-size:14px">${esc(t.bio)}${t.bio && t.bio.length >= 220 ? '…' : ''}</p>
      <div class="stats"><span><b>${stars(t.rating)}</b>${t.reviews ? ` (${t.reviews})` : ''}</span><span><b>${t.students}</b> students</span><span><b>${t.lessons}</b> lessons</span><span>Speaks ${esc(t.speaks.join(', '))}</span></div></div>
    <div class="tside"><div class="price">${money(t.price)} <small>/ 50-min lesson</small></div>
      ${t.pack ? `<small class="packleft">${t.pack} prepaid lesson${t.pack > 1 ? 's' : ''} left</small>` : ''}${t.demo && META.payments === 'stripe' ? '<button class="btn" disabled title="A sample profile that shows how Tutoro works">Sample profile</button>' : `<a class="btn go" href="/u/${t.name}?book=trial" data-nav>Book trial · ${money(t.trial)}</a>`}
      <button class="btn ghost" data-msg="${t.name}">Send message</button><a class="btn ghost small" href="/u/${t.name}" data-nav>View profile</a></div></article>`;
}
function bindTcards() { $$('[data-msg]').forEach(b => b.onclick = () => { if (!need()) go('/messages/' + b.dataset.msg); }); bindHearts(); }
function bindHearts() { $$('[data-save]').forEach(b => b.onclick = async e => { e.preventDefault(); e.stopPropagation(); if (need()) return; const j = await api(`tutors/${b.dataset.save}/save`, { body: {} }); b.classList.toggle('on', j.saved); b.textContent = j.saved ? '♥' : '♡'; toast(j.saved ? 'Saved to your tutors' : 'Removed from saved'); }); }
async function tutors() {
  const qs = new URLSearchParams(location.search);
  $('#view').innerHTML = `<h1>Find your tutor</h1><p class="lead">Every tutor offers a short trial lesson, so you can see if it's a good fit.</p>
    <div class="filters"><select id="fSub"><option value="">All subjects</option>${META.subjects.map(s => `<option ${qs.get('subject') === s ? 'selected' : ''}>${s}</option>`).join('')}</select>
      <select id="fSpk"><option value="">Speaks any language</option>${['English', 'Hindi', 'Spanish', 'Portuguese', 'French', 'German', 'Japanese', 'Arabic', 'Chinese'].map(s => `<option>${s}</option>`).join('')}</select>
      <select id="fMax"><option value="">Any price</option>${['10', '20', '35'].map(v => `<option value="${v}" ${qs.get('max') === v ? 'selected' : ''}>Up to $${v}</option>`).join('')}</select>
      <select id="fSort"><option value="">Popular</option><option value="rating">Top rated</option><option value="price">Lowest price</option></select>
      <input id="fQ" type="search" placeholder="Search name or keyword"></div>
    <div class="filters chipsrow"><span class="flabel">I'm free</span>${[['morning', 'Morning 6–12'], ['afternoon', 'Afternoon 12–17'], ['evening', 'Evening 17–22'], ['night', 'Night 22–6']].map(([k, l]) => `<button class="chip" data-time="${k}">${l}</button>`).join('')}
      <span class="flabel">on</span>${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d, i) => `<button class="chip" data-day="${i}">${d}</button>`).join('')}<button class="chip" id="fSaved">♥ Saved</button></div><div id="tl"><p class="empty">Loading…</p></div>`;
  const load = async () => {
    const p = new URLSearchParams({ subject: $('#fSub').value, speaks: $('#fSpk').value, max: $('#fMax').value, sort: $('#fSort').value, q: $('#fQ').value, tz: tzOff(), times: $$('[data-time].on').map(b => b.dataset.time).join(), days: $$('[data-day].on').map(b => b.dataset.day).join(), saved: $('#fSaved').classList.contains('on') ? 1 : '' });
    const { tutors } = await api('tutors?' + p); const sampleOnly = tutors.length && !tutors.some(t => !t.demo); $('#tl').innerHTML = tutors.length ? (sampleOnly ? `<div class="founding"><div><b>These are sample profiles</b> while our first tutors join. <a href="/teach" data-nav>Teach on Tutoro</a></div></div>` : '') + `<p style="color:var(--dim)">${tutors.length} tutor${tutors.length > 1 ? 's' : ''}</p>` + tutors.map(tcard).join('') : '<p class="empty">No tutors match. Try fewer filters.</p>'; bindTcards();
  };
  (qs.get('times') || '').split(',').forEach(t => { const c = document.querySelector(`[data-time="${t}"]`); if (c) c.classList.add('on'); });
  if (qs.get('match')) { const A = JSON.parse(localStorage.getItem('tt_goal') || '{}'); $('#view').querySelector('.lead').innerHTML = `<b>Your matches</b> for ${esc(A.subject || 'any subject')}${A.goal ? ' · ' + esc(A.goal) : ''}${A.level ? ' · ' + esc(A.level) : ''}. Book a cheap trial to see who fits best.`; }
  $$('.chipsrow .chip').forEach(c => c.onclick = () => { if (c.id === 'fSaved' && need('/tutors')) return; c.classList.toggle('on'); load(); });
  $$('.filters select').forEach(s => s.onchange = load); let t; $('#fQ').oninput = () => { clearTimeout(t); t = setTimeout(load, 300); }; load();
}

async function profile(name) {
  const book = new URLSearchParams(location.search).get('book');
  const { tutor: t, reviews, classes, packs } = await api('tutors/' + name);
  const vid = t.video && (t.video.match(/(?:youtu\.be\/|v=)([\w-]{11})/) || [])[1];
  $('#view').innerHTML = `<div class="grid2"><div>
      <div class="row" style="align-items:flex-start;gap:18px">${av(t.display, t.hue, 'big')}<div><h1 style="margin:0">${esc(t.display)}</h1><div class="sub" style="color:var(--dim)">${esc(t.headline)}</div>
        <div class="tags" style="margin-top:8px">${t.demo ? '<span class="tag demo">Demo profile</span>' : ''}${t.subjects.map(s => `<span class="tag">${esc(s)}</span>`).join('')}</div>
        <div class="stats"><span><b>${stars(t.rating)}</b> (${t.reviews} reviews)</span><span><b>${t.lessons}</b> lessons</span><span>From ${esc(t.country || '—')}</span><span>Speaks ${esc(t.speaks.join(', '))}</span></div></div></div>
      ${vid ? `<iframe class="video" style="margin-top:18px" src="https://www.youtube-nocookie.com/embed/${vid}" title="Intro video" allowfullscreen></iframe>` : ''}
      <h2>About me</h2><p style="white-space:pre-wrap">${esc(t.bio || 'No description yet.')}</p>
      <h2>Book a lesson</h2><div class="card"><div class="row between"><div class="seg" id="bk"><button data-k="trial" class="${book !== 'lesson' ? 'on' : ''}">Trial · 25 min · ${money(t.trial)}</button><button data-k="lesson" class="${book === 'lesson' ? 'on' : ''}">Lesson · 50 min · ${money(t.price)}</button></div>
        <small style="color:var(--dim)">Times in your time zone</small></div><div id="cal" style="margin-top:14px"><p class="empty">Loading free times…</p></div></div>
      ${classes.length ? `<h2>Group classes by ${esc(t.display)}</h2><div class="cgrid">${classes.map(ccard).join('')}</div>` : ''}
      <h2>What students say</h2>${reviews.length ? reviews.map(r => `<div class="card" style="margin-bottom:10px"><div class="row between"><b>${esc(r.by)}</b><span class="stars">${'★'.repeat(r.stars)}</span></div><p style="margin:6px 0 0">${esc(r.text || '')}</p><small style="color:var(--dim)">${fmtDay(r.at)}</small></div>`).join('') : '<p class="empty">No reviews yet.</p>'}
    </div><aside class="card" style="position:sticky;top:80px"><div class="price">${money(t.price)} <small>/ 50 min</small></div><p style="margin:4px 0 14px;color:var(--dim)">Trial lesson ${money(t.trial)} · 25 min</p>
      <button class="btn go" style="width:100%" id="goBook">Book a trial lesson</button><button class="btn ghost" style="width:100%;margin-top:8px" id="msgT">Send message</button>
      <button class="btn ghost" style="width:100%;margin-top:8px" data-save="${t.name}">${t.saved ? '♥ Saved' : '♡ Save tutor'}</button>
      <div class="packs"><b>Save with a package</b>${t.pack ? `<small class="packleft">You have ${t.pack} prepaid lesson${t.pack > 1 ? 's' : ''}</small>` : ''}${packs.map(p => `<button class="pack" data-pack="${p.size}"><span>${p.size} lessons</span><b>${money(p.price)}</b>${p.off ? `<i>−${p.off * 100}%</i>` : '<i>&nbsp;</i>'}</button>`).join('')}<small>Prepaid lessons are used first when you book a 50-min lesson.</small></div>
      <p style="font-size:13px;color:var(--dim);margin:14px 0 0">Free cancellation up to 12 hours before a lesson.</p></aside></div>`;
  let kind = book === 'lesson' ? 'lesson' : 'trial';
  $$('[data-save]').forEach(b => b.onclick = async () => { if (need()) return; const j = await api(`tutors/${t.name}/save`, { body: {} }); b.textContent = j.saved ? '♥ Saved' : '♡ Save tutor'; });
  $$('[data-pack]').forEach(b => b.onclick = async () => { if (need()) return; const p = packs.find(x => x.size === +b.dataset.pack); if (!confirm(`Buy ${p.size} lessons with ${t.display} for ${money(p.price)}?`)) return;
    try { const j = await api('packages', { body: { tutor: t.name, size: p.size } }); me.wallet = j.wallet; header(); toast(`Done! You have ${j.lessonsLeft} prepaid lessons.`); profile(name); } catch (e) { if (e.status === 402) topup(e.data.need); else toast(e.message); } });
  $$('#bk button').forEach(b => b.onclick = () => { kind = b.dataset.k; $$('#bk button').forEach(x => x.classList.toggle('on', x === b)); loadCal(); });
  $('#goBook').onclick = () => $('#cal').scrollIntoView({ behavior: 'smooth', block: 'center' });
  $('#msgT').onclick = () => { if (!need()) go('/messages/' + t.name); };
  async function loadCal() {
    const { slots } = await api(`tutors/${t.name}/slots?minutes=${kind === 'trial' ? 25 : 50}`);
    const days = []; const d0 = new Date(); d0.setHours(0, 0, 0, 0);
    for (let i = 0; i < 7; i++) { const s = new Date(d0); s.setDate(s.getDate() + i); days.push({ start: s.getTime(), end: s.getTime() + 864e5, slots: [] }); }
    slots.forEach(s => { const d = days.find(d => s >= d.start && s < d.end); if (d) d.slots.push(s); });
    $('#cal').innerHTML = slots.length ? `<div class="cal">${days.map(d => `<div class="day">${fmtDay(d.start)}</div>`).join('')}${days.map(d => `<div class="col">${d.slots.map(s => `<button class="slot" data-t="${s}">${fmtTime(s)}</button>`).join('') || '<small style="color:var(--dim);text-align:center">—</small>'}</div>`).join('')}</div>`
      : '<p class="empty">No free times in the next 7 days. Send a message to ask for a time.</p>';
    $$('.slot').forEach(b => b.onclick = () => confirmBook(+b.dataset.t));
  }
  function confirmBook(start) {
    if (need()) return;
    const price = kind === 'trial' ? t.trial : t.price;
    modal(`<h3>Confirm your ${kind === 'trial' ? 'trial ' : ''}lesson</h3><p>${esc(t.display)} · ${kind === 'trial' ? 25 : 50} min<br><b>${fmtWhen(start)}</b></p>
      <label for="bSub">Subject</label><select id="bSub">${t.subjects.map(s => `<option>${esc(s)}</option>`).join('')}</select>
      <label for="bNote">Anything the tutor should know? <small>optional</small></label><textarea id="bNote" rows="3" maxlength="400" placeholder="Your level, goals…"></textarea>
      ${kind === 'lesson' ? `<label for="bW">Repeat <small>same time every week</small></label><select id="bW"><option value="1">Just this lesson</option><option value="4">4 weeks</option><option value="8">8 weeks</option><option value="12">12 weeks</option></select>` : ''}
      <p id="bPrice">Price: <b>${money(price)}</b>${t.pack && kind === 'lesson' ? ' · uses 1 prepaid lesson' : ''} · your credits: <b>${money(me.wallet)}</b></p><div class="row"><button class="btn go" id="bOk">Book</button><button class="btn ghost" onclick="closeModal()">Cancel</button></div>`);
    $('#bOk').onclick = async () => {
      try { const j = await api('lessons', { body: { tutor: t.name, start, trial: kind === 'trial', subject: $('#bSub').value, note: $('#bNote').value, weeks: $('#bW') ? +$('#bW').value : 1 } }); me.wallet = j.wallet; header(); closeModal(); toast(j.lessons > 1 ? `Booked ${j.lessons} weekly lessons!` : 'Booked! See it in My lessons.'); go('/lessons'); }
      catch (e) { if (e.status === 402) { closeModal(); topup(e.data.need); } else { toast(e.message); if (e.status === 409) { closeModal(); loadCal(); } } }
    };
  }
  loadCal();
}

// ---------- group classes ----------
function ccard(c) {
  const left = c.seats - c.taken;
  return `<a class="ccard" href="/class/${c.id}" data-nav style="--h:${c.hue ?? 160}"><div class="band"><small>${esc(c.subject)} · ${esc(c.level)}${c.part ? ` · part ${c.part}` : ''}</small><b>${esc(c.title)}</b></div>
    <div class="body"><div class="when">${fmtWhen(c.start)} · ${c.minutes} min</div><div style="color:var(--dim);font-size:14px">with ${esc(c.tutorDisplay)}${c.demo ? ' <span class="tag demo">Demo</span>' : ''}</div>
      <div class="seats" title="${c.taken} of ${c.seats} seats taken"><i style="width:${100 * c.taken / c.seats}%"></i></div>
      <div class="row between"><small style="color:${left <= 2 ? 'var(--coral)' : 'var(--dim)'};font-weight:600">${left ? `${left} seat${left > 1 ? 's' : ''} left` : 'Full'}</small><span class="price" style="font-size:19px">${c.price ? money(c.price) : 'Free'}</span></div>
      ${c.joined ? '<span class="tag">You\'re in ✓</span>' : ''}</div></a>`;
}
async function classes() {
  const qs = new URLSearchParams(location.search);
  $('#view').innerHTML = `<div class="row between"><div><h1>Group classes</h1><p class="lead">Live classes with a tutor and a few other learners. Cheaper than 1-on-1, more fun to practise.</p></div>${me && me.isTutor ? '<a class="btn sun" href="/teach#newclass" data-nav>+ New group class</a>' : ''}</div>
    <div class="filters"><select id="cSub"><option value="">All subjects</option>${META.subjects.map(s => `<option ${qs.get('subject') === s ? 'selected' : ''}>${s}</option>`).join('')}</select><select id="cLvl"><option value="">All levels</option>${META.levels.map(l => `<option>${l}</option>`).join('')}</select></div><div class="cgrid" id="cl"></div>`;
  const load = async () => { const { classes } = await api(`classes?subject=${encodeURIComponent($('#cSub').value)}&level=${encodeURIComponent($('#cLvl').value)}`); $('#cl').innerHTML = classes.length ? classes.map(ccard).join('') : '<p class="empty">No classes match. Tutors add new ones every week.</p>'; };
  $$('.filters select').forEach(s => s.onchange = load); load();
}
async function classPage(cid) {
  const { class: c, tutor: t } = await api('classes/' + cid);
  const left = c.seats - c.taken, started = c.start < Date.now();
  $('#view').innerHTML = `<div class="grid2"><div><div class="ccard" style="--h:${c.hue ?? 160}"><div class="band" style="min-height:150px"><small>${esc(c.subject)} · ${esc(c.level)}${c.part ? ` · part ${c.part}` : ''}</small><b style="font-size:30px">${esc(c.title)}</b></div></div>
      <h2>About this class</h2><p style="white-space:pre-wrap">${esc(c.desc || 'No description.')}</p>
      ${t ? `<h2>Your tutor</h2><div class="row" style="gap:14px">${av(t.display, t.hue)}<div><a href="/u/${t.name}" data-nav><b>${esc(t.display)}</b></a><div style="color:var(--dim);font-size:14px">${esc(t.headline)} · ${stars(t.rating)}</div></div></div>` : ''}
      ${c.roster ? `<h2>Students (${c.roster.length}/${c.seats})</h2><p>${c.roster.map(esc).join(', ') || 'Nobody yet.'}</p>` : ''}</div>
    <aside class="card" style="position:sticky;top:80px"><div class="when" style="font-size:18px">${fmtWhen(c.start)}</div><p style="color:var(--dim);margin:2px 0 12px">${c.minutes} min · ${c.taken}/${c.seats} seats taken</p>
      <div class="price">${c.price ? money(c.price) : 'Free'} <small>per seat${c.part ? ' per session' : ''}</small></div>
      <div id="cAct" style="margin-top:14px;display:flex;flex-direction:column;gap:8px"></div></aside></div>`;
  const act = $('#cAct');
  if (c.room) act.innerHTML += `<a class="btn go" href="/room/${c.room}?t=${encodeURIComponent(c.title)}" data-nav>Open class room</a>`;
  if (c.mine) act.innerHTML += `<button class="btn danger" id="cDel" ${started ? 'disabled' : ''}>Cancel class (refund all)</button>`;
  else if (c.joined) act.innerHTML += `<button class="btn ghost" id="cLeave" ${started ? 'disabled' : ''}>Leave class</button><small style="color:var(--dim)">Refund if you leave more than 12 h before.</small>`;
  else if (!started) act.innerHTML += left ? `<button class="btn go" id="cJoin">Join for ${c.price ? money(c.price) : 'free'}</button>${c.part ? '<button class="btn ghost" id="cJoinAll">Join all remaining sessions</button>' : ''}` : '<button class="btn" disabled>Class is full</button>';
  const join = async series => { if (need()) return; try { const j = await api(`classes/${c.id}/join`, { body: { series } }); me.wallet = j.wallet; header(); toast(j.sessions > 1 ? `You joined ${j.sessions} sessions!` : "You're in! See it in My lessons."); classPage(c.id); } catch (e) { if (e.status === 402) topup(e.data.need); else toast(e.message); } };
  if ($('#cJoin')) $('#cJoin').onclick = () => join(false); if ($('#cJoinAll')) $('#cJoinAll').onclick = () => join(true);
  if ($('#cLeave')) $('#cLeave').onclick = async () => { if (!confirm('Leave this class?')) return; const j = await api(`classes/${c.id}/leave`, { body: {} }); toast(j.refunded ? 'Left the class, credits refunded.' : 'Left the class.'); await refreshMe(); classPage(c.id); };
  if ($('#cDel')) $('#cDel').onclick = async () => { if (!confirm('Cancel this class for everyone? All students get a refund.')) return; await api('classes/' + c.id, { method: 'DELETE' }); toast('Class cancelled and students refunded.'); go('/lessons'); };
}

// ---------- my lessons ----------
async function lessons() {
  if (need('/lessons')) return;
  const { lessons: L, classes } = await api('lessons'); const now = Date.now();
  const items = [...L.map(l => ({ ...l, k: 'lesson' })), ...classes.map(c => ({ ...c, k: 'class' }))].sort((a, b) => a.start - b.start);
  const up = items.filter(x => x.start + x.minutes * 6e4 > now && x.status !== 'cancelled'), past = items.filter(x => !up.includes(x)).reverse();
  const row = x => {
    const d = new Date(x.start), live = x.start - now < 15 * 6e4 && x.start + x.minutes * 6e4 > now, iAmTutor = x.k === 'lesson' ? x.tutor === me.name : x.mine;
    const title = x.k === 'lesson' ? `${x.trial ? 'Trial lesson' : 'Lesson'} · ${esc(x.subject)}` : esc(x.title);
    const who = x.k === 'lesson' ? (iAmTutor ? `with student ${esc(x.studentDisplay)}` : `with ${esc(x.tutorDisplay)}`) : (iAmTutor ? `your group class · ${x.taken}/${x.seats} students` : `group class with ${esc(x.tutorDisplay)}`);
    const acts = [];
    if (x.status === 'cancelled') acts.push('<span class="tag">Cancelled</span>');
    else if (up.includes(x)) {
      acts.push(`<a class="btn ${live ? 'go' : 'ghost'} small" href="/room/${x.room}?t=${encodeURIComponent(x.k === 'lesson' ? 'Lesson' : x.title)}" data-nav>${live ? 'Join now' : 'Room'}</a>`);
      acts.push(`<button class="btn ghost small" data-ics="${x.k}:${x.id}">Add to calendar</button>`);
      if (x.k === 'lesson') acts.push(`<button class="btn ghost small" data-move="${x.id}" data-tutor="${x.tutor}" data-min="${x.minutes}">Reschedule</button><button class="btn ghost small" data-cancel="${x.id}">Cancel</button>`); else acts.push(`<a class="btn ghost small" href="/class/${x.id}" data-nav>Details</a>`);
    } else if (x.k === 'lesson' && !iAmTutor && !x.reviewed) acts.push(`<button class="btn sun small" data-review="${x.id}">Leave review</button>`);
    if (x.k === 'lesson' && iAmTutor && x.status !== 'cancelled') acts.push(`<button class="btn ghost small" data-notes="${x.id}">${x.notes || x.homework ? 'Edit notes' : 'Add notes'}</button>`);
    return `<div class="lesson ${x.status === 'cancelled' ? 'cancel' : up.includes(x) ? '' : 'past'}"><div class="date"><small>${d.toLocaleDateString(undefined, { month: 'short' })}</small><b>${d.getDate()}</b></div>
      <div><div class="kind">${x.k === 'lesson' ? '1-ON-1' : 'GROUP CLASS'}${iAmTutor ? ' · TEACHING' : ''}</div><b>${title}</b><div style="color:var(--dim);font-size:14px">${fmtWhen(x.start)} · ${x.minutes} min · ${who}</div>${x.note && iAmTutor ? `<div style="font-size:13px">Note: ${esc(x.note)}</div>` : ''}${x.series ? `<small class="kind" style="color:var(--dim)">Weekly lesson ${x.series}</small>` : ''}${x.notes ? `<div class="lnotes"><b>Lesson notes</b> ${esc(x.notes)}</div>` : ''}${x.homework ? `<div class="lnotes hw"><b>Homework</b> ${esc(x.homework)}</div>` : ''}</div>
      <div class="row">${acts.join('')}</div></div>`;
  };
  $('#view').innerHTML = `<h1>My lessons</h1><p class="lead">Rooms open 15 minutes before the start.</p>
    <h2>Upcoming</h2>${up.length ? up.map(row).join('') : `<p class="empty">Nothing booked yet. <a href="/tutors" data-nav>Find a tutor</a> or <a href="/classes" data-nav>join a group class</a>.</p>`}
    ${past.length ? `<h2>Past and cancelled</h2>${past.map(row).join('')}` : ''}`;
  $$('[data-cancel]').forEach(b => b.onclick = async () => { if (!confirm('Cancel this lesson? Free up to 12 hours before; later cancellations are not refunded.')) return; try { const j = await api(`lessons/${b.dataset.cancel}/cancel`, { body: {} }); toast(j.refunded ? 'Cancelled and refunded.' : 'Cancelled (no refund, less than 12 h before).'); await refreshMe(); lessons(); } catch (e) { toast(e.message); } });
  $$('[data-review]').forEach(b => b.onclick = () => review(b.dataset.review));
  $$('[data-ics]').forEach(b => b.onclick = () => { const [k, i] = b.dataset.ics.split(':'), x = items.find(z => z.k === k && z.id === i); if (!x) return;
    const z = t => new Date(t).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, ''), t = (x.k === 'lesson' ? `${x.trial ? 'Trial lesson' : 'Lesson'}: ${x.subject} with ${x.tutor === me.name ? x.studentDisplay : x.tutorDisplay}` : `Group class: ${x.title}`) + ' (Tutoro)';
    const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Tutoro//Lessons//EN', 'BEGIN:VEVENT', `UID:${x.k}-${x.id}@tutoro`, `DTSTAMP:${z(Date.now())}`, `DTSTART:${z(x.start)}`, `DTEND:${z(x.start + x.minutes * 6e4)}`, `SUMMARY:${t.replace(/[,;]/g, ' ')}`, `URL:${location.origin}/room/${x.room}`, `DESCRIPTION:Join from ${location.origin}/lessons`, 'BEGIN:VALARM', 'TRIGGER:-PT15M', 'ACTION:DISPLAY', 'DESCRIPTION:Lesson soon', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' })); a.download = 'tutoro-' + x.k + '.ics'; document.body.appendChild(a); a.click(); a.remove(); toast('Calendar file downloaded: open it to add the lesson.'); });
  $$('[data-notes]').forEach(b => b.onclick = () => { const l = L.find(z => z.id === b.dataset.notes);
    modal(`<h3>Lesson notes</h3><label for="nN">What you covered</label><textarea id="nN" rows="4" maxlength="3000">${esc(l.notes || '')}</textarea><label for="nH">Homework <small>optional</small></label><textarea id="nH" rows="3" maxlength="1500">${esc(l.homework || '')}</textarea><div class="row" style="margin-top:12px"><button class="btn go" id="nOk">Save and send</button><button class="btn ghost" onclick="closeModal()">Cancel</button></div>`);
    $('#nOk').onclick = async () => { try { await api(`lessons/${l.id}/notes`, { method: 'PATCH', body: { notes: $('#nN').value, homework: $('#nH').value } }); closeModal(); toast('Notes sent to your student.'); lessons(); } catch (e) { toast(e.message); } }; });
  $$('[data-move]').forEach(b => b.onclick = async () => {
    const { slots } = await api(`tutors/${b.dataset.tutor}/slots?minutes=${b.dataset.min == 25 ? 25 : 50}`);
    const byDay = {}; slots.slice(0, 200).forEach(t => { const d = fmtDay(t); (byDay[d] = byDay[d] || []).push(t); });
    modal(`<h3>Move this lesson</h3><p style="color:var(--dim)">Free times in the next 7 days (your time zone).</p><div class="moveslots">${Object.entries(byDay).map(([d, ts]) => `<div><b>${d}</b><div class="row">${ts.map(t => `<button class="slot" data-to="${t}">${fmtTime(t)}</button>`).join('')}</div></div>`).join('') || '<p class="empty">No free times this week.</p>'}</div><div class="row" style="margin-top:10px"><button class="btn ghost" onclick="closeModal()">Close</button></div>`);
    $$('[data-to]').forEach(x => x.onclick = async () => { try { await api(`lessons/${b.dataset.move}/reschedule`, { body: { start: +x.dataset.to } }); closeModal(); toast('Lesson moved.'); lessons(); } catch (e) { toast(e.message); } });
  });
}
function review(lid) {
  let n = 5; modal(`<h3>How was your lesson?</h3><div class="starpick" id="sp">${[1, 2, 3, 4, 5].map(i => `<button data-s="${i}" class="on" aria-label="${i} stars">★</button>`).join('')}</div>
    <label for="rv">Your review <small>helps other students</small></label><textarea id="rv" rows="4" maxlength="800"></textarea><div class="row" style="margin-top:12px"><button class="btn go" id="rvOk">Post review</button><button class="btn ghost" onclick="closeModal()">Later</button></div>`);
  $$('#sp button').forEach(b => b.onclick = () => { n = +b.dataset.s; $$('#sp button').forEach(x => x.classList.toggle('on', +x.dataset.s <= n)); });
  $('#rvOk').onclick = async () => { try { await api(`lessons/${lid}/review`, { body: { stars: n, text: $('#rv').value } }); closeModal(); toast('Thanks for your review!'); lessons(); } catch (e) { toast(e.message); } };
}
let roomTimer = null;
async function room(r) {
  if (need(location.pathname)) return;
  const name = me ? me.display : 'Guest', title = new URLSearchParams(location.search).get('t') || 'Lesson';
  let info; try { info = await api('room/' + r); } catch (e) { $('#view').innerHTML = `<p class="empty">${esc(e.message)}</p>`; return; }
  $('#view').innerHTML = `<div class="row between"><h1 style="font-size:26px">${esc(info.title || title)}</h1><div class="row"><a class="btn ghost small" href="https://meet.jit.si/${encodeURIComponent(r)}" target="_blank" rel="noopener">Video in new tab</a><a class="btn small" href="/lessons" data-nav>Leave</a></div></div>
    <div class="classroom"><iframe class="room" src="https://meet.jit.si/${encodeURIComponent(r)}#userInfo.displayName=%22${encodeURIComponent(name)}%22&config.prejoinPageEnabled=true" allow="camera; microphone; fullscreen; display-capture; autoplay" title="Lesson video"></iframe>
      <div class="side card"><div class="seg" id="rtab"><button class="on" data-rt="board">✏️ Whiteboard</button><button data-rt="chat">💬 Chat</button></div>
        <div id="rboard"><div class="row tools">${['#0f3b3a', '#ff6b57', '#2a7de1', '#e7a400', '#ffffff'].map((c, i) => `<button class="pen ${i ? '' : 'on'}" data-c="${c}" style="background:${c}" aria-label="Pen colour"></button>`).join('')}<select id="pw"><option value="3">Thin</option><option value="7">Medium</option><option value="16">Thick</option></select><button class="btn ghost small" id="ptext">T Text</button><button class="btn ghost small" id="pclear">Clear</button></div>
          <canvas id="wb"></canvas><small style="color:var(--dim)">Everyone in the lesson sees the board live.</small></div>
        <div id="rchat" hidden><div class="rmsgs" id="rmsgs"></div><form class="row" id="rcf"><input id="rct" type="text" maxlength="500" placeholder="Share a word, link or note" style="flex:1" autocomplete="off"><button class="btn go small">Send</button></form></div></div></div>`;
  $$('#rtab button').forEach(b => b.onclick = () => { $$('#rtab button').forEach(x => x.classList.toggle('on', x === b)); $('#rboard').hidden = b.dataset.rt !== 'board'; $('#rchat').hidden = b.dataset.rt !== 'chat'; });
  const cv = $('#wb'), g = cv.getContext('2d'); let strokes = [], v = 0, color = '#0f3b3a', textMode = false;
  const fit = () => { const w = cv.clientWidth; cv.width = w * devicePixelRatio; cv.height = w * .75 * devicePixelRatio; cv.style.height = w * .75 + 'px'; redraw(); };
  const redraw = () => { g.fillStyle = '#fffdf6'; g.fillRect(0, 0, cv.width, cv.height); strokes.forEach(drawStroke); };
  function drawStroke(st) { const W = cv.width, H = cv.height; if (st.t === 'text') { g.fillStyle = st.c; g.font = `600 ${st.w * 4 * devicePixelRatio}px Inter, sans-serif`; g.fillText(st.text, st.pts[0][0] * W, st.pts[0][1] * H); return; }
    g.strokeStyle = st.c; g.lineWidth = st.w * devicePixelRatio; g.lineCap = g.lineJoin = 'round'; g.beginPath(); st.pts.forEach((q, i) => i ? g.lineTo(q[0] * W, q[1] * H) : g.moveTo(q[0] * W, q[1] * H)); if (st.pts.length === 1) g.lineTo(st.pts[0][0] * W + .1, st.pts[0][1] * H); g.stroke(); }
  let cur = null; const pos = e => { const b = cv.getBoundingClientRect(); return [(e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height]; };
  cv.onpointerdown = async e => { if (textMode) { const t = prompt('Text to put on the board'); textMode = false; $('#ptext').classList.remove('go'); if (!t) return; const st = { c: color, w: +$('#pw').value, pts: [pos(e)], t: 'text', text: t }; strokes.push(st); drawStroke(st); api(`room/${r}/draw`, { body: st }).catch(() => {}); return; }
    cv.setPointerCapture(e.pointerId); cur = { c: color, w: +$('#pw').value, pts: [pos(e)] }; };
  cv.onpointermove = e => { if (!cur) return; const q = pos(e); cur.pts.push(q); g.strokeStyle = cur.c; g.lineWidth = cur.w * devicePixelRatio; g.lineCap = 'round'; const a = cur.pts[cur.pts.length - 2]; g.beginPath(); g.moveTo(a[0] * cv.width, a[1] * cv.height); g.lineTo(q[0] * cv.width, q[1] * cv.height); g.stroke(); };
  cv.onpointerup = () => { if (!cur) return; const st = cur; cur = null; strokes.push(st); for (let i = 0; i < st.pts.length; i += 400) api(`room/${r}/draw`, { body: { ...st, pts: st.pts.slice(i, i + 401) } }).catch(() => {}); };
  $$('.pen').forEach(b => b.onclick = () => { color = b.dataset.c; $$('.pen').forEach(x => x.classList.toggle('on', x === b)); });
  $('#ptext').onclick = () => { textMode = !textMode; $('#ptext').classList.toggle('go', textMode); };
  $('#pclear').onclick = async () => { if (!confirm('Clear the board for everyone?')) return; await api(`room/${r}/clear`, { body: {} }); strokes = []; redraw(); };
  $('#rcf').onsubmit = async e => { e.preventDefault(); const t = $('#rct').value.trim(); if (!t) return; $('#rct').value = ''; await api(`room/${r}/chat`, { body: { text: t } }).catch(er => toast(er.message)); poll(); };
  let lastChat = -1;
  async function poll() { try { const d = await api(`room/${r}?since=${v}`);
    let changed = false; if (d.cleared > v || d.v < v) { strokes = []; changed = true; }
    d.strokes.forEach(x => { if (x.by !== me.name || changed) { strokes.push(x); changed = true; } }); if (changed) redraw(); v = d.v;
    if (d.chat.length !== lastChat) { lastChat = d.chat.length; const box = $('#rmsgs'); if (box) { box.innerHTML = d.chat.map(c => `<div class="${c.me === me.name ? 'mine' : ''}"><b>${esc(c.by)}</b> ${esc(c.text).replace(/(https?:\/\/[^\s]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>')}</div>`).join('') || '<small style="color:var(--dim)">No messages yet.</small>'; box.scrollTop = box.scrollHeight; } } } catch (_) {} }
  const first = await api(`room/${r}?since=0`); strokes = first.strokes; v = first.v; fit(); window.addEventListener('resize', fit); poll();
  clearInterval(roomTimer); roomTimer = setInterval(() => { if (!location.pathname.startsWith('/room/')) return clearInterval(roomTimer); poll(); }, 1500);
}

// ---------- messages ----------
async function messages(withUser) {
  if (need('/messages')) return;
  const { threads } = await api('messages');
  $('#view').innerHTML = `<h1>Messages</h1><div class="chat"><div class="threads card" style="padding:8px">${threads.length || withUser ? threads.map(t => `<a href="/messages/${t.with}" data-nav class="${t.with === withUser ? 'on' : ''}">${av(t.display, t.hue, 'sm')}<div style="min-width:0"><b>${esc(t.display)}</b>${t.unread ? ` <span class="tag" style="background:var(--coral);color:#fff">${t.unread}</span>` : ''}<div style="color:var(--dim);font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(t.last.text)}</div></div></a>`).join('') : ''}${!threads.length && !withUser ? '<p class="empty" style="padding:10px">No messages yet. Message a tutor from their profile.</p>' : ''}</div><div class="card" id="conv">${withUser ? '' : '<p class="empty">Pick a conversation.</p>'}</div></div>`;
  if (!withUser) return;
  const draw = async () => {
    const c = await api('messages/' + withUser);
    $('#conv').innerHTML = `<div class="row between"><h3>${esc(c.display)}</h3><a class="btn ghost small" href="/u/${withUser}" data-nav>Profile</a></div><div class="bubbles" id="bb">${c.messages.map(m => `<div class="bub ${m.from === me.name ? 'me' : ''}">${esc(m.text)}<small>${fmtWhen(m.at)}</small></div>`).join('') || '<p class="empty">Say hello 👋</p>'}</div>
      <form class="row" id="mf" style="margin-top:10px"><input id="mt" type="text" maxlength="2000" placeholder="Write a message…" style="flex:1" autocomplete="off"><button class="btn go">Send</button></form>`;
    const bb = $('#bb'); bb.scrollTop = bb.scrollHeight;
    $('#mf').onsubmit = async e => { e.preventDefault(); const text = $('#mt').value.trim(); if (!text) return; try { await api('messages/' + withUser, { body: { text } }); draw(); } catch (er) { toast(er.message); } };
    $('#mt').focus();
  };
  draw();
}

// ---------- wallet ----------
function topup(needAmt) {
  if (need()) return;
  const card = META.payments === 'stripe';
  modal(`<h3>Add credits</h3>${card ? '<p style="color:var(--dim)">Pay securely by card with Stripe. Credits are added as soon as the payment goes through.</p>' : '<p class="banner">Demo mode: no card is charged yet. Real payments get switched on before launch.</p>'}${needAmt ? `<p>You need <b>${money(needAmt)}</b> for this booking. You have ${money(me.wallet)}.</p>` : ''}
    <div class="row">${[10, 25, 50, 100].map(a => `<button class="btn ghost" data-a="${a}">${money(a)}</button>`).join('')}</div><div class="row" style="margin-top:12px"><button class="btn ghost" onclick="closeModal()">Close</button></div>`);
  $$('[data-a]').forEach(b => b.onclick = async () => { if (card) { try { const j = await api('wallet/checkout', { body: { amount: +b.dataset.a } }); location.href = j.url; } catch (e) { toast(e.message); } return; } const j = await api('wallet/topup', { body: { amount: +b.dataset.a } }); me.wallet = j.wallet; header(); closeModal(); toast(`Added ${money(b.dataset.a)}. Now book again.`); });
}
async function wallet() {
  if (need('/wallet')) return;
  const paid = new URLSearchParams(location.search).get('paid');
  if (paid) { try { const j = await api('wallet/confirm', { body: { session: paid } }); me.wallet = j.wallet; header(); if (j.added) toast(`Payment received: ${money(j.added)} added.`); } catch (e) { toast(e.message); } history.replaceState(null, '', '/wallet'); }
  const w = await api('wallet');
  $('#view').innerHTML = `<h1>Wallet</h1><div class="card row between"><div><div style="color:var(--dim)">Balance</div><div class="price" style="font-size:36px">${money(w.wallet)}</div></div><div class="row"><button class="btn go" id="tu">Add credits</button><button class="btn ghost" id="wOut">Log out</button></div></div>
    <h2>History</h2>${w.ledger.length ? `<div class="card">${w.ledger.map(x => `<div class="row between" style="padding:6px 0;border-bottom:1px solid var(--line)"><span>${esc(x.what)}<br><small style="color:var(--dim)">${fmtWhen(x.at)}</small></span><b style="color:${x.amount < 0 ? 'var(--coral)' : 'var(--ink2)'}">${x.amount < 0 ? '−' : '+'}${money(Math.abs(x.amount))}</b></div>`).join('')}</div>` : '<p class="empty">No activity yet.</p>'}`;
  $('#tu').onclick = () => topup(); $('#wOut').onclick = () => $('#out').click();
}

// ---------- teach (tutor dashboard) ----------
function teachPitch() {
  const keep = 100 - Math.round(META.fee * 100);
  $('#view').innerHTML = `<section class="hero pitch"><div><h1>Teach on Tutoro. <em>Your price, your hours.</em></h1>
    <p class="lead">Give 1-on-1 lessons and run live group classes from home. Students book the free times you set and pay up front, so you never chase payments.</p>
    <div class="row"><a class="btn sun" href="/login?next=/teach" data-nav id="pgo">Create your tutor profile</a><a class="btn ghost" href="/tutors" data-nav>See tutor profiles</a></div>
    <p style="margin-top:10px;color:var(--dim)">Free to join. Profile takes about 5 minutes.</p></div>
    <div class="card pitchcard"><b style="font-size:40px;line-height:1">${keep}%</b><span>of every lesson is yours. Tutoro keeps ${100 - keep}% only when you're paid. Ask for a payout from your Teach page.</span></div></section>
    <h2>Why tutors teach here</h2><div class="steps">
      <div class="card"><b>Set your own rates</b>Choose your hourly price and a cheap trial lesson. Change them any time.</div>
      <div class="card"><b>1-on-1 and groups</b>Teach one student, or run a class of up to 50 and earn from every seat.</div>
      <div class="card"><b>Everything built in</b>Video room, shared whiteboard, chat, lesson notes and packages of lessons.</div></div>
    <h2>How to start</h2><div class="steps">
      <div class="card"><b>1. Make an account</b>One account lets you learn and teach.</div>
      <div class="card"><b>2. Fill in your profile</b>Subjects, languages, a short bio, your price and an intro video link.</div>
      <div class="card"><b>3. Set your hours</b>Tick the hours you're free each week. Students see them in their own time zone.</div></div>
    <div class="card" style="margin-top:22px;background:var(--ink);color:#fff"><div class="row between"><div><h3 style="color:#fff">We're welcoming our first tutors</h3><p style="margin:4px 0 0;opacity:.85">Early tutors show up first when students search.</p></div><a class="btn sun" href="/login?next=/teach" data-nav>Become a tutor</a></div></div>`;
}
async function teach() {
  if (!me) return teachPitch();
  const t = me.tutor || { subjects: [], speaks: ['English'], price: 15, trial: 5, availability: {}, headline: '', bio: '', country: '', video: '' };
  const earn = me.isTutor ? await api('earnings') : null;
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], avail = {}; for (let d = 0; d < 7; d++) avail[d] = new Set((t.availability || {})[d] || []);
  $('#view').innerHTML = `<h1>${me.isTutor ? 'Teach' : 'Become a tutor'}</h1><p class="lead">${me.isTutor ? 'Your tutor profile, hours and group classes.' : 'Fill in your profile and hours. You can start teaching right away.'}</p>
    ${earn ? `<div class="steps" style="margin-bottom:10px"><div class="card"><b>${money(earn.earned)}</b>earned so far (after ${Math.round(earn.fee * 100)}% fee)</div><div class="card"><b>${money(earn.upcoming)}</b>from upcoming bookings</div><div class="card"><b>${earn.students}</b>students · ${earn.lessons} lessons · ${earn.classes} classes</div></div>
      <div class="card" style="margin:10px 0"><div class="row between"><div><b>Withdraw earnings</b><div style="color:var(--dim);font-size:14px">Available now: <b id="poBal">…</b> (finished lessons and classes, after the fee)</div></div><button class="btn sun small" id="poGo">Request payout</button></div><div id="poList"></div></div>
      <div class="row"><a class="btn ghost" href="/u/${me.name}" data-nav>View my public profile</a><a class="btn sun" href="#newclass" id="ncJump">+ New group class</a></div>` : ''}
    <h2>Profile</h2><div class="card"><label for="tH">Headline</label><input id="tH" type="text" maxlength="90" value="${esc(t.headline)}" placeholder="e.g. Friendly English teacher for conversation and IELTS">
      <label>Subjects you teach <small>pick up to 6</small></label><div class="tags" id="tS">${META.subjects.map(s => `<button type="button" class="btn small ${t.subjects.includes(s) ? 'go' : 'ghost'}" data-s="${s}">${s}</button>`).join('')}</div>
      <div class="row" style="align-items:flex-start"><div style="flex:1;min-width:200px"><label for="tL">Languages you speak <small>comma separated</small></label><input id="tL" type="text" value="${esc(t.speaks.join(', '))}"></div><div style="flex:1;min-width:160px"><label for="tC">Country</label><input id="tC" type="text" maxlength="40" value="${esc(t.country)}"></div></div>
      <div class="row"><div style="flex:1"><label for="tP">Price, 50-min lesson (USD)</label><input id="tP" type="number" min="1" max="500" step="0.5" value="${t.price}"></div><div style="flex:1"><label for="tT">Trial, 25 min (USD)</label><input id="tT" type="number" min="0" max="500" step="0.5" value="${t.trial}"></div></div>
      <label for="tB">About you</label><textarea id="tB" rows="6" maxlength="2000" placeholder="Your experience, teaching style, who you help best…">${esc(t.bio)}</textarea>
      <label for="tV">Intro video <small>YouTube or Vimeo link, optional</small></label><input id="tV" type="url" value="${esc(t.video)}" placeholder="https://youtube.com/watch?v=…">
      <h2 style="margin-top:20px">Weekly hours <small style="font:500 14px var(--body);color:var(--dim)">your time zone · click or drag to mark when you can teach</small></h2>
      <div class="avgrid" id="ag"><div></div>${days.map(d => `<div class="h">${d}</div>`).join('')}${Array.from({ length: 34 }, (_, i) => i + 12).map(sl => `<div class="t">${sl % 2 ? '' : String(sl / 2).padStart(2, '0') + ':00'}</div>${days.map((_, d) => `<div class="c ${avail[d].has(sl) ? 'on' : ''}" data-d="${d}" data-s="${sl}"></div>`).join('')}`).join('')}</div>
      <div class="row" style="margin-top:16px"><button class="btn go" id="tSave">${me.isTutor ? 'Save profile' : 'Create my tutor profile'}</button></div></div>
    ${me.isTutor ? `<h2 id="newclass">New group class</h2><div class="card"><label for="gT">Title</label><input id="gT" type="text" maxlength="90" placeholder="e.g. Speaking club: travel English">
      <div class="row"><div style="flex:1;min-width:160px"><label for="gS">Subject</label><select id="gS">${t.subjects.map(s => `<option>${s}</option>`).join('')}</select></div><div style="flex:1;min-width:140px"><label for="gL">Level</label><select id="gL">${META.levels.map(l => `<option>${l}</option>`).join('')}</select></div></div>
      <div class="row"><div style="flex:2;min-width:200px"><label for="gW">Starts</label><input id="gW" type="datetime-local"></div><div style="flex:1;min-width:110px"><label for="gM">Length</label><select id="gM"><option value="45">45 min</option><option value="60" selected>60 min</option><option value="90">90 min</option></select></div></div>
      <div class="row"><div style="flex:1"><label for="gN">Seats</label><input id="gN" type="number" min="2" max="50" value="8"></div><div style="flex:1"><label for="gP">Price per seat (USD)</label><input id="gP" type="number" min="0" max="200" step="0.5" value="${Math.max(1, Math.round(t.price / 3))}"></div><div style="flex:1"><label for="gR">Repeat weekly</label><select id="gR">${[1, 2, 4, 6, 8, 12].map(n => `<option value="${n}">${n === 1 ? 'Just once' : n + ' weeks'}</option>`).join('')}</select></div></div>
      <label for="gD">What will students learn?</label><textarea id="gD" rows="4" maxlength="1500"></textarea>
      <div class="row" style="margin-top:14px"><button class="btn sun" id="gOk">Publish class</button></div></div>` : ''}`;
  if ($('#poGo')) { const P = await api('payouts'); $('#poBal').textContent = money(P.balance);
    $('#poList').innerHTML = P.payouts.length ? `<table class="potable">${P.payouts.map(x => `<tr><td>${fmtDay(x.at)}</td><td>${money(x.amount)}</td><td>${esc(x.method)}</td><td><span class="tag">${x.status}</span></td></tr>`).join('')}</table>` : '';
    $('#poGo').onclick = () => { modal(`<h3>Request a payout</h3><p>Available: <b>${money(P.balance)}</b></p><label for="poA">Amount</label><input id="poA" type="number" min="10" step="1" value="${Math.floor(P.balance)}"><label for="poM">Method</label><select id="poM"><option>PayPal</option><option>Wise</option><option>Bank transfer</option></select><label for="poT">Send to <small>PayPal email, Wise email or IBAN</small></label><input id="poT" type="text" maxlength="120"><div class="row" style="margin-top:12px"><button class="btn go" id="poOk">Request</button><button class="btn ghost" onclick="closeModal()">Cancel</button></div>`);
      $('#poOk').onclick = async () => { try { await api('payouts', { body: { amount: +$('#poA').value, method: $('#poM').value, to: $('#poT').value } }); closeModal(); toast('Payout requested. We pay within 5 working days.'); teach(); } catch (e) { toast(e.message); } }; }; }
  $$('#tS [data-s]').forEach(b => b.onclick = () => { b.classList.toggle('go'); b.classList.toggle('ghost'); });
  let painting = null; const cell = e => e.target.closest('.c');
  $('#ag').onpointerdown = e => { const c = cell(e); if (!c) return; const v = !c.classList.contains('on'); c.classList.toggle('on', v); if (e.pointerType === 'mouse') { painting = v; e.preventDefault(); } };
  $('#ag').onpointerover = e => { const c = cell(e); if (c && painting !== null) c.classList.toggle('on', painting); };
  document.onpointerup = () => { painting = null; };
  $('#tSave').onclick = async () => {
    const availability = {}; for (let d = 0; d < 7; d++) availability[d] = []; $$('#ag .c.on').forEach(c => availability[c.dataset.d].push(+c.dataset.s));
    const body = { headline: $('#tH').value, subjects: $$('#tS .go').map(b => b.dataset.s), speaks: $('#tL').value.split(',').map(s => s.trim()).filter(Boolean), country: $('#tC').value, price: +$('#tP').value, trial: +$('#tT').value, bio: $('#tB').value, video: $('#tV').value, availability };
    try { await api('me', { method: 'PATCH', body: { tzOffset: tzOff() } }); me = await api('me/tutor', { method: 'PUT', body }); header(); toast(me.isTutor ? 'Profile saved. Students can find you now.' : 'Saved'); teach(); } catch (e) { toast(e.message); }
  };
  if ($('#gOk')) {
    const d = new Date(Date.now() + 2 * 864e5); d.setMinutes(0, 0, 0); d.setHours(18); $('#gW').value = new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16);
    $('#gOk').onclick = async () => {
      try { const j = await api('classes', { body: { title: $('#gT').value, subject: $('#gS').value, level: $('#gL').value, start: new Date($('#gW').value).getTime(), minutes: +$('#gM').value, seats: +$('#gN').value, price: +$('#gP').value, weeks: +$('#gR').value, desc: $('#gD').value } });
        toast(j.classes.length > 1 ? `Published ${j.classes.length} weekly sessions!` : 'Class published!'); go('/class/' + j.classes[0].id); } catch (e) { toast(e.message); }
    };
    if (location.hash === '#newclass') setTimeout(() => $('#newclass').scrollIntoView({ behavior: 'smooth' }), 50);
  }
}

// ---------- auth + header ----------
function forgot() {
  const t = new URLSearchParams(location.search).get('t'), reset = location.pathname === '/reset';
  $('#view').innerHTML = `<div class="card" style="max-width:420px;margin:6vh auto"><h1 style="font-size:30px">${reset ? 'Choose a new password' : 'Forgot your password?'}</h1><p class="lead">${reset ? 'At least 6 characters.' : 'Type your username or the e-mail on your account. We will e-mail you a link.'}</p>
    <form id="ff">${reset ? '<label for="fp">New password</label><input id="fp" type="password" autocomplete="new-password">' : '<label for="fw">Username or e-mail</label><input id="fw" type="text" autocomplete="username">'}
    <div class="row" style="margin-top:14px"><button class="btn go">${reset ? 'Save new password' : 'Send me a link'}</button><a class="btn ghost" href="/login" data-nav>Back</a></div><p id="ferr" style="color:#a5322a;min-height:1.4em"></p><p id="fok"></p></form></div>`;
  $('#ff').onsubmit = async e => { e.preventDefault(); $('#ferr').textContent = ''; try {
    if (reset) { const j = await api('reset', { body: { t, password: $('#fp').value } }); token = j.token; localStorage.setItem('tt_token', token); me = j.me; header(); go('/'); }
    else { await api('forgot', { body: { who: $('#fw').value.trim() } }); $('#fok').textContent = 'If that account has an e-mail, a link is on its way. Check your inbox (and spam) in a minute.'; }
  } catch (er) { $('#ferr').textContent = er.message; } };
}
function login(next = '/') {
  $('#view').innerHTML = `<div class="card" style="max-width:420px;margin:6vh auto"><h1 style="font-size:32px">Welcome to Tutoro</h1><p class="lead">Learn or teach. One account does both.</p>
    <form id="af"><label for="ad">Your name <small>for new accounts</small></label><input id="ad" type="text" maxlength="40" autocomplete="name">
    <label for="ae">E-mail <small>for new accounts</small></label><input id="ae" type="email" autocomplete="email">
    <label for="au">Username <small>(or e-mail to log in)</small></label><input id="au" type="text" maxlength="120" autocomplete="username"><label for="ap">Password</label><input id="ap" type="password" autocomplete="current-password">
    <div class="row" style="margin-top:14px"><button class="btn go" id="lin">Log in</button><button class="btn ghost" type="button" id="reg">Create account</button></div><p id="aerr" style="color:#a5322a;min-height:1.4em"></p><p style="margin:0"><a href="/forgot" data-nav>Forgot password?</a></p></form></div>`;
  const doIt = async path => { try { const j = await api(path, { body: { name: $('#au').value, password: $('#ap').value, display: $('#ad').value, email: path === 'register' ? $('#ae').value.trim() : undefined, tzOffset: tzOff() } }); token = j.token; localStorage.setItem('tt_token', token); me = j.me; header(); go(next === '/login' ? '/' : next); } catch (e) { $('#aerr').textContent = e.message; } };
  $('#af').onsubmit = e => { e.preventDefault(); doIt('login'); }; $('#reg').onclick = () => doIt('register');
}
async function refreshMe() { if (token) try { me = await api('me'); } catch (_) { me = null; } header(); }
function header() {
  $('#right').innerHTML = me ? `<a class="wallet" href="/wallet" data-nav title="Your credits">${money(me.wallet)}</a><button class="bell" id="bell" aria-label="Notifications">🔔${me.unread ? `<b>${me.unread}</b>` : ''}</button>
    <a class="btn small ${me.isTutor ? 'ghost' : 'sun'}" href="/teach" data-nav>${me.isTutor ? 'Teach' : 'Become a tutor'}</a>${me.email ? '' : '<button class="btn sun small" id="addem" title="So we can send lesson news and password resets">Add e-mail</button>'}<button class="btn ghost small" id="out">Log out</button>` : `<a class="btn ghost small" href="/teach" data-nav>Become a tutor</a><a class="btn go small" href="/login" data-nav>Log in</a>`;
  if ($('#addem')) $('#addem').onclick = async () => { const e = prompt('Your e-mail (lesson news and password resets):'); if (!e) return; try { me = await api('me/email', { method: 'PUT', body: { email: e.trim() } }); header(); } catch (er) { alert(er.message); } };
  if ($('#out')) $('#out').onclick = async () => { try { await api('logout', { body: {} }); } catch (_) {} token = ''; localStorage.removeItem('tt_token'); me = null; header(); go('/'); };
  if ($('#bell')) $('#bell').onclick = async e => { e.stopPropagation(); const old = $('.notes'); if (old) return old.remove(); const { notes } = await api('notes'); me.unread = 0; header();
    document.body.insertAdjacentHTML('beforeend', `<div class="notes">${notes.length ? notes.map(n => `<a href="${esc(n.link || '/')}" data-nav>${esc(n.text)}<br><small>${fmtWhen(n.at)}</small></a>`).join('') : '<p class="empty" style="padding:10px">No notifications yet.</p>'}</div>`); };
}
document.addEventListener('click', e => { if (!e.target.closest('.notes,#bell')) $('.notes')?.remove(); });

// ---------- router ----------
function go(p) { history.pushState(null, '', p); route(); }
function route() {
  const p = location.pathname; closeModal(); $('.notes')?.remove();
  $$('nav.main a, .mobnav a').forEach(a => a.classList.toggle('on', p.startsWith(a.getAttribute('href')) && a.getAttribute('href') !== '/'));
  let m; const page = (m = p.match(/^\/u\/([a-z0-9_]+)/)) ? () => profile(m[1]) : (m = p.match(/^\/class\/([\w-]+)/)) ? () => classPage(m[1]) : (m = p.match(/^\/room\/([\w-]+)/)) ? () => room(m[1])
    : (m = p.match(/^\/messages\/([a-z0-9_]+)/)) ? () => messages(m[1]) : { '/tutors': tutors, '/classes': classes, '/lessons': lessons, '/messages': () => messages(), '/wallet': wallet, '/teach': teach, '/login': () => login(new URLSearchParams(location.search).get('next') || '/'), '/forgot': forgot, '/reset': forgot }[p] || home;
  Promise.resolve().then(page).catch(e => { $('#view').innerHTML = `<p class="empty">${esc(e.message)}</p>`; });
  if (!location.hash) window.scrollTo(0, 0);
}
document.addEventListener('click', e => { const a = e.target.closest('a[data-nav]'); if (a && !e.metaKey && !e.ctrlKey && a.getAttribute('href')[0] === '/') { e.preventDefault(); go(a.getAttribute('href')); } });
window.onpopstate = route;
document.body.insertAdjacentHTML('beforeend', `<nav class="mobnav"><a href="/tutors" data-nav><span>🔎</span>Tutors</a><a href="/classes" data-nav><span>👥</span>Classes</a><a href="/lessons" data-nav><span>📅</span>Lessons</a><a href="/messages" data-nav><span>💬</span>Messages</a><a href="/teach" data-nav><span>🎓</span>Teach</a></nav>`);
(async () => { try { META = await api('meta'); } catch (_) {} await refreshMe(); route(); setInterval(() => me && refreshMe(), 60000); })();
