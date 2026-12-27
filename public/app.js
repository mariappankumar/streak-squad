import * as L from './logic.js';
import { THEMES, themeOf, colorOf as ownColor } from './themes.js';
import { parseFood, suggestFood, applySuggestion, takeFinished, fillIn, targetsFor, ACTIVITY, GOALS } from './food.js';

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const LS = window.localStorage;
const HABIT_EMOJIS = ['🏋️', '🚶', '🏃', '🥩', '🥗', '💇', '🧘', '🏊', '💧', '😴', '📚', '✅', '🍎', '🧠', '🚭', '🎯'];

let token = LS.getItem('ss_token') || '';
let S = null;            // signed-in state from the server
let boot = null;         // pre-login info ({exists, squad})
let offset = 0;          // server clock − local clock
const Q0 = new URLSearchParams(location.search).get('tab') || 'today';
const UI = { tab: ['today', 'squad', 'forum', 'board', 'food'].includes(Q0) ? Q0 : 'today', back: 'today', ff: 'all', rp: null, rtext: '', rall: {}, fn: 60, rx: {}, picking: 0, posts: null, draft: { text: '', img: '', tag: '' }, busy: 0, open: {}, lb: 'week', sheet: null, push: null, wasPerfect: null, auth: 'login', flow: false };

// ---------- plumbing ----------
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove('on'), 2600);
}
const buzz = (n = 12) => { try { navigator.vibrate && navigator.vibrate(n); } catch {} };

async function post(body) {
  const r = await fetch('/api/act', { method: 'POST', headers: { 'content-type': 'application/json', 'x-token': token }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.error || 'Something went wrong'); e.status = r.status; throw e; }
  return j;
}
let chain = Promise.resolve();
const queue = (fn) => (chain = chain.then(fn).catch(async (e) => { toast(e.message); if (e.status === 401) signOut(true); else await refresh(true); }));

function applyTheme() {
  const m = S && mem(S.me);
  const t = themeOf(m), r = document.documentElement.style;
  for (const [k, v] of Object.entries({ bg: t.bg, s1: t.s1, s2: t.s2, s3: t.s3, line: t.line, ac: t.ac, on: t.on })) r.setProperty('--' + k, v);
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', t.bg);
}

async function refresh(force) {
  if (UI.picking && !force) return;
  if (!force && (UI.sheet || UI.flow || ['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName))) return;
  try {
    const r = await fetch('/api/state', { headers: { 'x-token': token }, cache: 'no-store' });
    const j = await r.json();
    if (j.me) { S = j; offset = j.now - Date.now(); boot = null; checkPerfect(); applyTheme(); }
    else { S = null; boot = j; if (token) { token = ''; LS.removeItem('ss_token'); } applyTheme(); }
  } catch {
    if (!S && !boot) { $('#app').innerHTML = '<div class="onb"><div class="logo">📡</div><h1>Can’t reach the squad</h1><p>Check your connection and try again.</p><button class="btn" onclick="location.reload()">Retry</button></div>'; return; }
  }
  render();
  if (S && UI.tab === 'forum') loadForum();
  if (S) goToPost();
  if (S && !mem(S.me).tut && !UI.flow) firstRun();
}

async function signOut(silent) {
  if (!silent) { try { await post({ action: 'logout' }); } catch {} }
  token = ''; LS.removeItem('ss_token'); S = null; UI.auth = 'login'; closeSheet(); await refresh(true);
}

// ---------- derived data ----------
let V = null;
const hab = (id) => S.habits.find((h) => h.id === id);
const mem = (id) => S.members.find((m) => m.id === id);
const T = (id) => themeOf(mem(id || S.me));
function derive() {
  const cfg = { members: S.members, habits: S.habits };
  const streaks = Object.fromEntries(S.members.map((m) => [m.id, S.summary.tot[m.id]?.streak || 0]));
  const ev = L.evalDay(cfg, S.today, S.day, streaks, S.summary);
  // Live view: misses only cost points once the day closes, so add the penalty back for display.
  for (const r of Object.values(ev.res)) if (!r.p) r.pts += (r.a - r.e) * -L.PTS.miss;
  V = { cfg, ev, streaks };
}
const avatar = (m, cls = '') => `<div class="av ${cls}" style="--c:${colorOf(m)}">${m.photo ? `<img src="${esc(m.photo)}" alt="">` : esc(m.emoji)}</div>`;
// Everyone needs their own colour on the progress bars and charts. In join order each person keeps their
// colour unless it looks like one already taken, and then gets the first free one.
const PALETTE = ['#4cc9f0', '#ff7a1a', '#ff5fa2', '#a66bff', '#ffd84d', '#2ee6c5', '#ff3b4e', '#b7f542', '#6ea8ff', '#ffffff', '#c08457', '#8fa3b8'];
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const alike = (a, b) => Math.hypot(...rgb(a).map((v, i) => v - rgb(b)[i])) < 80;
function colorOf(member) {
  const taken = [];
  for (const m of S?.members || []) {
    let c = ownColor(m);
    if (taken.some((t) => alike(t, c))) c = PALETTE.find((x) => !taken.some((t) => alike(t, x))) || c;
    if (m.id === member?.id) return c;
    taken.push(c);
  }
  return ownColor(member);
}
// forum faces: the photo alone, or initials ("Mani Kumar" → MK, "Aravind" → AR)
const initials = (name) => { const w = String(name || '?').trim().split(/\s+/); return Array.from(w.length > 1 ? Array.from(w[0])[0] + Array.from(w[1])[0] : w[0]).slice(0, 2).join('').toUpperCase(); };
const face = (m, cls = '') => `<span class="face ${cls}">${m.photo ? `<img src="${esc(m.photo)}" alt="${esc(m.name)}">` : esc(initials(m.name))}</span>`;
const nowMs = () => Date.now() + offset;
const hourNow = () => +new Intl.DateTimeFormat('en-GB', { timeZone: S.squad.tz, hour: '2-digit', hourCycle: 'h23' }).format(nowMs());
const totXp = (id) => Math.max(0, (S.summary.tot[id]?.xp || 0) + (V.ev.res[id]?.pts || 0));
const lvOf = (id) => L.levelOf(totXp(id), themeOf(mem(id)).titles);
const rwStr = (t) => { const r = t.rw || {}; const x = L.TIER_ORDER.filter((k) => r[k]).map((k) => L.TIERS[k].e + r[k]).join(' '); return x ? ' · ' + x : ''; };
const passes = (id) => S.summary.tot[id]?.passes ?? 1;
const pending = (id) => { const r = V.ev.res[id]; return r && !r.p ? r.a - r.e : 0; };
function weekPts(id) {
  const ws = L.weekStart(S.today);
  const p = Object.entries(S.summary.days).filter(([d]) => d >= ws).reduce((a, [, v]) => a + (v.m[id]?.pts || 0), 0);
  return p + (V.ev.res[id]?.pts || 0);
}
const kindLabel = (h) => (h.kind === 'once' ? 'One-time quest' + (h.due ? ' · by ' + fmtDate(h.due) : '') : h.kind === 'weekly' ? `${h.perWeek}× a week, any days` : 'Every day');
const fmtDate = (ymd) => new Date(ymd + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

// ---------- render ----------
function render() {
  const app = $('#app');
  if (!S) { renderAuth(app); return; }
  derive();
  const T0 = T();
  // settings and habits are pages with a back button, not nav tabs
  const inner = UI.tab === 'settings' || UI.tab === 'habits';
  const title = { today: 'Today', squad: 'Squad watch', forum: 'Forum', board: 'Leaderboard', food: 'Food', settings: 'Settings', habits: 'Habits' }[UI.tab];
  const top = `
    <div class="top">
      ${inner ? `<button class="ibtn" data-tab="${UI.tab === 'habits' ? 'settings' : UI.back}" aria-label="Back">‹</button>` : ''}
      <div class="brand"><b>${esc(S.squad.name)}</b><span>${title}</span></div>
      ${UI.tab === 'squad' ? '<button class="ibtn" data-a="result" aria-label="Share today’s squad result">📸</button>' : ''}
      ${inner ? '' : `<button class="ibtn" data-a="settings" aria-label="Settings">${avatarMini()}</button>`}
    </div>`;
  const body = { today: tabToday, squad: tabSquad, forum: tabForum, board: tabBoard, food: foodHTML, settings: tabSettings, habits: tabHabits }[UI.tab]();
  const unread = forumUnread();
  const nav = `<nav class="nav"><div>
    ${[['today', T0.e, 'Today', 0], ['squad', '👀', 'Squad', 0], ['forum', '💬', 'Forum', unread], ['board', '🏆', 'Board', 0], ['food', '🍽️', 'Food', 0]].map(([k, e, t, n]) => `<button data-tab="${k}" class="${UI.tab === k ? 'on' : ''}"><span>${e}</span>${t}${n ? `<i class="dot">${n > 9 ? '9+' : n}</i>` : ''}</button>`).join('')}
  </div></nav>`;
  const y = window.scrollY;
  const html = `<div class="wrap">${top}${body}</div>${UI.tab === 'habits' ? '<button class="fab" data-a="newhabit">＋ New habit</button>' : ''}${nav}`;
  if (app.dataset.mode === 'app') { const t = document.createElement('div'); t.innerHTML = html; morph(app, t); }
  else { app.innerHTML = html; app.dataset.mode = 'app'; }
  if (window.scrollY !== y) window.scrollTo(0, y);
  tick();
}
// Patch the live DOM to match new markup, so unchanged nodes (photos, avatars, buttons) are never recreated.
function morph(a, b) {
  const key = (n) => (n.nodeType === 1 ? n.getAttribute('data-k') : null);
  const old = new Map();
  for (const n of a.childNodes) { const k = key(n); if (k) old.set(k, n); }
  const want = [...b.childNodes];
  want.forEach((bn, i) => {
    const k = key(bn), cur = a.childNodes[i] || null;
    let an = k ? old.get(k) : (cur && !key(cur) ? cur : null);
    if (an && (an.nodeType !== bn.nodeType || an.nodeName !== bn.nodeName)) an = null;
    if (!an) { a.insertBefore(bn, cur); return; }
    if (an !== cur) a.insertBefore(an, cur);
    if (an.nodeType !== 1) { if (an.nodeValue !== bn.nodeValue) an.nodeValue = bn.nodeValue; return; }
    for (const at of [...an.attributes]) if (!bn.hasAttribute(at.name)) an.removeAttribute(at.name);
    for (const at of bn.attributes) if (an.getAttribute(at.name) !== at.value) an.setAttribute(at.name, at.value);
    if (an.nodeName === 'TEXTAREA' || an.nodeName === 'INPUT') return;
    morph(an, bn);
  });
  while (a.childNodes.length > want.length) a.removeChild(a.lastChild);
}
window.imgGone = (el) => { (UI.gone = UI.gone || new Set()).add(el.dataset.img); el.outerHTML = '<div class="gone">📷 Photo expired</div>'; };
const avatarMini = () => { const m = mem(S.me); return m.photo ? `<img src="${esc(m.photo)}" style="width:100%;height:100%;object-fit:cover;border-radius:12px">` : esc(m.emoji); };

// ---------- auth ----------
function renderAuth(app) {
  if (!boot) { app.innerHTML = '<div class="boot">🔥</div>'; return; }
  const pw = (label, ac) => `<div class="fld"><label>${label}</label><div class="pwrap"><input class="in" name="password" type="password" autocomplete="${ac}" minlength="6" required><button type="button" data-showpw>Show</button></div></div>`;
  const un = `<div class="fld"><label>Username</label><input class="in" name="username" autocomplete="username" autocapitalize="none" autocorrect="off" maxlength="20" placeholder="letters and numbers" required></div>`;
  const title = boot.exists ? esc(boot.squad.name) : 'Streak Squad';
  let h;
  if (UI.auth === 'reset') {
    h = `<form class="onb" data-form="reset"><div class="logo">🔑</div><h1>Account recovery</h1><p>Ask your admin for a temporary password, or use the recovery key.</p>
      ${un}<div class="fld"><label>Recovery key</label><input class="in" name="key" autocomplete="off" required></div>${pw('New password', 'new-password')}
      <div class="err" id="err"></div><button class="btn block">Reset &amp; log in</button><p style="text-align:center;margin-top:16px"><button type="button" class="link" data-auth="login">Back to log in</button></p></form>`;
  } else {
    const signup = UI.auth === 'signup' || !boot.exists;
    h = `<form class="onb" data-form="${signup ? 'signup' : 'login'}"><div class="logo">🔥</div><h1>${title}</h1>
      <p>${boot.exists ? 'Habits, with friends.' : 'First one here becomes the admin.'}</p>
      ${boot.exists ? `<div class="tabs3"><button type="button" data-auth="login" class="${signup ? '' : 'on'}">Log in</button><button type="button" data-auth="signup" class="${signup ? 'on' : ''}">Sign up</button></div>` : ''}
      ${signup && boot.exists && boot.squad.locked ? '<div class="note">Sign-ups are closed. Ask the squad admin to open them.</div>' : ''}
      ${signup ? '<div class="fld"><label>Your name</label><input class="in" name="name" maxlength="20" placeholder="What your friends call you" required></div>' : ''}
      ${un}${pw(signup ? 'Create a password (6+ characters)' : 'Password', signup ? 'new-password' : 'current-password')}
      <div class="err" id="err" role="alert"></div><button class="btn block">${signup ? 'Create my account' : 'Log in'}</button>
      ${signup ? '' : '<p style="text-align:center;margin-top:16px"><button type="button" class="link" data-auth="reset">Forgot password?</button></p>'}</form>`;
  }
  app.innerHTML = h;
}

// ---------- tabs ----------
function ring(r) {
  const C = 2 * Math.PI * 38, p = r.a ? r.e / r.a : 0;
  return `<div class="ring ${r.pf ? 'pf' : ''}"><svg viewBox="0 0 92 92"><circle class="bg" cx="46" cy="46" r="38" fill="none" stroke-width="9"/><circle class="fg" cx="46" cy="46" r="38" fill="none" stroke-width="9" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - p)}"/></svg><b>${r.a ? r.e + '/' + r.a : '–'}</b></div>`;
}

function weekStrip(id) {
  const ws = L.weekStart(S.today);
  const days = Array.from({ length: 7 }, (_, i) => L.addDays(ws, i));
  const joined = mem(id).joined;
  return days.map((d) => {
    const rec = d === S.today ? V.ev.res[id] : S.summary.days[d]?.m?.[id];
    let c = '', t = '';
    if (d < joined) t = '';
    else if (d > S.today) t = '';
    else if (rec?.pf) { c = 'pf'; t = '✓'; }
    else if (rec?.p) { c = 'pass'; t = '😴'; }
    else if (!rec || !rec.a) { t = '·'; }
    else if (d === S.today) { c = rec.e ? 'part' : ''; t = rec.e + '/' + rec.a; }
    else { c = 'miss'; t = '✕'; }
    return `<div>${L.DOW[L.dowOf(d)][0]}<div class="c ${c} ${d === S.today ? 'now' : ''}">${t}</div></div>`;
  }).join('');
}

function tabToday() {
  const me = S.me, t = T(), r = V.ev.res[me] || { a: 0, d: 0, e: 0, o: 0, p: 0, pf: 0, pts: 0 };
  const lv = lvOf(me), tot = S.summary.tot[me] || {};
  const myDay = S.day[me], done = myDay.done;
  const streak = (tot.streak || 0) + (r.pf ? 1 : 0);
  const req = V.ev.roster[me] || [], opt = (V.ev.opt[me] || []);
  const row = (h) => {
    const isDone = !!done[h.id];
    const over = (r.over || []).includes(h.id);
    let sub = esc(kindLabel(h)), tag = '';
    if (h.kind === 'weekly') {
      const q = V.ev.info[me]?.[h.id];
      if (q) {
        const cnt = q.before + (isDone ? 1 : 0);
        sub = `${Math.min(cnt, q.n)}/${q.n} this week`;
        tag = req.includes(h.id) ? '<span class="tag due">due today</span>' : q.met && !isDone ? '<span class="tag ok">goal met</span>' : '<span class="tag">optional today</span>';
      }
    }
    let prog = '';
    if (h.scope === 'squad' && /^(fibre|protein)/i.test(h.title)) {
      const fib = /^fibre/i.test(h.title), ft = foodTot(), have = fib ? ft.f : ft.p, need = fib ? fibreTarget() : S.food?.w || 0;
      sub = need ? `${r1(have)} / ${need} g so far` : 'Add your weight in Food';
      prog = need ? `<i class="tprog ${have >= need ? 'ok' : ''}"><u style="width:${Math.min(100, Math.round((have / need) * 100))}%"></u></i>` : '';
    }
    return `<button class="task ${isDone ? 'done' : ''} ${tag.includes('optional') || tag.includes('met') ? 'opt' : ''}" data-toggle="${h.id}" ${myDay.pass ? 'disabled' : ''}>
      <span class="em">${esc(h.emoji)}</span>
      <span class="tt"><b>${esc(h.title)}${tag}</b><small>${sub}</small>${prog}</span>
      <span class="box">${over ? '✕' : isDone ? '✓' : ''}</span></button>`;
  };
  const mine = [...req, ...opt].map(hab).filter(Boolean);
  const squadG = mine.filter((h) => h.scope === 'squad');
  const personal = mine.filter((h) => h.scope !== 'squad');
  const quests = S.habits.filter((h) => L.onceActive(h, S.today) && L.assignedTo(h, me) && (!S.once[me][h.id] || done[h.id]));
  const others = S.members.filter((m) => m.id !== me && pending(m.id) > 0);
  const left = pending(me), bank = passes(me);
  const head = myDay.pass ? 'Rest day 😴' : r.pf ? t.w.perfect : r.a === 0 ? 'Nothing due today' : left === 0 ? 'All done' : `${left} to go`;

  let h = `<div class="card hero cmp">${ring(r)}<div class="meta">
      <h2>${head}</h2><div class="sub" id="cd"></div>
      <div class="chips"><span class="chip fire">🔥 ${streak}</span><span class="chip ac">+${r.pts} pts</span><span class="chip">🎟️ ${bank}</span></div>
    </div>
    <div class="xpl"><span>Lv ${lv.lv} · ${esc(lv.title)}</span><span>${totXp(me)} / ${lv.hi} XP</span></div><div class="xp"><i style="width:${Math.round(lv.pct * 100)}%"></i></div></div>`;
  if (r.pf) h += `<div class="banner win"><span class="em">🎉</span><div class="tt"><b>${esc(t.w.win)}</b></div><button class="btn sm" data-a="share">Share win</button></div>`;
  if (others.length && (left === 0 || hourNow() >= 18)) h += `<button class="banner review" data-tab="squad"><span class="em">🕵️</span><div class="tt"><b>Review your squad</b><span class="sub">${others.map((m) => esc(m.name)).join(', ')} still to do</span></div><span>›</span></button>`;

  h += `<div class="sec"><span>${esc(t.w.habits)}</span></div>`;
  if (squadG.length) h += `<div class="sec" style="margin-top:4px"><span>👥 Squad goals</span></div>` + squadG.map(row).join('');
  if (personal.length) h += `<div class="sec"><span>⭐ Your own habits</span></div>` + personal.map(row).join('');
  if (quests.length) h += `<div class="sec"><span>⚔️ One-time quests</span></div>` + quests.map(row).join('');

  // weekly reward ladder
  const wk = L.weekEval(S.summary, me, mem(me).joined, S.today, V.ev.res[me]);
  const daysLeft = 7 - L.weekIdx(S.today) - 1;
  const rank = (x) => L.TIER_ORDER.indexOf(x);
  h += `<div class="sec"><span>🏆 This week’s reward</span></div><div class="card">
    <b>${wk.tier ? `${L.TIERS[wk.tier].e} ${L.TIERS[wk.tier].n} so far` : 'Nothing yet — do a habit to start'}</b>
    <div class="sub">${wk.counted ? `${wk.pct}% done · ${wk.pf} perfect day${wk.pf === 1 ? '' : 's'}` : 'Week just started'}${daysLeft > 0 ? ` · ${daysLeft} day${daysLeft === 1 ? '' : 's'} left` : ' · last day'}</div>
    <div class="week">${weekStrip(me)}</div>
    <div class="tiers">${L.TIER_ORDER.map((k) => { const t = L.TIERS[k]; return `<div class="tier ${wk.tier === k ? 'on' : ''} ${wk.tier && rank(k) > rank(wk.tier) ? 'low' : ''}" title="${t.n} +${t.xp} XP${t.pass ? ' +1 pass' : ''}"><span class="e">${t.e}</span><b>${t.n.replace(/ Week$/, '')}</b></div>`; }).join('')}</div>
</div>`;

  // rest pass
  h += `<div class="card pass"><span class="tix">🎟️</span><div class="grow"><b>${bank} rest pass${bank === 1 ? '' : 'es'} banked</b><div class="sub">+1 every Monday · keeps your streak safe</div></div>
    ${myDay.pass ? '<button class="btn sm sec2" data-a="pass-off">Undo</button>' : `<button class="btn sm sec2" data-a="pass-on" ${bank < 1 ? 'disabled' : ''}>Use today</button>`}</div>`;
  return h;
}

function tabSquad() {
  const me = S.me;
  const order = [...S.members].sort((a, b) => (a.id === me ? -1 : b.id === me ? 1 : 0));
  if (!UI.sel || !mem(UI.sel)) UI.sel = (order.find((m) => m.id !== me) || order[0]).id;
  const statOf = (m) => {
    const r = V.ev.res[m.id] || { a: 0, e: 0, pf: 0, p: 0, o: 0 };
    return { r, text: S.day[m.id].pass ? 'resting today' : r.pf ? 'all done today 💯' : r.a === 0 ? 'nothing due' : `${r.e} of ${r.a} done today` };
  };
  // ---- cards row ----
  let h = `<div class="mcards">${order.map((m) => {
    const { r, text } = statOf(m), t = S.summary.tot[m.id] || {}, pass = S.day[m.id].pass;
    const pct = pass || !r.a ? 0 : Math.round((r.e / r.a) * 100);
    const inner = m.photo ? `<img src="${esc(m.photo)}" alt="">` : esc(m.emoji);
    return `<button class="mcard ${UI.sel === m.id ? 'on' : ''}" data-sel="${m.id}" style="--c:${colorOf(m)}">
      ${ringX(pct, colorOf(m), 62, inner)}
      <b>${esc(m.name)}</b>
      <span class="mpc">${pass ? '😴' : !r.a ? '—' : pct + '%'}</span>
      <span class="sub">${pass ? 'resting' : r.pf ? 'done 💯' : r.a ? r.e + '/' + r.a : 'free'}</span>
      <span class="sub">🔥${t.streak || 0}</span></button>`;
  }).join('')}</div>`;
  // ---- selected member's habits ----
  const m = mem(UI.sel), { r } = statOf(m);
  const d = S.day[m.id], req = V.ev.roster[m.id] || [], opt = V.ev.opt[m.id] || [];
  const t = S.summary.tot[m.id] || {}, lv = lvOf(m.id);
  const myCheer = (S.day[me]?.cheers || {})[m.id];
  h += `<div class="card mem" style="--c:${colorOf(m)}"><div class="mem-h" style="cursor:default">${avatar(m)}<span class="tt"><b>${esc(m.name)}${m.id === me ? ' <span class="sub">(you)</span>' : ''}</b><span class="sub" style="display:block">${esc(lv.title)} · 🔥 ${t.streak || 0} · 🎟️ ${S.summary.tot[m.id]?.passes ?? 1}${rwStr(t)}</span>${m.motto ? `<span class="motto">“${esc(m.motto)}”</span>` : ''}</span></div><div class="mem-b">${badgeRow(m.id)}`;
  const list = [...req, ...opt];
  if (d.pass) h += `<div class="sub" style="padding:8px 4px">😴 ${m.id === me ? 'You’re' : esc(m.name) + ' is'} on a rest pass today.</div>`;
  else if (!list.length) h += `<div class="sub" style="padding:8px 4px">Nothing assigned today.</div>`;
  for (const id of list) {
    const hb = hab(id); if (!hb) continue;
    const isDone = !!d.done[id];
    const isReq = req.includes(id);
    const q = V.ev.info[m.id]?.[id];
    const wk = q ? ` · ${Math.min(q.before + (isDone ? 1 : 0), q.n)}/${q.n} this week${isReq ? '' : ' (optional today)'}` : '';
    h += `<div class="mrow ${isDone ? 'done' : ''}"><span class="st">${isDone ? '✅' : isReq ? '⬜' : '➖'}</span><span class="nm">${esc(hb.emoji)} ${esc(hb.title)}<small>${hb.scope === 'squad' ? 'Squad goal' : 'Own habit'}${wk}</small></span></div>`;
  }
  if (m.id !== me) {
    h += `<div class="acts">${['🔥', '👏', '💪', '🫶'].map((e) => `<button class="cheer ${myCheer === e ? 'on' : ''}" data-cheer="${m.id}|${e}">${e}</button>`).join('')}<span class="grow"></span><button class="btn sm sec2" data-award="${m.id}">🏅 Award</button>${pending(m.id) > 0 ? `<button class="btn sm sec2" data-nudge="${m.id}">👋 Nudge</button>` : ''}</div>`;
  }
  h += `</div></div>`;
  return h;
}

const fmtShort = (ymd) => new Date(ymd + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const weekLabel = () => { const ws = L.weekStart(S.today); return `Mon ${fmtShort(ws)} – Sun ${fmtShort(L.addDays(ws, 6))}`; };
function ringX(pct, col, size, inner) {
  const R = 26, C = 2 * Math.PI * R;
  return `<div class="ringw" style="width:${size}px;height:${size}px;--c:${col}"><svg viewBox="0 0 60 60"><circle cx="30" cy="30" r="${R}" class="dn-bg"/>${pct > 0 ? `<circle cx="30" cy="30" r="${R}" class="dn-fg" stroke-dasharray="${(C * Math.min(100, pct) / 100).toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 30 30)"/>` : ''}</svg><span class="rin">${inner}</span></div>`;
}
const todayOf = (m) => { const r = V.ev.res[m.id] || { a: 0, e: 0, pf: 0 }, pass = S.day[m.id].pass; return { r, pass, pct: pass || !r.a ? 0 : Math.round((r.e / r.a) * 100) }; };
function weekModel(m) {
  const ws = L.weekStart(S.today), idx = L.weekIdx(S.today);
  let E = 0, A = 0, n = 0; const cum = [];
  for (let i = 0; i <= idx; i++) {
    const d = L.addDays(ws, i), rc = d === S.today ? V.ev.res[m.id] : S.summary.days[d]?.m?.[m.id];
    if (d >= m.joined && rc && !rc.p) { A += rc.a; E += rc.e; if (rc.a) n++; }
    cum.push(E);
  }
  const left = 6 - idx, avgA = n ? A / n : (V.ev.res[m.id]?.a || 5), total = Math.max(1, A + avgA * left);
  const pct = A ? E / A : 0;
  const proj = Math.min(1, (E + pct * avgA * left) / total);
  const w = L.weekEval(S.summary, m.id, m.joined, S.today, V.ev.res[m.id]);
  return { cum, E, A, total, left, avgA, pct: Math.round(pct * 100), proj, w, idx };
}
const TH = [['s', 75], ['b', 50], ['k', 25]];
function paceText(x) {
  const projPct = Math.round(x.proj * 100), cur = x.w.tier;
  const perfectable = x.w.missed === 0;
  const projTier = perfectable && projPct >= 99 ? 'g' : (TH.find(([, v]) => projPct >= v) || [])[0] || null;
  const next = TH.slice().reverse().find(([, v]) => projPct < v && x.pct < v) || (projTier === 'g' ? null : (perfectable && projTier === 's' ? ['g', 100] : null));
  let t = projTier ? `On pace for ${L.TIERS[projTier].e} <b>${L.TIERS[projTier].n}</b>` : 'Not on a reward pace yet';
  const tgt = TH.slice().reverse().find(([, v]) => x.pct < v && projPct < v);
  if (tgt) {
    const need = Math.max(1, Math.ceil((tgt[1] / 100) * x.total - x.E));
    t += x.left > 0 ? ` · <b>${need} more habit${need === 1 ? '' : 's'}</b> (~${Math.max(1, Math.ceil(need / (x.left + 0.5)))}/day) for ${L.TIERS[tgt[0]].e}` : ` · <b>${need}</b> more tonight for ${L.TIERS[tgt[0]].e}`;
  } else if (projTier === 'g') t += ' · keep every day perfect';
  else if (cur === null && x.A === 0) t = 'Week just started — tick your first habit';
  return t;
}
function weekChart(models) {
  const W = 340, H = 210, L0 = 8, R0 = 32, T0 = 14, B0 = 26, pw = W - L0 - R0, ph = H - T0 - B0;
  const X = (i) => L0 + (pw * i) / 6, Y = (v) => T0 + ph * (1 - Math.max(0, Math.min(1, v)));
  let g = '';
  for (const [k, v] of [['g', 1], ['s', 0.75], ['b', 0.5], ['k', 0.25]]) g += `<line x1="${L0}" x2="${W - R0}" y1="${Y(v)}" y2="${Y(v)}" class="gl"/><text x="${W - R0 + 6}" y="${Y(v) + 5}" class="gt">${L.TIERS[k].e}</text>`;
  const idx = models[0].idx;
  ['M', 'T', 'W', 'T', 'F', 'S', 'S'].forEach((d, i) => { g += `<text x="${X(i)}" y="${H - 8}" text-anchor="middle" class="gd ${i === idx ? 'now' : ''}">${d}</text>`; });
  for (const x of models) {
    const col = colorOf(x.m), pts = x.cum.map((c, i) => `${X(i).toFixed(1)},${Y(c / x.total).toFixed(1)}`);
    g += `<polyline points="${pts.join(' ')}" fill="none" stroke="${col}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`;
    if (idx < 6) g += `<line x1="${X(idx).toFixed(1)}" y1="${Y(x.cum[idx] / x.total).toFixed(1)}" x2="${X(6).toFixed(1)}" y2="${Y(x.proj).toFixed(1)}" stroke="${col}" stroke-width="2.5" stroke-dasharray="2 6" stroke-linecap="round" opacity=".75"/><circle cx="${X(6).toFixed(1)}" cy="${Y(x.proj).toFixed(1)}" r="4" fill="${col}" opacity=".75"/>`;
  }
  for (const x of models) g += `<circle cx="${X(idx).toFixed(1)}" cy="${Y(x.cum[idx] / x.total).toFixed(1)}" r="12" fill="${colorOf(x.m)}" fill-opacity=".25" stroke="${colorOf(x.m)}" stroke-width="2.5"/><text x="${X(idx).toFixed(1)}" y="${(Y(x.cum[idx] / x.total) + 5).toFixed(1)}" text-anchor="middle" font-size="14">${x.m.photo ? '' : esc(x.m.emoji)}</text>`;
  return `<svg viewBox="0 0 ${W} ${H}" class="wchart" role="img" aria-label="Weekly progress chart">${g}</svg>`;
}
function tabBoard() {
  const me = S.me, sq = S.summary.squad;
  const rows = S.members.map((m) => ({ m, pts: UI.lb === 'week' ? weekPts(m.id) : totXp(m.id), t: S.summary.tot[m.id] || {}, badges: Object.keys(S.summary.badges[m.id] || {}) }))
    .sort((a, b) => b.pts - a.pts);
  const sqNow = sq.streak + (V.ev.sp ? 1 : 0);
  // ---- today hero ----
  const td = S.members.map((m) => ({ m, ...todayOf(m) }));
  const act = td.filter((x) => !x.pass && x.r.a > 0);
  const sumE = act.reduce((a, x) => a + x.r.e, 0), sumA = act.reduce((a, x) => a + x.r.a, 0), sqPct = sumA ? Math.round((sumE / sumA) * 100) : 0;
  const perfectN = act.filter((x) => x.r.pf).length;
  const mineT = td.find((x) => x.m.id === me), leftN = mineT && !mineT.pass ? mineT.r.a - mineT.r.e : 0;
  const sorted = td.slice().sort((a, b) => b.pct - a.pct || b.r.e - a.r.e);
  const lead = sorted[0];
  const msg = V.ev.sp ? '🎉 Squad perfect day — everyone gets +' + L.PTS.squad
    : !sumE ? 'Fresh day — be the first to tick one off 💪'
    : mineT?.r.pf ? `You’re done! Cheer on ${esc(act.filter((x) => !x.r.pf && x.m.id !== me).map((x) => x.m.name).join(', ') || 'the squad')} 👏`
    : leftN > 0 ? `${leftN} habit${leftN === 1 ? '' : 's'} left for your perfect day${lead && lead.m.id !== me && lead.pct > 0 ? ` · ${esc(lead.m.name)} leads at ${lead.pct}%` : ''}` : 'Keep going!';
  let h = `<div class="card hero2"><div class="hero-t">${ringX(sqPct, 'var(--ac)', 84, `<b>${sqPct}<small>%</small></b>`)}<div class="grow"><div class="sec2t">Squad today</div><div class="big2">${sumE}<span class="sub"> of ${sumA} habits</span></div><div class="sub">${perfectN} of ${act.length || S.members.length} perfect so far</div></div></div>
    <div class="hmsg">${msg}</div>
    <div class="tl">${sorted.map((x, i) => `<div class="tlr"><span class="rk">${i === 0 && x.pct > 0 ? '👑' : i + 1}</span>${avatar(x.m, 'sm')}<span class="tlb"><span class="tln"><b>${esc(x.m.name)}${x.m.id === me ? ' (you)' : ''}</b><span class="sub">${x.pass ? '😴 resting' : !x.r.a ? 'nothing due' : x.r.pf ? '💯 perfect' : `${x.r.e}/${x.r.a}`}</span></span><span class="trk"><i style="width:${x.pct}%;background:${colorOf(x.m)}"></i></span></span><span class="pc">${x.pass ? '—' : x.pct + '%'}</span></div>`).join('')}</div></div>`;
  // ---- week race ----
  const models = S.members.map((m) => ({ m, ...weekModel(m) }));
  h += `<div class="sec"><span>📈 This week’s race</span></div><div class="card"><div class="sub" style="margin-bottom:6px">${weekLabel()} · day ${models[0].idx + 1} of 7</div>
    ${weekChart(models)}
    <div class="legend">${models.map((x) => `<span><i style="background:${colorOf(x.m)}"></i>${esc(x.m.name)}</span>`).join('')}<span class="sub">┄ projection</span></div>
    <div class="paces">${models.slice().sort((a, b) => b.proj - a.proj).map((x) => `<div class="pace">${avatar(x.m, 'sm')}<div class="grow"><b>${esc(x.m.name)}${x.m.id === me ? ' (you)' : ''}</b> <span class="sub">${x.A ? x.pct + '% so far' : 'just started'}${x.w.tier ? ' · ' + L.TIERS[x.w.tier].e + ' now' : ''}</span><div class="ptx">${paceText(x)}</div></div></div>`).join('')}</div></div>`;
  h += `<div class="sec"><span>⭐ Points</span></div><div class="tabs2"><button data-lb="week" class="${UI.lb === 'week' ? 'on' : ''}">This week</button><button data-lb="all" class="${UI.lb === 'all' ? 'on' : ''}">All time</button></div>
    <div class="card" style="padding:6px 16px">${rows.map((x, i) => `<div class="lb"><span class="rk">${i === 0 && x.pts > 0 ? '👑' : i + 1}</span>${avatar(x.m, 'sm')}<span class="tt"><b>${esc(x.m.name)}${x.m.id === me ? ' (you)' : ''}</b><span class="sub">${esc(lvOf(x.m.id).title)} · 🔥 ${x.t.streak || 0}${rwStr(x.t)} · 🎟️ ${passes(x.m.id)}${x.badges.length ? ' · ' + x.badges.map((b) => L.BADGES[b]?.e || '').join('') : ''}</span></span><span class="pts">${x.pts}</span></div>`).join('')}</div>`;

  const weeks = Object.keys(S.summary.weeks || {}).sort().reverse();
  if (weeks[0]) {
    const last = S.summary.weeks[weeks[0]];
    const got = S.members.filter((m) => last[m.id]).sort((x, y) => L.TIER_ORDER.indexOf(last[x.id].t) - L.TIER_ORDER.indexOf(last[y.id].t));
    h += `<div class="card"><b>Last week’s rewards</b> <span class="sub">week ending ${fmtDate(weeks[0])}</span><div class="rwl">${got.map((m) => `<div class="rwr">${avatar(m, 'sm')}<span class="grow"><b>${esc(m.name)}</b> <span class="sub">${last[m.id].pct}% done</span></span><span class="rwt">${L.TIERS[last[m.id].t].e} <small>${L.TIERS[last[m.id].t].n}</small></span></div>`).join('') || '<div class="sub">Nobody earned a reward — this week can be different.</div>'}</div></div>`;
  }

  const days = Array.from({ length: 7 }, (_, i) => L.addDays(S.today, i - 6));
  const cell = (id, d) => {
    const rc = d === S.today ? V.ev.res[id] : S.summary.days[d]?.m?.[id];
    if (!rc) return ['', ''];
    if (rc.pf) return ['pf', '✓'];
    if (rc.p) return ['pass', '😴'];
    if (!rc.a) return ['', '·'];
    if (d === S.today) return [rc.e > 0 ? 'part' : '', rc.e + '/' + rc.a];
    return [rc.e > 0 ? 'part' : 'miss', rc.e + '/' + rc.a];
  };
  h += `<div class="sec"><span>Last 7 days</span></div><div class="card"><div class="heat"><span></span>${days.map((d) => `<span class="d">${L.DOW[L.dowOf(d)][0]}</span>`).join('')}
    ${S.members.map((m) => `<span>${esc(m.name.slice(0, 8))}</span>${days.map((d) => { const [c, t] = cell(m.id, d); return `<span class="c ${c}">${t}</span>`; }).join('')}`).join('')}
    <span>Squad</span>${days.map((d) => { const sp = d === S.today ? V.ev.sp : S.summary.days[d]?.sp; return `<span class="c ${sp ? 'pf' : ''}">${sp ? '🔥' : ''}</span>`; }).join('')}</div></div>`;
  const yd = S.summary.days[L.addDays(S.today, -1)];
  if (yd) {
    const rs = Object.entries(yd.m).filter(([, r]) => r.a > 0 || r.p);
    const missed = rs.filter(([, r]) => !r.pf && !r.p).map(([i]) => mem(i)?.name).filter(Boolean);
    h += `<div class="card"><b>Yesterday’s close</b><div class="sub">${yd.sp ? '🎉 Squad perfect day!' : `${rs.filter(([, r]) => r.pf).length}/${rs.length} perfect.`} ${missed.length ? 'Missed: ' + esc(missed.join(', ')) + '.' : ''}</div></div>`;
  }
  h += `<div class="card recs"><span>🔥 Squad streak <b>${sqNow}</b></span><span>🏅 Best <b>${Math.max(sq.best, sqNow)}</b></span><span>🎉 Squad perfect days <b>${sq.perfect + (V.ev.sp ? 1 : 0)}</b></span></div>`;
  h += `<div class="sec"><span>🏅 Your badges</span></div>${badgeGrid(me)}`;
  return h;
}

function tabHabits() {
  const me = S.me, isAdmin = mem(me).admin;
  const live = S.habits.filter((x) => !x.archived);
  const squad = live.filter((x) => x.scope === 'squad');
  const mine = live.filter((x) => x.scope !== 'squad' && x.owner === me);
  const others = live.filter((x) => x.scope !== 'squad' && x.owner !== me);
  const item = (x) => {
    const o = x.scope === 'squad' ? null : mem(x.owner);
    const editable = x.scope === 'squad' ? isAdmin : x.owner === me;
    return `<button class="hab" data-edit="${x.id}"><span class="em">${esc(x.emoji)}</span><span class="tt"><b>${esc(x.title)}</b><small>${esc(kindLabel(x))}</small></span>${o ? avatar(o, 'sm') : '<span class="chip">Everyone</span>'}${editable ? '' : '<span class="sub">🔒</span>'}</button>`;
  };
  let h = `<div class="sec"><span>👥 Squad goals</span></div>${squad.length ? squad.map(item).join('') : '<div class="sub">None yet</div>'}`;
  h += `<div class="sec"><span>⭐ Your own habits</span></div>${mine.length ? mine.map(item).join('') : '<div class="sub">Tap ＋ New habit to add one</div>'}`;
  if (others.length) h += `<div class="sec"><span>👀 Teammates’ habits</span></div>${others.map(item).join('')}`;
  return h;
}

// ---------- live clock ----------
function tick() {
  const el = $('#cd');
  if (!el || !S) return;
  const ms = L.msLeftInDay(new Date(nowMs()), S.squad.tz);
  const h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000);
  el.textContent = `Day closes in ${h}h ${String(m).padStart(2, '0')}m`;
  if (ms < 1000) refresh(true);
}
setInterval(tick, 20000);

// ---------- sheets ----------
let lockY = null;
function lockScroll() { if (lockY !== null) return; lockY = window.scrollY; const b = document.body.style; b.position = 'fixed'; b.top = -lockY + 'px'; b.left = b.right = '0'; }
function unlockScroll() { if (lockY === null) return; const y = lockY; lockY = null; const b = document.body.style; b.position = b.top = b.left = b.right = ''; window.scrollTo(0, y); }
function openSheet(html, onMount) {
  closeSheet();
  // Pinning the body (lockScroll) while the keyboard is up leaves iPhone's bottom bar stranded mid-screen,
  // so sheets that can open the keyboard only hide the page's overflow.
  if (/<(input|textarea)/.test(html)) document.documentElement.classList.add('noscroll'); else lockScroll();
  document.body.classList.add('nonav');
  const d = document.createElement('div');
  d.className = 'scrim';
  d.innerHTML = `<div class="sheet">${html}</div>`;
  d.addEventListener('click', (e) => { if (e.target === d) closeSheet(); });
  document.body.appendChild(d);
  UI.sheet = d;
  onMount && onMount(d.firstElementChild);
}
// The nav bar stays hidden until the phone keyboard has finished closing, so it doesn't ride down with it.
function showNav() {
  const vv = window.visualViewport;
  let t, cap;
  const done = () => {
    clearTimeout(t); clearTimeout(cap); vv?.removeEventListener('resize', wait);
    if (UI.sheet) return;
    // iPhone only re-places fixed bars after a real scroll, so make room, move 1px and move back
    const y = window.scrollY, b = document.body;
    b.style.minHeight = window.innerHeight + y + 2 + 'px';
    window.scrollTo(0, y + 1);
    requestAnimationFrame(() => { window.scrollTo(0, y); b.style.minHeight = ''; b.classList.remove('nonav'); });
  };
  const wait = () => { clearTimeout(t); t = setTimeout(done, 250); };
  vv?.addEventListener('resize', wait);
  cap = setTimeout(done, 800);
  wait();
}
function closeSheet() {
  const d = UI.sheet, f = document.activeElement;
  // any sheet with a text box may have had the keyboard up (tapping ✕ moves focus before we get here)
  const typing = !!d?.querySelector('input, textarea');
  if (typing && f && d.contains(f)) f.blur();
  if (d) { d.remove(); UI.sheet = null; }
  document.documentElement.classList.remove('noscroll');
  unlockScroll();
  if (typing) showNav(); else if (d) document.body.classList.remove('nonav');
}
function openFull(html) {
  document.querySelectorAll('.full').forEach((x) => x.remove());
  const d = document.createElement('div');
  d.className = 'full';
  d.innerHTML = html;
  document.body.appendChild(d);
  return d;
}
const closeFull = () => document.querySelectorAll('.full').forEach((x) => x.remove());

function habitSheet(id) {
  const x = id ? hab(id) : { title: '', emoji: '✅', kind: 'daily', perWeek: 3, due: '', scope: 'personal' };
  const isAdmin = mem(S.me).admin;
  const canEdit = !id || (x.scope === 'squad' ? isAdmin : x.owner === S.me);
  const st = { ...x, due: x.due || '' };
  const draw = (el) => {
    if (!canEdit) {
      el.innerHTML = `<h3>${esc(x.emoji)} ${esc(x.title)}</h3><p class="sub">${esc(kindLabel(x))}<br>${x.scope === 'squad' ? 'A squad goal. Only the admin can change it.' : 'Owned by ' + esc(mem(x.owner)?.name || 'a teammate') + '. Only they can change it.'}</p><button class="btn sec2 block" id="h-close">Close</button>`;
      el.onclick = (e) => { if (e.target.id === 'h-close') closeSheet(); };
      return;
    }
    el.innerHTML = `<h3>${id ? 'Edit habit' : 'New habit'}</h3>
      <div class="fld"><label>What</label><input class="in" id="h-title" maxlength="60" placeholder="e.g. Hair care" value="${esc(st.title)}"></div>
      <div class="fld"><label>Icon</label><div class="emo">${HABIT_EMOJIS.map((e) => `<button type="button" data-e="${e}" class="${st.emoji === e ? 'on' : ''}">${e}</button>`).join('')}</div></div>
      <div class="fld"><label>How often</label><div class="pick"><button data-k="daily" class="${st.kind === 'daily' ? 'on' : ''}">🔁 Every day</button><button data-k="weekly" class="${st.kind === 'weekly' ? 'on' : ''}">🎯 X times a week</button><button data-k="once" class="${st.kind === 'once' ? 'on' : ''}">⚔️ One-time quest</button></div></div>
      ${st.kind === 'weekly' ? `<div class="fld"><label>Times per week</label><div class="pick">${[1, 2, 3, 4, 5, 6, 7].map((n) => `<button data-n="${n}" class="${st.perWeek === n ? 'on' : ''}">${n}</button>`).join('')}</div></div>` : ''}
      ${st.kind === 'once' ? `<div class="fld"><label>Deadline (optional)</label><input class="in" id="h-due" type="date" value="${esc(st.due)}"></div>` : ''}
      ${!id && isAdmin ? `<div class="fld"><label>Who</label><div class="pick"><button data-sc="personal" class="${st.scope !== 'squad' ? 'on' : ''}">⭐ Just me</button><button data-sc="squad" class="${st.scope === 'squad' ? 'on' : ''}">👥 Squad goal (everyone)</button></div></div>` : ''}
      <div class="err" id="h-err"></div>
      <div class="row"><button class="btn grow" id="h-save">Save</button>${id ? '<button class="btn sec2" id="h-arch">Archive</button>' : ''}</div>`;
    el.onclick = (e) => {
      const b = e.target.closest('button'); if (!b) return;
      st.title = $('#h-title', el)?.value ?? st.title;
      if ($('#h-due', el)) st.due = $('#h-due', el).value;
      if (b.dataset.e) st.emoji = b.dataset.e;
      else if (b.dataset.k) st.kind = b.dataset.k;
      else if (b.dataset.n) st.perWeek = +b.dataset.n;
      else if (b.dataset.sc) st.scope = b.dataset.sc;
      else if (b.id === 'h-save') {
        post({ action: 'habit.save', habit: { ...st, id } }).then(async () => { closeSheet(); await refresh(true); toast('Saved'); }).catch((er) => { $('#h-err', el).textContent = er.message; });
        return;
      } else if (b.id === 'h-arch') {
        if (confirm('Archive this habit? It disappears from today.')) post({ action: 'habit.archive', id }).then(async () => { closeSheet(); await refresh(true); }).catch((er) => toast(er.message));
        return;
      } else return;
      draw(el);
    };
  };
  openSheet('', draw);
}

// ---------- persona (theme, avatar, photo, motto) ----------
function resizePhoto(file) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas'); c.width = c.height = 96;
      const g = c.getContext('2d'), s = Math.min(img.width, img.height);
      g.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, 96, 96);
      let q = 0.7, out = c.toDataURL('image/jpeg', q);
      while (out.length > 9000 && q > 0.3) { q -= 0.1; out = c.toDataURL('image/jpeg', q); }
      URL.revokeObjectURL(img.src); res(out);
    };
    img.onerror = rej;
    img.src = URL.createObjectURL(file);
  });
}
function personaScreen({ first }) {
  const me = mem(S.me);
  const st = { name: me.name, theme: me.theme || 'classic', emoji: me.emoji, color: me.color || '#b7f542', motto: me.motto || '', photo: me.photo || null };
  const el = openFull('');
  const prevTheme = () => { const t = themeOf({ theme: st.theme, color: st.color }); const r = document.documentElement.style; for (const [k, v] of Object.entries({ bg: t.bg, s1: t.s1, s2: t.s2, s3: t.s3, line: t.line, ac: t.ac, on: t.on })) r.setProperty('--' + k, v); };
  const draw = () => {
    const th = THEMES[st.theme], pm = { ...st, id: 'x' };
    prevTheme();
    el.style.overflow = 'auto';
    el.innerHTML = `<div style="flex:1"><h2 style="font-size:26px;margin-bottom:4px">${first ? 'Make it yours' : 'Your persona'}</h2><div style="margin-bottom:14px"></div>
      <div class="persona"><label class="dpick" for="p-photo" aria-label="Choose a photo from your gallery">${avatar(pm)}<i>📷</i></label><div><b>${esc(st.name || 'You')}</b><small>${esc(L.levelOf(40, th.titles).title)} · ${esc(th.n)}</small>${st.motto ? `<small style="display:block;font-style:italic">“${esc(st.motto)}”</small>` : ''}</div></div>
      <div class="fld"><label>Theme</label><div class="themes">${Object.entries(THEMES).map(([k, t]) => `<button class="theme ${st.theme === k ? 'on' : ''}" data-th="${k}" style="--t-bg:${t.s1};--t-ac:${k === 'custom' ? st.color : t.ac}"><span class="sw">${t.e}</span><b>${t.n}</b></button>`).join('')}</div></div>
      ${st.theme === 'custom' ? `<div class="fld"><label>Your colour</label><input type="color" id="p-color" value="${esc(st.color)}" style="width:100%;height:46px;border-radius:12px;border:1px solid var(--line);background:var(--s2)"></div>` : ''}
      <div class="fld"><label>Avatar</label><div class="emo wide">${th.av.map((e) => `<button type="button" data-av="${e}" class="${!st.photo && st.emoji === e ? 'on' : ''}">${e}</button>`).join('')}</div>
        <div class="row" style="margin-top:10px"><input class="in" id="p-emoji" maxlength="4" placeholder="…or type any emoji" style="flex:1"></div><div class="row" style="margin-top:10px"><label class="btn sec2 grow" for="p-photo" style="cursor:pointer;text-align:center">🖼️ ${st.photo ? 'Change photo' : 'Choose from gallery'}</label>${st.photo ? '<button class="btn sec2" data-nophoto>Remove</button>' : ''}</div><input type="file" id="p-photo" class="vh" accept="image/*"></div>
      <div class="fld"><label>Display name</label><input class="in" id="p-name" maxlength="20" value="${esc(st.name)}"></div>
      <div class="fld"><label>Your motto (optional)</label><input class="in" id="p-motto" maxlength="60" placeholder="Why you’re doing this" value="${esc(st.motto)}"></div></div>
      <div class="err" id="p-err"></div><button class="btn block" id="p-save">${first ? 'Looks good →' : 'Save'}</button>${first ? '' : '<button class="link" id="p-cancel" style="margin:12px auto 0;display:block">Cancel</button>'}`;
  };
  const sync = () => { st.name = $('#p-name', el)?.value ?? st.name; st.motto = $('#p-motto', el)?.value ?? st.motto; };
  el.addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    sync();
    if (b.dataset.th) { st.theme = b.dataset.th; if (!st.photo) st.emoji = THEMES[st.theme].av[0]; if (st.theme === 'custom' && !/^#/.test(st.color)) st.color = '#b7f542'; }
    else if (b.dataset.av) { st.emoji = b.dataset.av; st.photo = null; }
    else if (b.dataset.nophoto !== undefined) st.photo = null;
    else if (b.id === 'p-cancel') { closeFull(); applyTheme(); return; }
    else if (b.id === 'p-save') {
      const typed = $('#p-emoji', el).value.trim(); if (typed) { st.emoji = typed; st.photo = null; }
      b.disabled = true;
      try {
        await post({ action: 'profile.save', name: st.name, theme: st.theme, emoji: st.emoji, color: st.theme === 'custom' ? st.color : null, motto: st.motto, photo: st.photo });
        closeFull(); await refresh(true); if (first) tour(); else toast('Persona saved');
      } catch (er) { $('#p-err', el).textContent = er.message; b.disabled = false; }
      return;
    } else return;
    draw();
  });
  el.addEventListener('input', (e) => { if (e.target.id === 'p-color') { st.color = e.target.value; prevTheme(); } });
  el.addEventListener('change', async (e) => {
    if (e.target.id === 'p-photo') UI.picking = 0;
    if (e.target.id === 'p-photo' && e.target.files[0]) { sync(); try { st.photo = await resizePhoto(e.target.files[0]); draw(); } catch { toast('Couldn’t read that photo'); } }
  });
  draw();
}

// ---------- first-run tour ----------
function firstRun() { UI.flow = true; personaScreen({ first: true }); }
function tour() {
  UI.flow = true;
  const me = mem(S.me);
  const slides = [
    { e: '🤝', h: 'Habits, with witnesses', p: 'Every day you and your squad check off your habits. <b>Everyone can see everyone</b> — that’s the point. You’re each other’s accountability partners.' },
    { e: '👥', h: 'Squad goals + your own', p: '<b>Squad goals</b> are the same for everyone (strength training, walking, protein, fibre, idle time…). On top of that, <b>any habit you add is yours</b> — your commitment, visible to the squad.', ex: '💪 Strength · 🚶 Walk · 🥩 Protein … (squad)<br>💇 Hair care · 🏊 Swim sign-up … (just you)' },
    { e: '🎯', h: 'Not too rigid', p: 'Some habits are <b>“4× a week”</b>, not daily. Do them on any days you like — one only becomes <b>due</b> when skipping would make your weekly target impossible.', ex: '🏋️ Strength 4×/week: gym Mon–Wed? Thursday is now free.' },
    { e: '🔥', h: 'XP, streaks & levels', p: '+10 per habit, a bonus for a <b>perfect day</b>, and a growing streak. When the <b>whole squad</b> is perfect, everyone gets +10 and the squad streak grows. Your level titles match your persona.' },
    { e: '🏆', h: 'Every week earns a reward', p: 'A week runs <b>Monday to Sunday</b> and resets every Monday. Nobody gets left out. At the end of each week you get the <b>best tier you qualify for</b>, shown to the whole squad:', ex: '🥇 <b>Perfect Week</b> — no missed days (+50 XP, +1 rest pass)<br>🥈 <b>Strong Week</b> — 75%+ of habits done<br>🥉 <b>Solid Week</b> — 50%+, or 2 habits done every day<br>⭐ <b>Spark</b> — 1 perfect day, or 1 habit done every single day' },
    { e: '🎟️', h: 'Rest passes', p: 'Life happens. You get <b>1 rest pass every Monday</b>, and perfect weeks earn extras. Unused ones <b>carry over</b> (max 4). Use one when you’re sick or travelling: the day is excused and <b>your streak is safe</b>.' },
    { e: '🌙', h: 'The day closes at midnight', p: 'You’ll get an <b>evening reminder</b> to finish up and review your squad, and a recap after the day closes. Turn reminders on in ⚙️ (on iPhone: Share → Add to Home Screen first).' + (me.admin ? '<br><br>👑 You’re the <b>squad admin</b>: you manage squad goals and can reset teammates’ passwords.' : '') },
  ];
  let i = 0;
  const el = openFull('');
  const draw = () => {
    const s = slides[i], last = i === slides.length - 1;
    el.innerHTML = `<div class="slide"><div class="big-e">${s.e}</div><h2>${s.h}</h2><p>${s.p}</p>${s.ex ? `<div class="ex">${s.ex}</div>` : ''}</div>
      <div class="dots">${slides.map((_, k) => `<i class="${k === i ? 'on' : ''}"></i>`).join('')}</div>
      <div class="row">${i ? '<button class="btn sec2" data-t="back">Back</button>' : '<button class="btn sec2" data-t="skip">Skip</button>'}<button class="btn grow" data-t="next">${last ? 'Let’s go 🔥' : 'Next'}</button></div>`;
  };
  el.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-t]')?.dataset.t; if (!t) return;
    if (t === 'back') i--; else if (t === 'next' && i < slides.length - 1) i++;
    else { closeFull(); UI.flow = false; if (!me.tut) { try { await post({ action: 'tut.done' }); } catch {} } await refresh(true); return; }
    draw();
  });
  draw();
}

// ---------- settings ----------
function tabSettings() {
  const me = mem(S.me);
  const pushState = UI.push === null ? 'Checking…' : UI.push ? 'On for this device ✅' : 'Off';
  const others = S.members.filter((m) => m.id !== me.id);
  const mine = S.habits.filter((h) => !h.archived && (h.scope === 'squad' || h.owner === me.id)).length;
  const card = (title, body, k) => `<div class="card sett" data-k="set-${k}">${title ? `<h4>${title}</h4>` : ''}${body}</div>`;
  let h = card('', `<div class="persona">${avatar(me)}<div><b>${esc(me.name)}</b><small>@${esc(me.username)} · ${esc(themeOf(me).n)}${me.admin ? ' · 👑 admin' : ''}</small></div></div>
    <div class="row"><button class="btn sm grow" id="s-persona">🎨 Edit persona</button><button class="btn sec2 sm" id="s-tour">❓ How it works</button></div>`, 'me');
  h += `<button class="card sett navrow" data-k="set-habits" data-tab="habits"><span class="em">📋</span><span class="grow"><b>Habits</b><small>${mine} squad and personal habits</small></span><span class="go">›</span></button>`;
  h += card('🔔 Reminders', `<div class="sub">${pushState}</div><div class="row">${UI.push ? '<button class="btn sec2 sm" id="s-test">Send test</button><button class="btn sec2 sm" id="s-off">Turn off</button>' : '<button class="btn sm" id="s-on">Turn on reminders</button>'}</div>`, 'push');
  h += card('🤝 Invite a friend', '<div class="row"><button class="btn sec2 sm" id="s-inv">Share the link</button></div>', 'inv');
  h += card('🔑 Change password', '<input class="in" id="s-old" type="password" placeholder="Current password" autocomplete="current-password"><input class="in" id="s-new" type="password" placeholder="New password (6+)" autocomplete="new-password"><div class="row"><button class="btn sec2 sm" id="s-pw">Update password</button></div>', 'pw');
  if (me.admin) {
    h += card('👑 Squad', `<div class="row"><input class="in" id="s-sq" maxlength="30" value="${esc(S.squad.name)}"><button class="btn sec2 sm" id="s-sqsave">Rename</button></div>
      <div class="row"><span class="sub grow">${S.squad.locked ? '🔒 Sign-ups are closed' : '🔓 Anyone with the link can sign up'}</span><button class="btn sec2 sm" id="s-lock">${S.squad.locked ? 'Open sign-ups' : 'Close sign-ups'}</button></div>`, 'sq');
    if (others.length) h += card('👑 Members', others.map((o) => `<div class="memrow">${avatar(o, 'sm')}<span class="grow"><b>${esc(o.name)}</b><small>@${esc(o.username)}</small></span></div>
      <div class="row memacts"><label class="btn sec2 sm" for="s-ph-${o.id}">📷 Photo</label><input id="s-ph-${o.id}" class="vh" type="file" accept="image/*" data-photo="${o.id}"><button class="btn sec2 sm" data-reset="${o.id}">Reset password</button><button class="btn sec2 sm danger" data-remove="${o.id}">Remove</button></div>`).join(''), 'mem');
  }
  return h + '<button class="btn sec2 block" data-k="set-out" id="s-out">Log out</button>';
}
function settingsAct(b) {
  const err = (er) => toast(er.message);
  const done = (msg) => async () => { await refresh(true); toast(msg()); };
  if (b.id === 's-persona') personaScreen({ first: false });
  else if (b.id === 's-tour') tour();
  else if (b.id === 's-out') signOut();
  else if (b.id === 's-on') enablePush().then(render).catch(err);
  else if (b.id === 's-off') disablePush().then(render).catch(err);
  else if (b.id === 's-test') post({ action: 'push.test' }).then((r) => toast(r.push ? 'Test sent' : 'Push is not configured on the server')).catch(err);
  else if (b.id === 's-inv') shareText(`Join our squad "${S.squad.name}" on Streak Squad 🔥 — we keep each other honest on our habits. Open the link and sign up:`);
  else if (b.id === 's-sqsave') post({ action: 'squad.update', name: $('#s-sq').value }).then(done(() => 'Renamed')).catch(err);
  else if (b.id === 's-lock') post({ action: 'squad.update', locked: !S.squad.locked }).then(done(() => (S.squad.locked ? 'Sign-ups closed 🔒' : 'Sign-ups open 🔓'))).catch(err);
  else if (b.id === 's-pw') post({ action: 'pw.change', old: $('#s-old').value, password: $('#s-new').value }).then(() => { $('#s-old').value = $('#s-new').value = ''; toast('Password updated'); }).catch(err);
  else if (b.dataset.remove) {
    const o = mem(b.dataset.remove);
    if (confirm(`Remove ${o.name} (@${o.username}) from the squad? Their account is deleted and this can't be undone.`)) post({ action: 'admin.remove', memberId: o.id }).then(done(() => o.name + ' removed')).catch(err);
  } else if (b.dataset.reset) {
    const o = mem(b.dataset.reset);
    if (confirm(`Reset ${o.name}'s password? They’ll be logged out everywhere.`)) post({ action: 'admin.reset', memberId: o.id }).then((r) => openSheet(`<h3>Temporary password</h3><p class="sub">Send this to ${esc(o.name)}. They can log in with username <b>@${esc(o.username)}</b> and change it in Settings.</p><div class="big" style="text-align:center;letter-spacing:.08em;margin:14px 0">${esc(r.temp)}</div><button class="btn block" id="t-ok">Done</button>`, (x) => { $('#t-ok', x).onclick = closeSheet; })).catch(err);
  }
}
document.addEventListener('click', (e) => {
  const b = UI.tab === 'settings' && !e.target.closest('.scrim, .full, .nav, .top') && e.target.closest('#app button');
  if (b && !b.dataset.tab) settingsAct(b);
});
document.addEventListener('change', async (e) => {
  const id = e.target.dataset?.photo, file = e.target.files?.[0];
  if (!id || !file) return;
  try {
    await post({ action: 'admin.photo', memberId: id, photo: await resizePhoto(file) });
    e.target.value = ''; await refresh(true); toast('Photo set for ' + mem(id).name);
  } catch (er) { toast(er.message || 'Couldn’t read that photo'); }
});

// ---------- notifications ----------
const b64u8 = (s) => { const p = '='.repeat((4 - (s.length % 4)) % 4), b = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from([...b].map((c) => c.charCodeAt(0))); };
async function pushStatus() {
  try {
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || Notification.permission !== 'granted') return (UI.push = false);
    const reg = await navigator.serviceWorker.ready;
    UI.push = !!(await reg.pushManager.getSubscription());
  } catch { UI.push = false; }
}
async function enablePush() {
  if (!S.vapid) return toast('Reminders aren’t set up on the server yet');
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return toast('Add the app to your Home Screen first (Share → Add to Home Screen)');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return toast('Notifications are blocked in your settings');
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u8(S.vapid) });
  await post({ action: 'push.subscribe', sub: sub.toJSON() });
  UI.push = true; toast('Reminders on 🔔');
}
async function disablePush() {
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  if (sub) { await post({ action: 'push.unsubscribe', endpoint: sub.endpoint }); await sub.unsubscribe(); }
  UI.push = false;
}

// ---------- share + fx ----------
async function shareText(text) {
  const url = location.origin;
  try { if (navigator.share) { await navigator.share({ text, url }); return; } } catch (e) { if (e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(text + ' ' + url); toast('Copied — paste it anywhere'); } catch { toast(text); }
}
function shareWin() {
  const r = V.ev.res[S.me] || { a: 0, e: 0, pf: 0 }, tot = S.summary.tot[S.me] || {}, lv = lvOf(S.me), t = T();
  const streak = (tot.streak || 0) + (r.pf ? 1 : 0);
  const others = S.members.filter((m) => m.id !== S.me && V.ev.res[m.id]?.pf).length;
  const txt = r.pf
    ? `${t.e} ${t.w.perfect} ${r.e}/${r.a} habits done on ${S.squad.name} · 🔥 ${streak} ${t.w.streak} · Lv ${lv.lv} ${lv.title}.${others ? ` ${others} squadmate${others > 1 ? 's' : ''} also nailed it.` : ' Your turn — no excuses.'}`
    : `${t.e} ${r.e}/${r.a} habits done today on ${S.squad.name} · 🔥 ${streak} ${t.w.streak} · Lv ${lv.lv} ${lv.title}. Beat me.`;
  shareText(txt);
}

// ---------- squad result image ----------
function loadImg(src) { return new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; }); }
function rrect(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
async function drawResult() {
  derive();
  const FONT = '-apple-system, "SF Pro Display", "Segoe UI", Roboto, sans-serif';
  const rows = S.members.map((m) => {
    const r = V.ev.res[m.id] || { a: 0, e: 0, pf: 0 }, pass = S.day[m.id].pass;
    const pct = pass || !r.a ? 0 : Math.round((r.e / r.a) * 100);
    const st = (S.summary.tot[m.id]?.streak || 0) + (r.pf ? 1 : 0);
    const w = L.weekEval(S.summary, m.id, m.joined, S.today, r);
    return { m, r, pass, pct, st, tier: w.tier };
  }).sort((a, b) => b.pct - a.pct);
  const W = 1080, PAD = 56, RH = 190, HEAD = 330, FOOT = 150, H = HEAD + rows.length * (RH + 18) + FOOT;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const c = cv.getContext('2d');
  const g = c.createLinearGradient(0, 0, W, H); g.addColorStop(0, '#0f1117'); g.addColorStop(1, '#1a1d2b');
  c.fillStyle = g; c.fillRect(0, 0, W, H);
  const perfectAll = rows.length && rows.every((x) => x.r.pf || x.pass);
  const done = rows.filter((x) => x.r.pf).length;
  // header
  c.textBaseline = 'alphabetic'; c.fillStyle = '#8b90a3'; c.font = `600 30px ${FONT}`; c.fillText(S.squad.name.toUpperCase(), PAD, 96);
  c.fillStyle = '#fff'; c.font = `800 76px ${FONT}`; c.fillText('Squad result', PAD, 186);
  c.fillStyle = '#8b90a3'; c.font = `500 32px ${FONT}`;
  c.fillText(new Date(S.today + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }), PAD, 240);
  const verdict = perfectAll ? '🎉 Squad perfect day!' : done ? `💪 ${done} of ${rows.length} had a perfect day` : '😴 Nobody finished everything — tomorrow';
  c.fillStyle = perfectAll ? '#ffd54a' : '#c9cde0'; c.font = `700 36px ${FONT}`; c.fillText(verdict, PAD, 296);
  // rows
  for (let i = 0; i < rows.length; i++) {
    const { m, r, pass, pct, st, tier } = rows[i], y = HEAD + i * (RH + 18), col = colorOf(m);
    c.fillStyle = '#20233a'; rrect(c, PAD, y, W - PAD * 2, RH, 36); c.fill();
    if (r.pf) { c.strokeStyle = col; c.lineWidth = 4; rrect(c, PAD, y, W - PAD * 2, RH, 36); c.stroke(); }
    // avatar
    const ax = PAD + 28, ay = y + 32, as = 126;
    c.fillStyle = col + '33'; rrect(c, ax, ay, as, as, 34); c.fill();
    c.strokeStyle = col; c.lineWidth = 4; rrect(c, ax, ay, as, as, 34); c.stroke();
    if (m.photo) { const im = await loadImg(m.photo); if (im) { c.save(); rrect(c, ax, ay, as, as, 34); c.clip(); c.drawImage(im, ax, ay, as, as); c.restore(); } }
    else { c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = `70px ${FONT}`; c.fillStyle = '#fff'; c.fillText(m.emoji, ax + as / 2, ay + as / 2 + 4); }
    // text
    c.textAlign = 'left'; c.textBaseline = 'alphabetic';
    const tx = ax + as + 32;
    c.fillStyle = '#fff'; c.font = `750 44px ${FONT}`;
    let nm = m.name; while (c.measureText(nm).width > 400 && nm.length > 3) nm = nm.slice(0, -1); if (nm !== m.name) nm += '…';
    c.fillText(nm, tx, y + 78);
    c.fillStyle = '#9aa0b8'; c.font = `500 30px ${FONT}`;
    c.fillText(pass ? 'Rest day 😴' : !r.a ? 'Nothing due' : `${r.e} of ${r.a} habits done`, tx, y + 124);
    c.fillStyle = '#c9cde0'; c.font = `600 28px ${FONT}`;
    c.fillText(`🔥 ${st}-day streak`, tx, y + 164);
    // donut
    const cx = W - PAD - 28 - 66, cy = y + RH / 2, R = 56;
    c.lineWidth = 16; c.lineCap = 'round';
    c.strokeStyle = '#33375a'; c.beginPath(); c.arc(cx, cy, R, 0, Math.PI * 2); c.stroke();
    if (pct > 0) { c.strokeStyle = col; c.beginPath(); c.arc(cx, cy, R, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * pct / 100); c.stroke(); }
    c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#fff'; c.font = `800 ${pass || !r.a ? 44 : pct === 100 ? 30 : 36}px ${FONT}`;
    c.fillText(pass ? '😴' : !r.a ? '—' : pct + '%', cx, cy + 2);
    c.textAlign = 'left'; c.textBaseline = 'alphabetic';
  }
  // footer
  c.textAlign = 'center'; c.fillStyle = '#8b90a3'; c.font = `500 30px ${FONT}`;
  c.fillText(`🔥 Squad streak ${S.summary.squad?.streak || 0} days  ·  everyone keeps everyone honest`, W / 2, H - 78);
  c.fillStyle = '#5d6280'; c.font = `500 26px ${FONT}`; c.fillText(location.host, W / 2, H - 38);
  return new Promise((ok) => cv.toBlob(ok, 'image/png'));
}
async function shareResult() {
  toast('Making your image…');
  const blob = await drawResult();
  const file = new File([blob], `squad-result-${S.today}.png`, { type: 'image/png' });
  const url = URL.createObjectURL(blob);
  openSheet(`<h3>📸 Today’s squad result</h3><img src="${url}" alt="Squad result" style="width:100%;border-radius:14px;display:block;margin-bottom:14px"><button class="btn block" id="r-share">Share image</button><button class="btn block sec2" id="r-save" style="margin-top:8px">Save to photos / downloads</button>`, (x) => {
    const save = () => { const a = document.createElement('a'); a.href = url; a.download = file.name; a.click(); };
    $('#r-save', x).onclick = save;
    $('#r-share', x).onclick = async () => {
      try {
        if (navigator.canShare && navigator.canShare({ files: [file] })) await navigator.share({ files: [file], text: `${S.squad.name} — result for today 🔥` });
        else { save(); toast('Saved — attach it in your chat'); }
      } catch (e) { if (e.name !== 'AbortError') save(); }
    };
  });
}
function checkPerfect() {
  derive();
  const pf = !!V.ev.res[S.me]?.pf;
  if (UI.wasPerfect === false && pf) { confetti(); buzz([20, 40, 20]); }
  UI.wasPerfect = pf;
}
function confetti() {
  const c = $('#fx'), g = c.getContext('2d');
  c.width = innerWidth * devicePixelRatio; c.height = innerHeight * devicePixelRatio;
  const ac = getComputedStyle(document.documentElement).getPropertyValue('--ac').trim() || '#b7f542';
  const cols = [ac, '#ff8a3d', '#3ddc84', '#ffd447', '#6aa8ff', '#ff5a67'];
  const ps = Array.from({ length: 110 }, () => ({ x: c.width / 2, y: c.height * 0.4, vx: (Math.random() - 0.5) * 18 * devicePixelRatio, vy: (-Math.random() * 16 - 4) * devicePixelRatio, s: (4 + Math.random() * 6) * devicePixelRatio, c: cols[(Math.random() * cols.length) | 0], r: Math.random() * 6 }));
  let f = 0;
  (function step() {
    g.clearRect(0, 0, c.width, c.height);
    ps.forEach((p) => { p.vy += 0.5 * devicePixelRatio; p.x += p.vx; p.y += p.vy; p.r += 0.2; g.save(); g.translate(p.x, p.y); g.rotate(p.r); g.fillStyle = p.c; g.fillRect(-p.s / 2, -p.s / 2, p.s, p.s * 0.6); g.restore(); });
    if (++f < 110) requestAnimationFrame(step); else g.clearRect(0, 0, c.width, c.height);
  })();
}

// ---------- badges: 3D viewer + awards ----------
const BCOL = { first: '#22c55e', s3: '#f97316', s7: '#eab308', s14: '#ef4444', s30: '#a855f7', w1: '#f59e0b', wsv: '#94a3b8', wbz: '#c2763a', wsp: '#facc15', w4: '#ec4899', w12: '#8b5cf6', dog: '#0ea5e9', squad: '#14b8a6', squad5: '#06b6d4', once: '#84cc16', busted: '#64748b' };
const BPAL = ['#f59e0b', '#ef4444', '#ec4899', '#a855f7', '#6366f1', '#0ea5e9', '#14b8a6', '#22c55e'];
const BEMO = ['🏅', '🌟', '💎', '👑', '🔥', '💪', '🏃', '🧘', '🥗', '🏊', '⏰', '🌅', '🌙', '💯', '🎯', '🚀', '🧠', '❤️', '🤝', '🎉', '😂', '🦾', '🥇', '☕'];
const awardsFor = (id) => (S.awards || []).filter((a) => a.to === id);
function sysProgress(k, t) {
  const m = { s3: [t.best, 3], s7: [t.best, 7], s14: [t.best, 14], s30: [t.best, 30], w1: [t.weeks, 1], w4: [t.weeks, 4], w12: [t.weeks, 12], first: [t.perfect, 1], dog: [t.fw, 5], once: [t.once, 1], busted: [t.busted, 1] }[k];
  return m ? [Math.min(m[0] || 0, m[1]), m[1]] : null;
}
function badgeTile(kind, key, owner, locked) {
  if (kind === 'cus') { const a = (S.awards || []).find((x) => x.id === key); if (!a) return ''; return `<button class="btile ci" data-badge="cus:${a.id}" style="--bc:${a.c}"><span class="bt">${esc(a.e)}</span><small>${esc(a.t)}</small></button>`; }
  const b = L.BADGES[key];
  return `<button class="btile ${locked ? 'lock' : ''}" data-badge="sys:${key}:${owner}" style="--bc:${BCOL[key] || '#f59e0b'}"><span class="bt">${locked ? '🔒' : b.e}</span><small>${esc(b.t)}</small></button>`;
}
function badgeGrid(id) {
  const earned = S.summary.badges[id] || {};
  const cus = awardsFor(id);
  return `<div class="btiles">${cus.map((a) => badgeTile('cus', a.id, id)).join('')}${Object.keys(L.BADGES).map((k) => badgeTile('sys', k, id, !earned[k])).join('')}</div>`;
}
function badgeRow(id) {
  const earned = Object.keys(S.summary.badges[id] || {}), cus = awardsFor(id);
  if (!earned.length && !cus.length) return '';
  return `<div class="brow">${cus.slice(0, 6).map((a) => badgeTile('cus', a.id, id)).join('')}${earned.map((k) => badgeTile('sys', k, id, false)).join('')}</div>`;
}
function badge3d(o) {
  const layers = [-8, -6, -4, -2, 0, 2, 4, 6, 8].map((z) => `<i class="ly" style="transform:translateZ(${z}px)"></i>`).join('');
  return `<div class="b3-stage" id="b3stage"><div class="b3 ${o.shape} ${o.locked ? 'lock' : ''}" id="b3" style="--bc:${o.color}">${layers}
    <div class="fc fr"><span class="em">${o.locked ? '🔒' : esc(o.emoji)}</span><span class="tt">${esc(o.title)}</span><i class="sh"></i></div>
    <div class="fc bk"><span class="bk-t">${o.back}</span><i class="sh"></i></div></div></div>`;
}
function mountSpin(root) {
  const stage = root.querySelector('#b3stage'), b = root.querySelector('#b3');
  if (!stage || !b) return;
  let ry = 28, rx = -10, vy = 0.5, drag = false, lx = 0, ly = 0;
  const apply = () => {
    b.style.transform = `rotateX(${rx}deg) rotateY(${ry}deg)`;
    const sh = (Math.sin((ry * Math.PI) / 180) * 0.5 + 0.5) * 100;
    b.style.setProperty('--s', sh + '%'); b.style.setProperty('--s2', 100 - sh + '%');
  };
  stage.addEventListener('pointerdown', (e) => { drag = true; lx = e.clientX; ly = e.clientY; stage.setPointerCapture(e.pointerId); stage.classList.add('grab'); });
  stage.addEventListener('pointermove', (e) => { if (!drag) return; const dx = e.clientX - lx, dy = e.clientY - ly; lx = e.clientX; ly = e.clientY; vy = Math.max(-18, Math.min(18, dx * 0.7)); ry += dx * 0.7; rx = Math.max(-45, Math.min(45, rx - dy * 0.5)); apply(); });
  const up = () => { drag = false; stage.classList.remove('grab'); };
  stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up);
  (function frame() {
    if (!document.body.contains(stage)) return;
    if (!drag) { vy = vy * 0.95 + 0.45 * 0.05; ry += vy; rx += (-8 - rx) * 0.04; apply(); }
    requestAnimationFrame(frame);
  })();
  apply();
}
function openBadge(spec) {
  const [kind, key, owner] = spec.split(':');
  if (kind === 'cus') {
    const a = (S.awards || []).find((x) => x.id === key); if (!a) return;
    const by = mem(a.by)?.name || 'Someone', to = mem(a.to)?.name || 'Someone';
    const canRm = a.by === S.me || mem(S.me).admin;
    openSheet(`${badge3d({ shape: 'ci', color: a.c, emoji: a.e, title: a.t, back: `<b>${esc(a.t)}</b><br>For ${esc(to)}<br>from ${esc(by)}<br><small>${fmtDate(a.day)}</small>${a.m ? `<br><em>“${esc(a.m)}”</em>` : ''}` })}
      <h3 style="text-align:center;margin:0">${esc(a.e)} ${esc(a.t)}</h3><div class="sub" style="text-align:center;margin:4px 0 6px">Awarded to <b>${esc(to)}</b> by <b>${esc(by)}</b></div>${a.m ? `<p class="bmsg">“${esc(a.m)}”</p>` : ''}
      <div class="row" style="margin-top:12px"><button class="btn sec2 grow" id="b-x">Close</button>${canRm ? '<button class="btn sec2" id="b-rm">Remove</button>' : ''}</div>`, (x) => {
      mountSpin(x); $('#b-x', x).onclick = closeSheet;
      const rm = $('#b-rm', x); if (rm) rm.onclick = () => { if (confirm('Remove this badge?')) post({ action: 'badge.remove', id: a.id }).then(() => { closeSheet(); refresh(true); }).catch((e) => toast(e.message)); };
    });
    return;
  }
  const bd = L.BADGES[key]; if (!bd) return;
  const earned = (S.summary.badges[owner] || {})[key], t = S.summary.tot[owner] || {}, who = owner === S.me ? 'You' : mem(owner)?.name || 'They';
  const pr = earned ? null : sysProgress(key, t);
  openSheet(`${badge3d({ shape: 'sq', color: BCOL[key] || '#f59e0b', emoji: bd.e, title: bd.t, locked: !earned, back: `<b>${esc(bd.t)}</b><br>${esc(bd.d)}<br><small>${earned ? 'Earned ' + fmtDate(earned) : 'Not earned yet'}</small>` })}
    <h3 style="text-align:center;margin:0">${earned ? esc(bd.e) + ' ' : ''}${esc(bd.t)}</h3>
    <div class="sub" style="text-align:center;margin:4px 0 10px">${esc(bd.d)}</div>
    ${earned ? `<div class="bstat ok">✅ ${who} earned this on ${fmtDate(earned)}</div>` : `<div class="bstat">${pr ? `<div class="row"><span class="grow">${who === 'You' ? 'Your' : esc(who) + '’s'} progress</span><b>${pr[0]} / ${pr[1]}</b></div><div class="xp"><i style="width:${Math.round((pr[0] / pr[1]) * 100)}%"></i></div>` : `🔒 ${who === 'You' ? 'You haven’t' : esc(who) + ' hasn’t'} earned this yet`}</div>`}
    <button class="btn sec2 block" id="b-x" style="margin-top:12px">Close</button>`, (x) => { mountSpin(x); $('#b-x', x).onclick = closeSheet; });
}
function awardSheet(toId) {
  const to = mem(toId), st = { e: '🏅', t: '', c: BPAL[0], m: '' };
  openSheet(`<h3>🏅 Award ${esc(to.name)} a badge</h3>
    ${badge3d({ shape: 'ci', color: st.c, emoji: st.e, title: 'Your badge', back: '<b>Your badge</b><br>from you' })}
    <div class="fld"><input class="in" id="a-t" maxlength="24" placeholder="Badge name — e.g. Early Bird"></div>
    <div class="fld"><div class="pick emo">${BEMO.map((e) => `<button data-e="${e}" class="${e === st.e ? 'on' : ''}">${e}</button>`).join('')}</div><input class="in" id="a-e" maxlength="4" placeholder="…or type any emoji" style="margin-top:8px"></div>
    <div class="fld"><div class="swatches">${BPAL.map((c) => `<button data-c="${c}" style="background:${c}" class="${c === st.c ? 'on' : ''}"></button>`).join('')}</div></div>
    <div class="fld"><input class="in" id="a-m" maxlength="80" placeholder="Why? (optional)"></div>
    <div class="err" id="a-err"></div><button class="btn block" id="a-go">Award to ${esc(to.name)}</button>`, (x) => {
    mountSpin(x);
    const b = $('#b3', x), em = b.querySelector('.fr .em'), tt = b.querySelector('.fr .tt');
    const paint = () => { b.style.setProperty('--bc', st.c); em.textContent = st.e; tt.textContent = st.t || 'Your badge'; b.querySelector('.bk-t').innerHTML = `<b>${esc(st.t || 'Your badge')}</b><br>from you`; };
    $('#a-t', x).oninput = (e) => { st.t = e.target.value; paint(); };
    $('#a-m', x).oninput = (e) => { st.m = e.target.value; };
    $('#a-e', x).oninput = (e) => { if (e.target.value) { st.e = e.target.value; x.querySelectorAll('[data-e]').forEach((k) => k.classList.remove('on')); paint(); } };
    x.querySelectorAll('[data-e]').forEach((k) => (k.onclick = () => { st.e = k.dataset.e; $('#a-e', x).value = ''; x.querySelectorAll('[data-e]').forEach((q) => q.classList.toggle('on', q === k)); paint(); }));
    x.querySelectorAll('[data-c]').forEach((k) => (k.onclick = () => { st.c = k.dataset.c; x.querySelectorAll('[data-c]').forEach((q) => q.classList.toggle('on', q === k)); paint(); }));
    $('#a-go', x).onclick = async () => {
      if (st.t.trim().length < 2) { $('#a-err', x).textContent = 'Give the badge a name'; return; }
      try { await post({ action: 'badge.award', to: toId, title: st.t, emoji: st.e, color: st.c, msg: st.m }); closeSheet(); toast(`Badge sent to ${to.name} 🏅`); await refresh(true); } catch (e) { $('#a-err', x).textContent = e.message; }
    };
  });
}

// ---------- home (Today | Squad) ----------

// ---------- food log ----------
const sumFood = (list) => list.map(fillIn).reduce((a, x) => ({ p: a.p + x.p, f: a.f + x.f, k: a.k + x.k, c: a.c + (x.c || 0), t: a.t + (x.t || 0), s: a.s + (x.s || 0), na: a.na + (x.na || 0) }), { p: 0, f: 0, k: 0, c: 0, t: 0, s: 0, na: 0 });
const foodTot = () => sumFood(S.food?.items || []);
// what is worth watching about one portion
const tags = (x) => [[x.s >= 10, 'high sugar'], [x.t >= 15, 'high fat'], [x.na >= 600, 'high salt']].filter((y) => y[0]).map((y) => y[1]).join(' · ');
const macros = (x) => `<span class="mc p">🥩 P ${r1(x.p)}g</span><span class="mc c">🍚 Carbs ${r1(x.c || 0)}g</span><span class="mc t">🧈 Fat ${r1(x.t || 0)}g</span><span class="mc f">🥗 Fibre ${r1(x.f)}g</span><span class="mc k">🔥 ${Math.round(x.k)}</span>`;
// [key, name, value from totals, limit from targets, unit, what to cut back on]
const LIMITS = [['k', 'Calories', (t) => t.k, (g) => g.kcal, '', 'big portions'], ['c', 'Carbs', (t) => t.c, (g) => g.c, 'g', 'rice, rotis and sweets'], ['t', 'Fat', (t) => t.t, (g) => g.t, 'g', 'fried food, ghee, butter and creamy gravies'],
  ['s', 'Added sugar', (t) => t.s, (g) => g.s, 'g', 'sweets, soft drinks and sweet tea or coffee'], ['na', 'Salt', (t) => t.na / 400, (g) => g.salt, 'g', 'pickle, papad, chips and packaged food']];
function limitsHTML(t, planned, items) {
  const g = targetsFor(S.food?.body, S.food?.w);
  if (!g) return S.food?.body ? `<div class="card limits"><div class="sub">Daily limits are worked out for adults only. Your food totals are still counted.</div><div class="mcs">${macros(t)}</div></div>`
    : '<div class="card limits"><b>🎯 How much should you eat?</b><div class="sub">Tell us your height, weight and age to see your daily limits and what to avoid.</div><button class="btn block" data-fd="body">Set my limits</button></div>';
  const bars = LIMITS.map(([, name, val, max, unit]) => {
    const v = val(t), m = max(g), cls = v > m ? 'over' : v > m * 0.85 ? 'near' : '';
    return `<div class="lim ${cls}"><span>${name}</span><i><u style="width:${Math.min(100, (v / m) * 100)}%"></u></i><b>${Math.round(v)}<small> / ${m}${unit}</small></b></div>`;
  }).join('');
  const tips = [];
  for (const [key, name, val, max, unit, cut] of LIMITS) {
    const v = val(t), m = max(g);
    const top = [...items].map(fillIn).filter((x) => x[key] > 0).sort((a, b) => b[key] - a[key]).slice(0, 2).map((x) => esc(x.n)).join(' and ');
    if (v > m) tips.push(`<div class="tip over">🔴 <b>${name} ${/s$/.test(name) ? 'are' : 'is'} over by ${Math.round(v - m) || 1}${unit || ' kcal'}.</b> ${top ? `Mostly from ${top}. ` : ''}Avoid ${cut} for the rest of today.</div>`);
    else if (val(planned) > m) tips.push(`<div class="tip">🟠 <b>Your plan goes over on ${name.toLowerCase()}.</b> Swap or shrink something.</div>`);
    else if (v > m * 0.85) tips.push(`<div class="tip">🟡 <b>${name} ${/s$/.test(name) ? 'are' : 'is'} nearly at the limit.</b> Go easy on ${cut}.</div>`);
  }
  if (!tips.length && items.length) tips.push('<div class="tip ok">🟢 Everything is within your limits so far.</div>');
  const blank = items.filter((x) => !x.k && !x.p && !fillIn(x).c && !/water|black coffee|green tea/i.test(x.n)).map((x) => esc(x.n));
  if (blank.length) tips.push(`<div class="tip">❔ Not counted, no numbers for: ${blank.join(', ')}.</div>`);
  return `<div class="card limits"><div class="limh"><b>🎯 Today’s limits</b><button class="dlink" data-fd="body">Edit my details</button></div>${bars}${tips.join('')}<div class="sub tiny">Estimates for guidance, not medical advice.</div></div>`;
}
function bodySheet() {
  const b = S.food?.body || {};
  const sel = (id, label, opts, cur) => `<div class="fld"><label>${label}</label><select class="in" id="${id}">${opts.map(([v, n]) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${n}</option>`).join('')}</select></div>`;
  const num = (id, label, v) => `<div class="fld"><label>${label}</label><input class="in" id="${id}" type="number" inputmode="decimal" value="${v || ''}"></div>`;
  openSheet(`<div class="fhead"><h3>🎯 Your daily limits</h3><button class="fx" data-fd="close" aria-label="Close">✕</button></div>
    <div class="sub">Only used to work out how much you should eat. The squad doesn’t see it.</div>
    <div class="bgrid">${num('bd-h', 'Height (cm)', b.h)}${num('bd-w', 'Weight (kg)', S.food?.w)}${num('bd-a', 'Age', b.age)}${sel('bd-s', 'Sex', [['m', 'Male'], ['f', 'Female']], b.sex)}</div>
    ${sel('bd-act', 'How active are you?', Object.entries(ACTIVITY).map(([k, v]) => [k, v[0]]), b.act || 'light')}
    ${sel('bd-g', 'Your goal', Object.entries(GOALS).map(([k, v]) => [k, v[0]]), b.goal || 'keep')}
    <div class="sub tiny">Pregnant, or have diabetes, blood pressure or kidney trouble? Follow your doctor’s numbers instead.</div>
    <button class="btn block" data-fd="bsave">Save</button>`);
}
const fibreTarget = () => { const h = S.habits.find((x) => x.scope === 'squad' && !x.archived && /^fibre/i.test(x.title)); return +(h?.title.match(/(\d+)\s*g/i) || [])[1] || 15; };
const r1 = (x) => Math.round(x * 10) / 10;
function fbar(label, val, target) {
  const pct = target ? Math.min(100, Math.round((val / target) * 100)) : 0;
  return `<div class="fb ${target && val >= target ? 'ok' : ''}"><span>${label}</span><i><u style="width:${pct}%"></u></i><b>${r1(val)}${target ? '/' + target : ''}g</b></div>`;
}
function ncard(emoji, label, val, target, cls) {
  const done = target && val >= target, pct = target ? Math.min(100, Math.round((val / target) * 100)) : 0;
  return `<div class="ncard ${cls} ${done ? 'ok' : ''}"><div class="nh"><span>${emoji}</span>${label}</div>
    <div class="nv"><b>${r1(val)}</b><small>${target ? '/ ' + target + ' g' : 'g'}</small></div>
    <i class="nb"><u style="width:${pct}%"></u></i>
    <div class="ns">${!target ? 'Set your weight' : done ? '✓ Goal reached' : r1(target - val) + ' g to go'}</div></div>`;
}
const sugHTML = (text) => suggestFood(text).map((n) => `<button type="button" data-fs="${esc(n)}">${esc(n)}</button>`).join('');
function foodHTML() {
  const t = foodTot(), w = S.food?.w, items = S.food?.items || [], plan = S.food?.plan || [];
  const pl = sumFood(plan);
  const eaten = new Set(items.map((x) => x.plan).filter(Boolean));
  const chips = (y) => { const x = fillIn(y); return macros(x) + (tags(x) ? `<span class="mc warn">⚠ ${tags(x)}</span>` : ''); };
  // planned but not yet eaten counts towards "your plan goes over"
  const whole = sumFood([...items, ...plan.filter((x) => !eaten.has(x.id))]);
  const dailyIds = new Set(plan.filter((x) => x.daily).map((x) => x.id));
  const dbtn = (id) => { const on = dailyIds.has(id); return on ? `<button class="dly on" data-fd="daily|${id}" aria-label="Manage daily foods">🔁 Daily</button>` : ''; };
  const row = (x, done, check, del, dayId) => `<div class="fdrow plan ${done ? 'done' : ''}">${check}<div class="fdn"><b>${esc(x.n)}</b><small>${esc(x.q)}</small>${dbtn(dayId)}</div><div class="mcs">${chips(x)}</div>${del}</div>`;
  const xbtn = (act, label) => `<button class="pdel" data-fd="${act}" aria-label="${label}">✕</button>`;
  // planned items first, then anything eaten that was not on the plan (already ticked, can be deleted)
  const planIds = new Set(plan.map((x) => x.id));
  const rows = plan.map((x) => { const done = eaten.has(x.id); return row(x, done, `<button class="pchk" data-fd="ptog|${x.id}" role="checkbox" aria-checked="${done}" aria-label="Ate ${esc(x.n)}">${done ? '✓' : ''}</button>`, done ? '' : xbtn('pdel|' + x.id, x.daily ? 'Skip for today' : 'Remove from plan'), x.id); })
    .concat(items.filter((x) => !planIds.has(x.plan)).map((x) => row(x, true, '<span class="pchk">✓</span>', xbtn('del|' + x.id, 'Delete'), dailyIds.has(x.plan) ? x.plan : x.id)))
    .join('');
  return `<div class="ncards">${ncard('🥩', 'Protein', t.p, w || 0, 'p')}${ncard('🥗', 'Fibre', t.f, fibreTarget(), 'f')}</div><div class="fkcal2">${Math.round(t.k)} kcal today${plan.length ? ` · ${Math.round(pl.k)} planned` : ''}</div>
    ${limitsHTML(t, whole, items)}
    <div class="flab">📝 Today’s plan${plan.length ? ` · ${plan.filter((x) => eaten.has(x.id)).length}/${plan.length} done` : ''}</div>
    <div class="frow"><button class="btn" data-fd="plan">📝 Plan day</button><button class="btn sec2" data-fd="open">＋ Add food</button></div>
    ${S.food?.daily?.length ? `<button class="dlink" data-fd="daily|">🔁 Daily foods (${S.food.daily.length}) · view or remove ›</button>` : ''}
    ${rows ? `<div class="flog">${rows}</div>` : '<div class="sub fhint">Plan your meals in the morning, then tick them off</div>'}`;
}
function openFoodEntry(mode = 'log') {
  if (!UI.fd || UI.fd.mode !== mode) UI.fd = { mode, text: '', prev: [], busy: false };
  // focus right inside the tap (so phones open the keyboard) and without scrolling the page
  openSheet(foodEntryHTML(), (sheet) => { sheet.classList.add('tall'); drawEntry(); $('#fd-text')?.focus({ preventScroll: true }); });
}
// The box itself is never redrawn while typing, so the keyboard stays open.
function foodEntryHTML() {
  const st = UI.fd, planning = st.mode === 'plan';
  return `<div class="fhead"><h3>${planning ? '📝 Plan your day' : '🍽️ Add food'}</h3><button class="fx" data-fd="close" aria-label="Close">✕</button></div>
    <div class="fnew">
      ${quickHTML()}
      <div class="capbox"><div id="fd-caps" class="caps"></div>
        <textarea id="fd-text" rows="3" autocomplete="off" enterkeyhint="enter" placeholder="${planning ? 'What will you eat today? Add many items, e.g. 3 idli, 1 bowl sambar, paneer 75 gram, 2 eggs' : 'What did you just eat? Add one or more, e.g. 2 eggs, 1 banana'}">${esc(st.text)}</textarea></div>
      <div class="sub fhow">Type “2 idli” or “idli 2”, then comma or Enter. Tap 🔁 on a food to repeat it daily.</div>
      <div id="fd-sug" class="sug">${sugHTML(st.text)}</div>
      <div id="fd-foot"></div>
    </div>`;
}
function quickHTML() {
  const list = S.food?.quick || [];
  if (!list.length) return '';
  return `<div class="quick"><div class="sub">⭐ Your usual foods, tap to add</div><div class="qrow">${list.map((x, i) => `<button type="button" data-fd="quick|${i}"><b>${esc(x.n)}</b> ${esc(x.q.replace(' ×', ''))}<small>P ${r1(x.p)} · ${Math.round(x.k)} kcal</small></button>`).join('')}</div></div>`;
}
const pendingItems = () => parseFood(UI.fd.text);
const foodName = (x) => x.n.toLowerCase();
// each pill: a daily switch, and a warning if the same food is already there
function pillHTML(x, i) {
  const planning = UI.fd.mode === 'plan', today = [...(S.food?.items || []), ...(planning ? S.food?.plan || [] : [])];
  const daily = (S.food?.daily || []).some((d) => foodName(d) === foodName(x)), on = daily || x.daily;
  const warn = UI.fd.prev.findIndex((y) => foodName(y) === foodName(x)) < i ? 'added twice here' : today.some((y) => foodName(y) === foodName(x)) ? 'already in today’s list' : '';
  return `<span class="cap ${x.unknown ? 'unk' : ''} ${warn ? 'dup' : ''}"><button type="button" data-fd="edit|${i}"><b>${esc(x.n)}</b> ${esc(x.q.replace(' ×', ''))}<small>${x.unknown ? 'not found' : `P ${r1(x.p)} · C ${r1(x.c || 0)} · Fat ${r1(x.t || 0)}`}</small>${tags(x) ? `<em>⚠ ${tags(x)}</em>` : ''}${warn ? `<em>⚠ ${warn}</em>` : ''}</button><button type="button" class="rep ${on ? 'on' : ''}" ${daily ? 'disabled' : `data-fd="mk|${i}"`} aria-pressed="${!!on}" aria-label="Repeat ${esc(x.n)} every day">🔁${on ? ' daily' : ''}</button><button type="button" data-fd="rm|${i}" aria-label="Remove ${esc(x.n)}">✕</button></span>`;
}
function dailyListHTML() {
  const list = S.food?.daily || [];
  return list.map((x) => `<div class="dlrow"><div><b>${esc(x.n)}</b> <small>${esc(x.q)}</small><small class="nums">P ${r1(x.p)}g · Fibre ${r1(x.f)}g · ${Math.round(x.k)} kcal</small></div><button type="button" class="btn sec2 sm danger" data-fd="undaily|${x.id}">Remove</button></div>`).join('') || '<div class="sub">No daily foods. Tap 🔁 on a food while adding it.</div>';
}
function dailySheet() {
  openSheet(`<div class="fhead"><h3>🔁 Daily foods</h3><button class="fx" data-fd="close" aria-label="Close">✕</button></div>
    <div class="sub">These are put on your plan every day.</div><div id="dl-list">${dailyListHTML()}</div>`);
}
function drawEntry() {
  const box = $('#fd-caps'); if (!box) return;
  box.innerHTML = UI.fd.prev.map(pillHTML).join('');
  drawFoot();
  const unk = $('#fd-unk');
  unk.innerHTML = UI.fd.prev.map((x, i) => (x.unknown ? `<div class="sub">${esc(x.n)}: not in the list, enter numbers</div><div class="fdin">${[['p', 'protein g'], ['c', 'carbs g'], ['t', 'fat g'], ['f', 'fibre g'], ['k', 'kcal']].map(([k, ph]) => `<input type="number" inputmode="decimal" data-fi="${k}|${i}" placeholder="${ph}" value="${x[k] || ''}">`).join('')}</div>` : '')).join('');
}
function drawFoot() {
  const foot = $('#fd-foot'); if (!foot) return;
  if (!$('#fd-unk')) foot.innerHTML = '<div id="fd-unk"></div><div id="fd-sum"></div>';
  const st = UI.fd, now = pendingItems(), all = [...st.prev, ...now];
  const t = sumFood(all);
  // would adding these take today past a limit?
  const g = targetsFor(S.food?.body, S.food?.w), sofar = sumFood(st.mode === 'plan' ? [...S.food.items, ...S.food.plan.filter((x) => !S.food.items.some((y) => y.plan === x.id))] : S.food.items);
  const past = g ? LIMITS.filter(([, , val, max]) => val(t) > 0 && val(sofar) + val(t) > max(g)).map((l) => l[1].toLowerCase()) : [];
  const live = now.map((x) => `${esc(x.n)} ${esc(x.q.replace(' ×', ''))}${x.unknown ? '' : ` · P ${r1(x.p)}g · ${Math.round(x.k)} kcal`}`).join(', ');
  $('#fd-sum').innerHTML = `${live ? `<div class="sub flive">Typing: ${live}</div>` : ''}${all.length ? `<div class="fdtot"><span>Total</span><span class="mcs">${macros(t)}</span></div>${past.length ? `<div class="tip over">🔴 This takes you over your limit for ${past.join(', ')}.</div>` : ''}
    <button class="btn block" data-fd="add" ${st.busy ? 'disabled' : ''}>${st.mode === 'plan' ? 'Add to plan' : 'Add to today'}</button>` : ''}`;
}
function setFoodText(value) { UI.fd.text = value; const el = $('#fd-text'); if (el && el.value !== value) el.value = value; $('#fd-sug').innerHTML = sugHTML(value); }
// turn finished items into capsules, keep the one still being typed in the box
function foodTyped(value) {
  const { done, rest } = takeFinished(value);
  setFoodText(rest);
  if (done.length) { UI.fd.prev.push(...done.flatMap(parseFood)); drawEntry(); } else drawFoot();
}
function commitFood() { UI.fd.prev.push(...pendingItems()); setFoodText(''); drawEntry(); }
async function foodAct(spec) {
  const st = UI.fd, [a, arg] = spec.split('|');
  if (a === 'open') return openFoodEntry();
  if (a === 'plan') return openFoodEntry('plan');
  if (a === 'close') return closeSheet();
  if (a === 'rm') { st.prev.splice(+arg, 1); return drawEntry(); }
  if (a === 'quick') { const x = S.food.quick[+arg]; if (x) { st.prev.push({ ...x }); drawEntry(); buzz(); } return; }
  if (a === 'edit') {
    const x = st.prev.splice(+arg, 1)[0];
    if (st.text.trim()) commitFood();
    setFoodText(`${x.q.replace(/ ×.*| pc$/, '')} ${x.n.toLowerCase()}`);
    drawEntry(); return $('#fd-text').focus();
  }
  if (a === 'daily') return dailySheet();
  if (a === 'undaily') {
    return queue(async () => {
      await post({ action: 'food.daily', id: arg });
      await refresh(true);
      const el = $('#dl-list'); if (el) el.innerHTML = dailyListHTML();
      toast('Removed. It won’t come back tomorrow');
    });
  }
  if (a === 'mk') {
    const x = st.prev[+arg];
    if (x) { const on = !x.daily; st.prev.forEach((y) => { if (foodName(y) === foodName(x)) y.daily = false; }); x.daily = on; drawEntry(); }
    return;
  }
  if (a === 'ptog' || a === 'pdel') {
    // queued so quick taps are applied one after another
    return queue(async () => {
      const on = !S.food.items.some((x) => x.plan === arg);
      const r = await post(a === 'ptog' ? { action: 'plan.toggle', id: arg, on } : { action: 'plan.del', id: arg });
      await refresh(true); render();
      if (r.ticked?.length) { toast('🎯 ' + r.ticked.join(' + ') + ' — ticked for you'); buzz(); }
    });
  }
  if (a === 'add') {
    if (st.busy) return;
    if (st.text.trim()) commitFood();
    if (!st.prev.length) return toast('Type what you ate');
    st.busy = true; drawFoot();
    try {
      const ticked = [];
      while (st.prev.length) { // the server takes 15 items at a time
        const r = await post({ action: st.mode === 'plan' ? 'plan.add' : 'food.add', items: st.prev.slice(0, 15).map((x) => ({ ...x, daily: !!x.daily || (S.food.daily || []).some((d) => foodName(d) === foodName(x) && d.q === x.q) })) });
        st.prev.splice(0, 15); ticked.push(...(r.ticked || []));
      }
      closeSheet(); await refresh(true);
      if (ticked.length) { toast('🎯 ' + ticked.join(' + ') + ' — ticked for you'); buzz(); }
    } catch (er) { toast(er.message); drawEntry(); }
    st.busy = false;
  } else if (a === 'del') { try { await post({ action: 'food.del', id: arg }); await refresh(true); } catch (er) { toast(er.message); } }
  else if (a === 'body') return bodySheet();
  else if (a === 'bsave') {
    const v = (id) => $(id)?.value;
    try {
      const r = await post({ action: 'food.profile', h: v('#bd-h'), w: v('#bd-w'), age: v('#bd-a'), sex: v('#bd-s'), act: v('#bd-act'), goal: v('#bd-g') });
      closeSheet(); await refresh(true); toast(r.ticked?.length ? '🎯 ' + r.ticked.join(' + ') + ' — ticked for you' : 'Saved');
    } catch (er) { return toast(er.message); }
  }
  render();
}

// ---------- forum ----------
const REACTS = ['👏', '🔥', '💪', '❤️', '😂', '🫡'];
const seenKey = () => 'ss_forum_seen_' + (S ? S.me : '');
function forumUnread() {
  const f = S && S.forum; if (!f || f.by === S.me) return 0;
  if (UI.tab === 'forum') return 0;
  return Number(LS.getItem(seenKey()) || 0) < f.last ? 1 : 0;
}
function markForumSeen() { if (S?.forum) LS.setItem(seenKey(), String(S.forum.last)); }
async function loadForum() {
  if (UI.busy > 0 || UI.picking) return;
  try {
    const r = await fetch('/api/forum?n=' + UI.fn, { headers: { 'x-token': token }, cache: 'no-store' });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error);
    if (UI.busy > 0 || UI.picking) return;
    UI.posts = j.posts; markForumSeen();
    if (UI.tab === 'forum' && !UI.sheet && !['TEXTAREA', 'INPUT'].includes(document.activeElement?.tagName)) render();
  } catch (e) { if (!UI.posts) { UI.posts = []; if (UI.tab === 'forum') render(); } }
}
const ago = (ts) => { const m = Math.max(0, Math.round((Date.now() + offset - ts) / 60000)); return m < 1 ? 'just now' : m < 60 ? m + 'm ago' : m < 1440 ? Math.round(m / 60) + 'h ago' : Math.round(m / 1440) + 'd ago'; };
const W = 'fill="#fff"', WS = 'fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"';
const ART = {
  win: `<svg viewBox="0 0 120 120"><path ${W} fill-opacity=".95" d="M36 16h48v28a24 24 0 0 1-48 0z"/><path ${WS} d="M36 24H20c0 16 6 26 18 28M84 24h16c0 16-6 26-18 28"/><rect ${W} x="53" y="68" width="14" height="16" rx="2"/><rect ${W} x="38" y="86" width="44" height="12" rx="4"/><path fill="#f59e0b" d="m60 26 4.6 9.4 10.4 1.5-7.5 7.3 1.8 10.3L60 49.6l-9.3 4.9 1.8-10.3-7.5-7.3 10.4-1.5z"/><circle cx="104" cy="16" r="4" ${W}/><circle cx="14" cy="70" r="3" ${W}/><path ${WS} stroke-width="4" d="M98 38v10M93 43h10"/></svg>`,
  gym: `<svg viewBox="0 0 120 120"><g ${W}><rect x="6" y="44" width="14" height="32" rx="4"/><rect x="22" y="30" width="18" height="60" rx="6"/><rect x="40" y="55" width="40" height="10" rx="3"/><rect x="80" y="30" width="18" height="60" rx="6"/><rect x="100" y="44" width="14" height="32" rx="4"/></g><path ${WS} stroke-width="4" d="M44 16l4 10M60 12v11M76 16l-4 10" opacity=".8"/></svg>`,
  meal: `<svg viewBox="0 0 120 120"><path ${W} d="M12 60h96a48 48 0 0 1-96 0z"/><ellipse cx="38" cy="48" rx="16" ry="9" fill="#bbf7d0" transform="rotate(-18 38 48)"/><ellipse cx="62" cy="42" rx="17" ry="9" fill="#86efac" transform="rotate(8 62 42)"/><circle cx="84" cy="48" r="10" fill="#fca5a5"/><circle cx="52" cy="54" r="7" fill="#fde68a"/><path ${WS} stroke-width="4" d="M40 24c-5-7 5-10 0-17M60 22c-5-7 5-10 0-17M80 24c-5-7 5-10 0-17" opacity=".8"/></svg>`,
  vibe: `<svg viewBox="0 0 120 120"><path ${W} d="M62 6c4 24 30 32 30 62a32 32 0 0 1-64 0c0-16 8-24 15-36 3 12 9 14 14 7 5-11 5-20 5-33z"/><path fill="#fbbf24" d="M60 52c3 14 16 18 16 36a16 16 0 0 1-32 0c0-9 4-13 8-19 2 6 6 7 8 3 2-6 1-12 0-20z"/><circle cx="100" cy="30" r="4" ${W}/><circle cx="16" cy="58" r="3" ${W}/><path ${WS} stroke-width="4" d="M104 70v10M99 75h10"/></svg>`,
  ask: `<svg viewBox="0 0 120 120"><path ${W} d="M22 14h76a12 12 0 0 1 12 12v46a12 12 0 0 1-12 12H62l-24 22V84H22a12 12 0 0 1-12-12V26a12 12 0 0 1 12-12z"/><text x="60" y="73" text-anchor="middle" font-size="58" font-weight="900" fill="#6366f1" font-family="system-ui,sans-serif">?</text></svg>`,
  fun: `<svg viewBox="0 0 120 120"><circle cx="60" cy="62" r="44" ${W}/><circle cx="44" cy="52" r="6" fill="#92400e"/><circle cx="76" cy="52" r="6" fill="#92400e"/><path d="M36 70c4 22 44 22 48 0z" fill="#92400e"/><path d="M44 80c8 8 24 8 32 0" fill="#f87171"/><path ${WS} stroke-width="4" d="M104 10l4 10M14 14l8 8M110 52l10 2"/><circle cx="12" cy="50" r="4" ${W}/><circle cx="106" cy="100" r="4" ${W}/></svg>`,
};
const TAGS = [['win', '🏆', 'Win'], ['gym', '💪', 'Workout'], ['meal', '🥗', 'Meal'], ['vibe', '🔥', 'Motivation'], ['ask', '🙋', 'Ask'], ['fun', '😂', 'Fun']];
const rxTotal = (p, e) => Object.entries(p.r).filter(([k]) => k.startsWith(e + '|')).reduce((a, [, v]) => a + v, 0);
const rxUsed = (p) => [...new Set(Object.keys(p.r).map((k) => k.split('|')[0]))];
// everyone who reacted, me first
const rxNames = (p) => [...new Set(Object.keys(p.r).map((k) => k.split('|')[1]))].sort((a, b) => (b === S.me) - (a === S.me)).map((id) => (id === S.me ? 'You' : mem(id)?.name || 'Someone')).join(', ');
const rxRow = (p, compact) => {
  const mine = (e) => p.r[e + '|' + S.me] || 0;
  const custom = rxUsed(p).filter((e) => !REACTS.includes(e));
  const show = [...(compact ? REACTS.filter((e, i) => i === 0 || rxTotal(p, e) > 0) : REACTS), ...custom];
  return `<div class="reacts ${compact ? 'sm' : ''}">${show.map((e) => `<button class="rx ${mine(e) ? 'on' : ''}" data-react="${p.id}|${esc(e)}"><span>${esc(e)}</span>${rxTotal(p, e) ? `<b>${rxTotal(p, e)}</b>` : ''}</button>`).join('')}<button class="rx more" data-rxadd="${p.id}" aria-label="Add another reaction">＋</button>${rxUsed(p).length ? `<button class="rxnames" data-rxwho="${p.id}" aria-label="See who reacted with what">${esc(rxNames(p))}</button>` : ''}</div>`;
};
const MORE_REACTS = ['👍', '🙌', '🎉', '😍', '🤩', '😮', '😢', '😅', '🤣', '😎', '🤯', '🥳', '💯', '🚀', '⭐', '🏆', '🥇', '🙏', '👀', '🤝', '🥗', '🏋️', '🏃', '😴'];
const oneEmoji = (e) => e.length <= 16 && [...new Intl.Segmenter().segment(e)].length === 1 && /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(e);
function reactPicker(pid) {
  openSheet(`<h3>Add a reaction</h3><div class="rxgrid">${[...REACTS, ...MORE_REACTS].map((e) => `<button data-e="${e}">${e}</button>`).join('')}</div>
    <div class="rxown"><input class="in" id="rx-own" maxlength="16" placeholder="Or type any emoji"><button class="btn sm" id="rx-add">Add</button></div>`, (x) => {
    const pick = (e) => { closeSheet(); reactTap(pid, e); };
    x.querySelectorAll('[data-e]').forEach((b) => (b.onclick = () => pick(b.dataset.e)));
    $('#rx-add', x).onclick = () => { const e = $('#rx-own', x).value.trim(); if (oneEmoji(e)) pick(e); else toast('Type one emoji'); };
  });
}
function reactWho(pid) {
  const p = UI.posts.find((x) => x.id === pid); if (!p) return;
  const names = (e) => Object.entries(p.r).filter(([k]) => k.startsWith(e + '|')).sort((a, b) => b[1] - a[1])
    .map(([k, n]) => { const id = k.split('|')[1]; return `${id === S.me ? 'You' : esc(mem(id)?.name || 'Someone')}${n > 1 ? ` <small>×${n}</small>` : ''}`; }).join(', ');
  openSheet(`<h3>Who reacted</h3>${rxUsed(p).sort((a, b) => rxTotal(p, b) - rxTotal(p, a)).map((e) => `<div class="rxwho"><span>${esc(e)}</span><div>${names(e)}</div>${p.r[e + '|' + S.me] ? `<button data-un="${esc(e)}">Remove mine</button>` : ''}</div>`).join('')}<button class="btn sec2 block" id="rx-x" style="margin-top:12px">Close</button>`, (x) => {
    $('#rx-x', x).onclick = closeSheet;
    x.querySelectorAll('[data-un]').forEach((b) => (b.onclick = () => { closeSheet(); hideUndo(); unreact(pid, b.dataset.un); if (rxUsed(p).length) reactWho(pid); }));
  });
}
const replyBlock = (p) => {
  const rs = p.re || [], open = UI.rp === p.id, all = UI.rall[p.id], shown = all ? rs : rs.slice(-3), me = mem(S.me);
  const line = (r) => { const m = mem(r.by) || { name: 'Someone', emoji: '👤' }; return `<div class="rp" data-k="${r.id}">${face(m, 'xs')}<div class="rpb"><b>${r.by === S.me ? 'You' : esc(m.name)}</b> ${esc(r.text)}<span class="sub"> · ${ago(r.ts)}</span></div>${r.by === S.me || me.admin ? `<button class="pdel" data-rdel="${p.id}|${r.id}" aria-label="Delete reply">✕</button>` : ''}</div>`; };
  return `<div class="rps">${rs.length > shown.length ? `<button class="rpmore" data-rall="${p.id}">View all ${rs.length} replies</button>` : ''}${shown.map(line).join('')}${open ? `<div class="rpin"><input class="in" id="rp-text" maxlength="300" placeholder="Reply…" value="${esc(UI.rtext)}" autocomplete="off"><button class="btn sm" data-a="rp-send">Send</button></div>` : `<button class="rpbtn" data-rp="${p.id}">↩️ Reply</button>`}</div>`;
};
async function sendReply() {
  const text = UI.rtext.trim(), pid = UI.rp; if (!text || !pid || UI.replying) return;
  UI.replying = true;
  try { await post({ action: 'forum.reply', postId: pid, text }); UI.rp = null; UI.rtext = ''; } catch (e) { toast(e.message); }
  UI.replying = false; await loadForum(); render();
}
const whoLine = (p) => (p.who && p.who.length ? `<div class="wtag ${p.who.includes(S.me) ? 'me' : ''}">${p.who.map((i) => `<b>@${esc(mem(i)?.name || 'someone')}</b>`).join(' ')}</div>` : '');
function tabForum() {
  const d = UI.draft, tg = TAGS.find((t) => t[0] === d.tag);
  let h = `<div class="card composer"><div class="tagrow">${TAGS.map(([k, e, n]) => `<button class="tg ${d.tag === k ? 'on' : ''}" data-tag="${k}">${e} ${n}</button>`).join('')}</div>
    <div class="whorow">${S.members.filter((x) => x.id !== S.me).map((x) => `<button class="wh ${(d.who || []).includes(x.id) ? 'on' : ''}" data-who="${x.id}">@${esc(x.name)}</button>`).join('')}</div>
    <textarea id="f-text" maxlength="600" rows="2" placeholder="${esc(tg ? { win: 'What did you crush today?', gym: 'What did you train?', meal: 'What are you eating? Fibre + protein?', vibe: 'Pump up the squad…', ask: 'Ask the squad anything…', fun: 'Make us smile…' }[tg[0]] : 'Share a win, a photo, some motivation…')}">${esc(d.text)}</textarea>
    ${d.img ? `<div class="thumb"><img src="${d.img}" alt=""><button data-a="f-rmimg" aria-label="Remove photo">✕</button></div>` : ''}
    <div class="row"><label class="btn sec2 sm" for="f-file">📷 Photo</label><input id="f-file" class="vh" type="file" accept="image/*"><span class="grow"></span><button class="btn sm" data-a="f-post" ${UI.posting ? 'disabled' : ''}>${UI.posting ? 'Posting…' : 'Post'}</button></div></div>`;
  h += `<div class="tabs2"><button data-ff="all" class="${UI.ff === 'all' ? 'on' : ''}">All</button><button data-ff="post" class="${UI.ff === 'post' ? 'on' : ''}">💬 Posts</button><button data-ff="act" class="${UI.ff === 'act' ? 'on' : ''}">✅ Activity</button></div>`;
  if (!UI.posts) return h + '<div class="sub" style="text-align:center;padding:30px">Loading…</div>';
  const isPost = (p) => !p.kind || p.kind === 'post';
  const list = UI.posts.filter((p) => p.kind !== 'flag').filter((p) => UI.ff === 'all' || (UI.ff === 'post') === isPost(p));
  if (!list.length) return h + '<div class="empty"><div class="big">💬</div><b>Nothing here yet</b></div>';
  for (const p of list) {
    const m = mem(p.by) || { name: 'Someone', emoji: '👤' }, me = p.by === S.me, canDel = me || mem(S.me).admin;
    const who = me ? 'You' : esc(m.name);
    if (!isPost(p)) {
      const dm = canDel && p.kind !== 'tick' ? `<button class="pdel" data-del="${p.id}" aria-label="Delete">✕</button>` : '';
      if (p.kind === 'award') {
        // a badge gets its own big card: the medal in the badge's colour, who gave it to whom, and why
        const to = mem(p.to) || { name: 'a teammate', emoji: '👤' }, why = (S.awards || []).find((x) => x.id === p.bid)?.m;
        h += `<div class="card bcard" data-k="${p.id}" style="--bc:${esc(p.c)}">${dm}<div class="bk">🏅 Badge awarded · ${ago(p.ts)}</div>
          <button class="medal" data-badge="cus:${p.bid}" aria-label="Open the ${esc(p.t)} badge">${esc(p.e)}</button><div class="bname">${esc(p.t)}</div>
          <div class="bto">${face(to, 'sm')}<span><b>${p.to === S.me ? 'You' : esc(to.name)}</b> got this from ${me ? 'you' : esc(m.name)}</span></div>${why ? `<p class="bwhy">“${esc(why)}”</p>` : ''}${rxRow(p, true)}</div>`;
      } else if (p.kind === 'perfect') {
        h += `<div class="card gold" data-k="${p.id}"><div class="ph">${face(m)}<span class="tt"><b>${who} finished everything today! 💯</b><span class="sub" style="display:block">${p.n ? `All ${p.n} habits done · ` : ''}${ago(p.ts)}</span></span></div>${rxRow(p, false)}${replyBlock(p)}</div>`;
      } else {
        const line = p.kind === 'tick' ? `did <b>${esc(p.e)} ${esc(p.t)}</b>${p.sq ? '' : ' <span class="own">own habit</span>'}`
          : p.kind === 'pass' ? 'is taking a <b>😴 rest day</b> — streak safe'
          : p.kind === 'habit' ? `added a new habit: <b>${esc(p.e)} ${esc(p.t)}</b> ${p.hk === 'weekly' ? `(${p.perWeek}×/week)` : p.hk === 'once' ? '(one-time quest)' : '(daily)'}`
          : '';
        h += `<div class="card ev ${p.kind}" data-k="${p.id}">${face(m, 'sm')}<div class="evb"><div class="evl"><b>${who}</b> ${line}<span class="sub"> · ${ago(p.ts)}</span></div>${rxRow(p, true)}</div>${dm}</div>`;
      }
      continue;
    }
    const tgi = TAGS.find((t) => t[0] === p.tag), when = ago(p.ts);
    const del = canDel ? `<button class="pdel" data-del="${p.id}" aria-label="Delete post">🗑</button>` : '';
    const txt = p.text ? esc(p.text).replace(/\n/g, '<br>') : '';
    if (p.img || p.expired) {
      // PHOTO post
      h += `<div class="card post photo" data-k="${p.id}"><div class="ph">${face(m)}<span class="tt"><b>${esc(m.name)}</b><span class="sub" style="display:block">${when}</span></span>${tgi ? `<span class="tagchip">${tgi[1]} ${tgi[2]}</span>` : ''}${del}</div>
        ${p.img && !UI.gone?.has(p.id) && Date.now() + offset - p.ts < 7 * 864e5 ? `<img class="pimg" data-img="${p.id}" src="/api/img?id=${p.id}" loading="lazy" alt="Photo from ${esc(m.name)}" onerror="imgGone(this)">` : '<div class="gone">📷 Photo expired</div>'}
        ${txt ? `<p class="ptext">${txt}</p>` : ''}${whoLine(p)}${rxRow(p, false)}${replyBlock(p)}</div>`;
    } else if (tgi) {
      // CATEGORY post: themed card with artwork
      h += `<div class="card post tagcard t-${p.tag}" data-k="${p.id}"><div class="art">${ART[p.tag]}</div><div class="tcb"><div class="ph">${face(m)}<span class="tt"><b>${esc(m.name)}</b><span class="sub" style="display:block">${when}</span></span>${del}</div>
        <div class="tcat">${tgi[1]} ${tgi[2]}</div><p class="ptext big">${txt}</p>${whoLine(p)}${rxRow(p, false)}${replyBlock(p)}</div></div>`;
    } else {
      // PLAIN text post
      h += `<div class="card post plain" data-k="${p.id}"><div class="ph">${face(m)}<span class="tt"><b>${esc(m.name)}</b><span class="sub" style="display:block">${when}</span></span>${del}</div><p class="ptext">${txt}</p>${whoLine(p)}${rxRow(p, false)}${replyBlock(p)}</div>`;
    }
  }
  return h + (UI.posts.length >= UI.fn ? '<button class="btn sec2 block" data-a="f-more" style="margin-top:6px">Show older</button>' : '');
}
const rxPend = {};
// sends and take-backs go to the server one after another, so an undo can't overtake its tap
let rxChain = Promise.resolve();
let undo = null;
function showUndo(pid, emoji) {
  let bar = $('#undo');
  if (!bar) { bar = document.createElement('div'); bar.id = 'undo'; document.body.appendChild(bar); }
  const same = undo && undo.pid === pid && undo.emoji === emoji;
  if (undo) clearTimeout(undo.t);
  undo = { pid, emoji, n: same ? undo.n + 1 : 1 };
  bar.innerHTML = `<span>You reacted ${esc(emoji)}${undo.n > 1 ? ' ×' + undo.n : ''}</span><button type="button">Undo</button>`;
  bar.querySelector('button').onclick = () => { const u = undo; hideUndo(); unreact(u.pid, u.emoji, u.n); };
  bar.classList.add('on');
  undo.t = setTimeout(hideUndo, 5000);
}
function hideUndo() { if (undo) clearTimeout(undo.t); undo = null; $('#undo')?.classList.remove('on'); }
// take back n of my taps, or all of them when n is left out
function unreact(pid, emoji, n) {
  const p = UI.posts.find((x) => x.id === pid); if (!p) return;
  const k = emoji + '|' + S.me, mine = p.r[k] || 0, take = Math.min(n || mine, mine);
  if (!take) return;
  const r = { ...p.r, [k]: mine - take }; if (!r[k]) delete r[k]; p.r = r;
  // taps not sent yet are simply dropped
  const key = pid + '|' + emoji, unsent = Math.min(rxPend[key] || 0, take);
  if (unsent) { rxPend[key] -= unsent; if (!rxPend[key]) delete rxPend[key]; UI.busy = Math.max(0, UI.busy - unsent); }
  render();
  if (take === unsent) return;
  UI.busy++;
  rxChain = rxChain.then(async () => {
    try { await post({ action: 'forum.unreact', postId: pid, emoji, ...(n ? { n: take - unsent } : {}) }); } catch (e) { toast(e.message); }
    UI.busy = Math.max(0, UI.busy - 1);
    if (UI.busy === 0) { await loadForum(); render(); }
  });
}
function reactTap(pid, emoji) {
  const p = UI.posts.find((x) => x.id === pid); if (!p) return;
  showUndo(pid, emoji);
  const k = emoji + '|' + S.me; p.r = { ...p.r, [k]: (p.r[k] || 0) + 1 };
  buzz(8);
  const key = pid + '|' + emoji;
  rxPend[key] = (rxPend[key] || 0) + 1;
  UI.busy++;
  clearTimeout(rxPend.t); rxPend.t = setTimeout(() => (rxChain = rxChain.then(flushReacts)), 700);
  const btn = document.querySelector(`[data-react="${CSS.escape(key)}"]`);
  if (!btn || !document.querySelector(`[data-rxwho="${CSS.escape(pid)}"]`)) return render(); // new emoji, or first reaction
  document.querySelector(`[data-rxwho="${CSS.escape(pid)}"]`).textContent = rxNames(p);
  if (btn) { const c = btn.querySelector('b'); const n = p.r[k] ? Object.entries(p.r).filter(([kk]) => kk.startsWith(emoji + '|')).reduce((a, [, v]) => a + v, 0) : 0; if (c) c.textContent = n; else btn.insertAdjacentHTML('beforeend', `<b>${n}</b>`); btn.classList.add('on', 'pop'); setTimeout(() => btn.classList.remove('pop'), 120); }
}
async function flushReacts() {
  const batch = Object.entries(rxPend).filter(([k]) => k !== 't'); batch.forEach(([k]) => delete rxPend[k]);
  for (const [key, n] of batch) {
    const [postId, emoji] = key.split('|');
    for (let left = n; left > 0; left -= 60) { try { await post({ action: 'forum.react', postId, emoji, n: Math.min(left, 60) }); } catch (e) { toast(e.message); } }
    UI.busy = Math.max(0, UI.busy - n);
  }
  if (UI.busy === 0) { await loadForum(); render(); }
}
function resizeForum(file) {
  return new Promise((ok, no) => {
    const img = new Image(), u = URL.createObjectURL(file);
    img.onload = () => {
      const draw = (max, q) => {
        const sc = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas');
        c.width = Math.round(img.width * sc); c.height = Math.round(img.height * sc);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        return c.toDataURL('image/jpeg', q);
      };
      let max = 720, q = 0.68, out = draw(max, q);
      while (out.length > 60000 && (q > 0.4 || max > 400)) { if (q > 0.4) q -= 0.07; else max -= 80; out = draw(max, q); }
      URL.revokeObjectURL(u);
      out.length > 120000 ? no(new Error('Photo is too large')) : ok(out);
    };
    img.onerror = () => no(new Error('Could not read that photo'));
    img.src = u;
  });
}
document.addEventListener('click', (e) => { if (e.target.closest('label[for="f-file"], label[for="p-photo"]')) { UI.picking = Date.now(); setTimeout(() => { if (Date.now() - UI.picking > 119000) UI.picking = 0; }, 120000); } }, true);
document.addEventListener('input', (e) => { if (e.target.id === 'f-text') UI.draft.text = e.target.value; if (e.target.id === 'rp-text') UI.rtext = e.target.value;
  if (e.target.id === 'fd-text' && UI.fd) foodTyped(e.target.value);
  const fi = e.target.dataset?.fi; if (fi && UI.fd?.prev) { const [k, i] = fi.split('|'); UI.fd.prev[+i][k] = Math.max(0, +e.target.value || 0); drawFoot(); } });
document.addEventListener('keydown', (e) => { if (e.target.id === 'fd-text' && e.key === 'Enter') { e.preventDefault(); commitFood(); } });
document.addEventListener('keydown', (e) => { if (e.target.id === 'rp-text' && e.key === 'Enter') { e.preventDefault(); sendReply(); } });
document.addEventListener('change', async (e) => {
  if (e.target.id !== 'f-file') return;
  UI.picking = 0;
  const f = e.target.files && e.target.files[0]; if (!f) return;
  toast('Preparing photo…');
  try { UI.draft.img = await resizeForum(f); render(); } catch (er) { toast(er.message); }
});
async function submitPost() {
  const d = UI.draft; if (UI.posting || (!d.text.trim() && !d.img)) { if (!UI.posting) toast('Write something or add a photo'); return; }
  UI.posting = true; render();
  try { await post({ action: 'forum.post', text: d.text, img: d.img, tag: d.tag, who: d.who || [] }); UI.draft = { text: '', img: '', tag: '', who: [] }; toast('Posted 🎉'); }
  catch (e) { toast(e.message); }
  UI.posting = false; await loadForum(); await refresh(true);
}

// ---------- events ----------
document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-tab],[data-toggle],[data-a],[data-open],[data-cheer],[data-nudge],[data-edit],[data-lb],[data-auth],[data-showpw],[data-sel],[data-react],[data-del],[data-img],[data-ff],[data-tag],[data-rp],[data-fd],[data-rall],[data-rdel],[data-who],[data-rxadd],[data-rxwho],[data-badge],[data-award]');
  if (!t || e.target.closest('.scrim') || e.target.closest('.full')) return;
  const d = t.dataset;
  if (d.auth) { UI.auth = d.auth; render(); }
  else if (d.showpw !== undefined) { const i = t.parentElement.querySelector('input'); i.type = i.type === 'password' ? 'text' : 'password'; t.textContent = i.type === 'password' ? 'Show' : 'Hide'; }
  else if (d.tab) {
    UI.tab = d.tab;
    history.replaceState(null, '', '/'); render(); scrollTo(0, 0);
    if (UI.tab === 'forum') { markForumSeen(); loadForum(); }
    if (UI.tab === 'food' && S?.food && !S.food.body && !LS.getItem('ss_body')) { LS.setItem('ss_body', '1'); bodySheet(); }
  }
  else if (d.fd) foodAct(d.fd);
  else if (d.rp) { UI.rp = d.rp; UI.rtext = ''; render(); document.getElementById('rp-text')?.focus(); }
  else if (d.rall) { UI.rall[d.rall] = true; render(); }
  else if (d.rdel) { const [pid, rid] = d.rdel.split('|'); post({ action: 'forum.rdelete', postId: pid, replyId: rid }).then(() => loadForum()).catch((er) => toast(er.message)); }
  else if (d.ff) { UI.ff = d.ff; render(); }
  else if (d.badge) openBadge(d.badge);
  else if (d.award) awardSheet(d.award);
  else if (d.who) { const w = UI.draft.who || (UI.draft.who = []), i = w.indexOf(d.who); if (i < 0) w.push(d.who); else w.splice(i, 1); render(); }
  else if (d.tag) { UI.draft.tag = UI.draft.tag === d.tag ? '' : d.tag; render(); }
  else if (d.rxadd) reactPicker(d.rxadd);
  else if (d.rxwho) reactWho(d.rxwho);
  else if (d.react) { const [pid, em] = d.react.split('|'); reactTap(pid, em); }
  else if (d.img) { openSheet(`<img src="/api/img?id=${esc(d.img)}" style="width:100%;border-radius:14px;display:block"><button class="btn sec2 block" id="i-x" style="margin-top:12px">Close</button>`, (x) => { $('#i-x', x).onclick = closeSheet; }); }
  else if (d.del) { if (confirm('Delete this post?')) post({ action: 'forum.delete', postId: d.del }).then(() => { UI.posts = UI.posts.filter((x) => x.id !== d.del); render(); }).catch((er) => toast(er.message)); }
  else if (d.toggle) {
    const id = d.toggle, on = !S.day[S.me].done[id];
    S.day[S.me].done = { ...S.day[S.me].done };
    if (on) S.day[S.me].done[id] = Date.now(); else delete S.day[S.me].done[id];
    if (hab(id).kind === 'once') { S.once[S.me] = { ...S.once[S.me] }; if (on) S.once[S.me][id] = S.today; else delete S.once[S.me][id]; }
    buzz(); checkPerfect(); render();
    queue(async () => { await post({ action: 'toggle', habitId: id, on, req: V.ev.roster[S.me] || [] }); });
  }
  else if (d.sel) { UI.sel = d.sel; render(); }
  else if (d.cheer) { const [tid, em] = d.cheer.split('|'); S.day[S.me].cheers = { ...S.day[S.me].cheers, [tid]: em }; render(); buzz(); queue(async () => { await post({ action: 'cheer', targetId: tid, emoji: em }); toast('Cheer sent ' + em); }); }
  else if (d.nudge) queue(async () => { await post({ action: 'nudge', targetId: d.nudge }); toast('Nudge sent 👋'); });
  else if (d.edit) habitSheet(d.edit);
  else if (d.lb) { UI.lb = d.lb; render(); }
  else if (d.a === 'share') shareWin();
  else if (d.a === 'result') shareResult();
  else if (d.a === 'f-post') submitPost();
  else if (d.a === 'rp-send') sendReply();
  else if (d.a === 'f-more') { UI.fn = Math.min(300, UI.fn + 60); loadForum(); }
  else if (d.a === 'f-rmimg') { UI.draft.img = ''; render(); }
  else if (d.a === 'help') tour();
  else if (d.a === 'settings') { UI.back = UI.tab; UI.tab = 'settings'; render(); scrollTo(0, 0); pushStatus().then(render); }
  else if (d.a === 'newhabit') habitSheet();
  else if (d.a === 'pass-on') { if (confirm('Use a rest pass today? Today is excused and your streak stays safe.')) post({ action: 'pass', on: true }).then(() => refresh(true)).catch((er) => toast(er.message)); }
  else if (d.a === 'pass-off') post({ action: 'pass', on: false }).then(() => refresh(true)).catch((er) => toast(er.message));
});

document.addEventListener('submit', async (e) => {
  const f = e.target.closest('form[data-form]'); if (!f) return;
  e.preventDefault();
  const kind = f.dataset.form, v = Object.fromEntries(new FormData(f));
  const btn = f.querySelector('button.btn'), label = btn.textContent, err = $('#err');
  btn.disabled = true; btn.textContent = 'One moment…'; err.textContent = '';
  try {
    const r = await post({ action: kind, ...v });
    token = r.token; LS.setItem('ss_token', token);
    await refresh(true);
  } catch (er) {
    err.textContent = er.message || 'Something went wrong — please try again';
    err.scrollIntoView({ block: 'center', behavior: 'smooth' });
    btn.disabled = false; btn.textContent = label;
  }
});

document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
setInterval(() => { if (!document.hidden && S) refresh(); }, 60000);

// ---------- links from notifications ----------
let wanted = new URLSearchParams(location.search).get('post'); // the post to jump to
let jumping = false;
async function goToPost() {
  if (!wanted || jumping || !S || UI.flow) return;
  const id = wanted; jumping = true;
  try {
    closeSheet();
    UI.tab = 'forum'; UI.ff = 'all'; UI.rall[id] = true;
    history.replaceState(null, '', '/');
    await loadForum();
    if (UI.posts && !UI.posts.some((p) => p.id === id) && UI.fn < 300) { UI.fn = 300; await loadForum(); } // an older one
    render();
    const find = () => document.querySelector(`#app [data-k="${CSS.escape(id)}"]`);
    const el = find();
    if (!el) { if (UI.posts?.length) { wanted = null; toast('That post is gone'); } return; }
    wanted = null; markForumSeen();
    const show = () => find()?.scrollIntoView({ block: 'start' });
    show(); setTimeout(show, 500); // again once photos above have taken their space
    el.classList.add('found'); setTimeout(() => find()?.classList.remove('found'), 2600);
  } finally { jumping = false; }
}
function openLink(url) {
  const q = new URL(url, location.origin).searchParams, tab = q.get('tab') || 'today';
  if (['today', 'squad', 'forum', 'board', 'food'].includes(tab)) UI.tab = tab;
  wanted = q.get('post');
  if (wanted) return goToPost();
  closeSheet(); if (S) { render(); scrollTo(0, 0); if (UI.tab === 'forum') loadForum(); }
}
// a link the service worker saved when a notification was tapped (ignored after 5 minutes)
async function takeSavedLink() {
  try {
    const c = await caches.open('ss-link'), r = await c.match('/_link');
    if (!r) return;
    await c.delete('/_link');
    const { url, at } = await r.json();
    if (Date.now() - at < 5 * 60000) openLink(url);
  } catch {}
}
if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', (e) => { if (e.data?.open) { caches.delete('ss-link'); openLink(e.data.open); } });
document.addEventListener('visibilitychange', () => { if (!document.hidden) takeSavedLink(); });
takeSavedLink();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
refresh(true);

// Never fail silently: surface unexpected errors on screen.
window.addEventListener('error', (e) => toast('Something went wrong: ' + (e.message || 'unknown error')));
window.addEventListener('unhandledrejection', (e) => toast('Something went wrong: ' + (e.reason?.message || 'unknown error')));

document.addEventListener('mousedown', (e) => { if (e.target.closest('.sug button, .caps button, .qrow button, #fd-foot button')) e.preventDefault(); });

// the food entry lives in a bottom sheet, which the main click handler ignores
function applySug(name) { const ta = $('#fd-text'); if (!ta) return; foodTyped(applySuggestion(ta.value, name)); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }
document.addEventListener('click', (e) => {
  const b = e.target.closest('.scrim [data-fd], .scrim [data-fs]');
  if (!b) return;
  if (b.dataset.fs) applySug(b.dataset.fs); else foodAct(b.dataset.fd);
});
