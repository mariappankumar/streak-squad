import crypto from 'node:crypto';
import webpush from 'web-push';
import * as L from '../public/logic.js';
import { THEMES } from '../public/themes.js';
import { store } from './store.js';
import { forumAct, forumMeta, forumLog, trimPhotos } from './forum.js';

const SALT = process.env.AUTH_SALT || 'streak-squad';
const sha = (s) => crypto.createHash('sha256').update(SALT + String(s)).digest('hex');
const rid = (n = 4) => crypto.randomBytes(n).toString('hex');
const P = {
  awards: 'awards.json',
  config: 'config.json',
  summary: 'summary.json',
  member: (i) => `member/${i}.json`,
  day: (d, i) => `day/${d}/${i}.json`,
};

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const bad = (m, s = 400) => { throw new HttpError(s, m); };
const clean = (s, n) => String(s ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
const HEX = /^#[0-9a-f]{6}$/i;

// Squad goals every squad starts with (the admin can edit them).
const SQUAD_GOALS = [
  { emoji: '🏋️', title: 'Strength training', kind: 'weekly', perWeek: 3 },
  { emoji: '🚶', title: 'Walk 30 mins', kind: 'daily' },
  { emoji: '🥩', title: 'Protein: 1g per KG', kind: 'daily' },
  { emoji: '🥗', title: 'Fibre: 15g per day', kind: 'daily' },
  { emoji: '🧘', title: '15 mins idle - No Device', kind: 'daily' },
];

// ---------- passwords + sessions ----------
const hashPw = (pw, salt) => crypto.scryptSync(String(pw), salt, 32).toString('hex');
function setPassword(mf, pw) {
  if (String(pw || '').length < 6) bad('Password needs at least 6 characters');
  const s = rid(8);
  mf.pw = { s, h: hashPw(pw, s) };
}
const checkPassword = (mf, pw) => {
  if (!mf.pw) return false;
  const a = Buffer.from(hashPw(pw, mf.pw.s)), b = Buffer.from(mf.pw.h);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};
function newSession(member, mf) {
  const secret = rid(16);
  mf.sess = [...(mf.sess || []), sha(secret)].slice(-6);
  return `${member.id}.${secret}`;
}
async function authMember(config, token) {
  const [id, secret] = String(token || '').split('.');
  if (!id || !secret) return null;
  const member = config.members.find((m) => m.id === id);
  if (!member) return null;
  const mf = (await store.get(P.member(id))) || {};
  return (mf.sess || []).includes(sha(secret)) ? member : null;
}
const username = (u) => clean(u, 20).toLowerCase().replace(/[^a-z0-9_.]/g, '');

// ---------- push ----------
let pushReady = null;
function pushOK() {
  if (pushReady !== null) return pushReady;
  const { VAPID_PUBLIC, VAPID_PRIVATE } = process.env;
  if (VAPID_PUBLIC && VAPID_PRIVATE) {
    webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'https://vercel.com', VAPID_PUBLIC, VAPID_PRIVATE);
    pushReady = true;
  } else pushReady = false;
  return pushReady;
}
async function sendPush(memberIds, payload) {
  if (!pushOK()) return;
  await Promise.all(memberIds.map(async (id) => {
    const mf = (await store.get(P.member(id))) || {};
    const subs = mf.subs || [];
    if (!subs.length) return;
    const keep = [];
    await Promise.all(subs.map(async (s) => {
      try { await webpush.sendNotification(s, JSON.stringify(payload), { TTL: 6 * 3600 }); keep.push(s); }
      catch (e) { if (![404, 410].includes(e.statusCode)) keep.push(s); }
    }));
    if (keep.length !== subs.length) {
      const fresh = (await store.get(P.member(id))) || {};
      await store.put(P.member(id), { ...fresh, subs: keep });
    }
  }));
}

const todayOf = (config) => L.dateInTz(new Date(), config.squad.tz);

export async function ensureClosed(config) {
  let summary = (await store.get(P.summary)) || L.newSummary(config.squad.created);
  const upto = L.addDays(todayOf(config), -1);
  if (summary.lastClosed >= upto) return summary;
  let n = 0;
  while (summary.lastClosed < upto && n++ < 60) {
    const d = L.addDays(summary.lastClosed, 1);
    const files = {};
    await Promise.all(config.members.map(async (m) => { files[m.id] = (await store.get(P.day(d, m.id))) || {}; }));
    L.closeDay(summary, config, d, files);
  }
  await store.put(P.summary, summary);
  return summary;
}

// The foods this person logs most, from the last three weeks, for one-tap re-adding.
// Most days eaten first, then most recent. Each keeps the nutrition it was last saved with.
function quickFoods(days) {
  const seen = new Map();
  days.forEach((f, ago) => {
    for (const x of [...(f?.food || [])].reverse()) {
      const key = `${x.n}|${x.q}`.toLowerCase();
      const hit = seen.get(key);
      if (!hit) { const { id, ts, plan, ...food } = x; seen.set(key, { ...food, days: new Set([ago]), last: ago }); }
      else hit.days.add(ago);
    }
  });
  return [...seen.values()].sort((a, b) => b.days.size - a.days.size || a.last - b.last).slice(0, 12).map(({ days: d, last, ...x }) => x);
}

// Daily foods live on the member and are part of every day's plan, so nothing has to run at midnight.
// A day file can skip some of them (removed for that day only).
const dayPlan = (f, mf) => [...(mf?.daily || []).filter((x) => !(f?.skip || []).includes(x.id)).map((x) => ({ ...x, daily: true })), ...(f?.plan || [])];

// Adds foods to someone's daily list. Returns the daily food's id, one per food name.
async function dailyBook(day, memberId, list) {
  if (!list.some((x) => x.daily)) return { add: () => null, save: async () => {} };
  const mf = (await store.get(P.member(memberId))) || {};
  mf.daily ||= [];
  const key = (x) => x.n.toLowerCase();
  return {
    add: (x) => {
      let d = mf.daily.find((y) => key(y) === key(x));
      if (!d) {
        if (mf.daily.length >= 15) bad('You can have up to 15 daily foods');
        mf.daily.push((d = { id: 'd' + rid(4), ...x }));
      }
      day.skip = (day.skip || []).filter((id) => id !== d.id);
      return d.id;
    },
    save: () => store.put(P.member(memberId), mf),
  };
}

const publicMember = (m) => ({ id: m.id, username: m.username, name: m.name, emoji: m.emoji, photo: m.photo || null, theme: m.theme || 'classic', color: m.color || null, motto: m.motto || '', joined: m.joined, admin: !!m.admin, tut: !!m.tut });

export async function getMe(token) {
  const config = await store.get(P.config);
  return config ? authMember(config, token) : null;
}

export async function getState(token) {
  const config = await store.get(P.config);
  if (!config) return { exists: false };
  const me = await authMember(config, token);
  if (!me) return { exists: true, squad: { name: config.squad.name, locked: !!config.squad.locked } };
  const summary = await ensureClosed(config);
  const today = todayOf(config);
  const day = {}, once = {};
  const files = await store.getMany(config.members.flatMap((m) => [P.day(today, m.id), P.member(m.id)]));
  config.members.forEach((m, i) => {
    const f = files[i * 2] || {}, mf = files[i * 2 + 1] || {};
    day[m.id] = { done: f.done || {}, flags: {}, cheers: f.cheers || {}, pass: !!f.pass };
    once[m.id] = mf.onceDone || {};
  });
  const myIdx = config.members.findIndex((m) => m.id === me.id);
  const past = await store.getMany(Array.from({ length: 20 }, (_, i) => P.day(L.addDays(today, -1 - i), me.id)));
  const myFood = { quick: quickFoods([files[myIdx * 2], ...past]), daily: files[myIdx * 2 + 1]?.daily || [], items: files[myIdx * 2]?.food || [], plan: dayPlan(files[myIdx * 2], files[myIdx * 2 + 1]), w: files[myIdx * 2 + 1]?.weight || null, body: files[myIdx * 2 + 1]?.body || null };
  return {
    exists: true,
    food: myFood,
    now: Date.now(),
    today,
    squad: { name: config.squad.name, tz: config.squad.tz, created: config.squad.created, locked: !!config.squad.locked },
    me: me.id,
    members: config.members.map(publicMember),
    habits: config.habits,
    summary,
    day,
    once,
    forum: await forumMeta(),
    awards: ((await store.get(P.awards)) || { list: [] }).list.slice(0, 120),
    vapid: pushOK() ? process.env.VAPID_PUBLIC : null,
  };
}

function profileFields(m, b) {
  const name = clean(b.name, 20);
  if (name) m.name = name;
  if (b.theme && THEMES[b.theme]) m.theme = b.theme;
  if (b.emoji !== undefined) m.emoji = clean(b.emoji, 8) || m.emoji || '🔥';
  if (HEX.test(b.color || '')) m.color = b.color.toLowerCase(); else if (b.color === null || b.theme && b.theme !== 'custom') m.color = null;
  if (b.motto !== undefined) m.motto = clean(b.motto, 60);
  if (b.photo === null) delete m.photo;
  else if (typeof b.photo === 'string') {
    if (!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(b.photo) || b.photo.length > 24000) bad('That photo is too big');
    m.photo = b.photo;
  }
}

export async function act(body) {
  const a = body.action;
  let config = await store.get(P.config);

  // ----- sign up / log in (no session needed) -----
  if (a === 'signup') {
    const uname = username(body.username);
    if (uname.length < 3) bad('Username needs 3+ letters or numbers');
    if (String(body.password || '').length < 6) bad('Password needs at least 6 characters');
    const name = clean(body.name, 20) || uname;
    const first = !config;
    if (first) {
      const tz = 'Asia/Kolkata';
      config = { squad: { name: 'Our Squad', tz, created: L.dateInTz(new Date(), tz) }, members: [], habits: [] };
    } else {
      if (config.squad.locked) bad('Sign-ups are closed. Ask the squad admin to open them.', 403);
      if (config.members.length >= 12) bad('The squad is full');
    }
    if (config.members.some((m) => m.username === uname)) bad('That username is taken — try logging in instead');
    const member = { id: 'm' + rid(3), username: uname, name, emoji: '🔥', theme: 'classic', joined: todayOf(config), admin: first };
    config.members.push(member);
    if (first) {
      for (const g of SQUAD_GOALS) config.habits.push({ id: 'h' + rid(3), ...g, scope: 'squad', assignees: ['*'], from: member.joined, by: member.id });
    }
    const mf = {};
    setPassword(mf, body.password);
    const token = newSession(member, mf);
    await store.put(P.member(member.id), mf);
    await store.put(P.config, config);
    return { ok: true, token };
  }

  if (!config) bad('No squad yet', 404);

  if (a === 'login') {
    const member = config.members.find((m) => m.username === username(body.username));
    const mf = member ? (await store.get(P.member(member.id))) || {} : {};
    const recent = (mf.fails || []).filter((t) => Date.now() - t < 15 * 60000);
    if (recent.length >= 8) bad('Too many tries — wait 15 minutes', 429);
    if (!member || !checkPassword(mf, body.password)) {
      if (member) { mf.fails = [...recent, Date.now()]; await store.put(P.member(member.id), mf); }
      bad('Wrong username or password', 401);
    }
    mf.fails = [];
    const token = newSession(member, mf);
    await store.put(P.member(member.id), mf);
    return { ok: true, token };
  }

  if (a === 'reset') { // locked out: the app owner's recovery key (set in Vercel) resets any account
    const key = process.env.RECOVERY_KEY;
    const member = config.members.find((m) => m.username === username(body.username));
    if (!key || !member || String(body.key || '') !== key) bad('That recovery key did not match', 403);
    const mf = (await store.get(P.member(member.id))) || {};
    setPassword(mf, body.password);
    mf.sess = []; mf.fails = [];
    const token = newSession(member, mf);
    await store.put(P.member(member.id), mf);
    return { ok: true, token };
  }

  // ----- everything below needs a session -----
  const me = await authMember(config, body.token);
  if (!me) bad('Not signed in', 401);
  const today = todayOf(config);
  const getDay = async () => (await store.get(P.day(today, me.id))) || {};
  const putDay = (f) => store.put(P.day(today, me.id), f);
  const byId = (id) => config.members.find((m) => m.id === id);
  const canEdit = (h) => (h.scope === 'squad' ? me.admin : h.owner === me.id);
  // Food log -> squad goals: Fibre ticks itself at its gram target, Protein at 1 g per kg of body weight.
  async function foodGoals(f) {
    const tot = (f.food || []).reduce((a, x) => ({ p: a.p + x.p, f: a.f + x.f }), { p: 0, f: 0 });
    const mf = (await store.get(P.member(me.id))) || {};
    const rules = [[/^fibre/i, tot.f, (h) => +(h.title.match(/(\d+)\s*g/i) || [])[1] || 15], [/^protein/i, tot.p, () => mf.weight || 0]];
    const ticked = [];
    f.done ||= {};
    f.auto ||= {};
    for (const [re, have, target] of rules) {
      const h = config.habits.find((x) => x.scope === 'squad' && !x.archived && re.test(x.title) && L.habitActive(x, today) && L.assignedTo(x, me.id));
      const need = h ? target(h) : 0;
      if (!h || !need) continue;
      if (have >= need && !f.done[h.id]) { f.done[h.id] = Date.now(); f.auto[h.id] = 1; ticked.push(h.title); }
      else if (have < need && f.auto[h.id]) { delete f.done[h.id]; delete f.auto[h.id]; }
    }
    for (const t of ticked) { const h = config.habits.find((x) => x.title === t && x.scope === 'squad'); try { await forumLog({ type: 'tick', me, config, today, h, on: true, total: 0, perfect: false }, sendPush); } catch {} }
    return ticked;
  }

  const num = (v, max) => Math.max(0, Math.min(max, Math.round((+v || 0) * 10) / 10));
  const more = (x) => Object.fromEntries([['c', 800], ['t', 400], ['s', 400], ['na', 20000]].filter(([key]) => x?.[key] !== undefined).map(([key, max]) => [key, num(x[key], max)]));
  const foodItem = (x) => ({ n: clean(x.n, 40), q: clean(x.q, 20), p: num(x.p, 400), f: num(x.f, 200), k: Math.round(num(x.k, 5000)), ...more(x) });
  const incoming = () => {
    const list = (Array.isArray(body.items) ? body.items : []).slice(0, 15).map((raw) => ({ ...foodItem(raw), ...(raw?.daily ? { daily: true } : {}) })).filter((x) => x.n);
    if (!list.length) bad('Nothing to add');
    return list;
  };

  if (a.startsWith('forum.')) return forumAct(a, body, me, config, sendPush);

  switch (a) {
    case 'logout': {
      const [, secret] = String(body.token).split('.');
      const mf = (await store.get(P.member(me.id))) || {};
      mf.sess = (mf.sess || []).filter((s) => s !== sha(secret));
      await store.put(P.member(me.id), mf);
      return { ok: true };
    }
    case 'toggle': {
      const h = config.habits.find((x) => x.id === body.habitId);
      if (!h) bad('Unknown habit');
      const isOnce = h.kind === 'once';
      const ok = isOnce ? L.onceActive(h, today) && L.assignedTo(h, me.id) : L.habitActive(h, today) && L.assignedTo(h, me.id);
      if (!ok) bad('That task is not on your list today');
      const f = await getDay();
      f.done ||= {};
      if (body.on) f.done[h.id] = Date.now(); else delete f.done[h.id];
      if (f.auto) delete f.auto[h.id];
      await putDay(f);
      if (isOnce) {
        const mf = (await store.get(P.member(me.id))) || {};
        mf.onceDone ||= {};
        if (body.on) mf.onceDone[h.id] = today; else delete mf.onceDone[h.id];
        await store.put(P.member(me.id), mf);
      }
      try {
        const req = (Array.isArray(body.req) ? body.req : []).filter((x) => typeof x === 'string').slice(0, 40);
        await forumLog({ type: 'tick', me, config, today, h, on: !!body.on, total: req.length, perfect: req.length > 0 && req.every((id) => f.done[id]) }, sendPush);
      } catch {}
      return { ok: true };
    }
    case 'food.add': {
      const f = await getDay();
      f.food ||= [];
      const list = incoming();
      if (f.food.length + list.length > 80) bad('That’s a lot of food entries for one day');
      const daily = await dailyBook(f, me.id, list);
      for (const { daily: every, ...x } of list) {
        const id = every ? daily.add(x) : null;
        // a daily food eaten now also ticks today's copy, so it isn't listed twice
        f.food.push({ id: 'f' + rid(4), ts: Date.now(), ...x, ...(id && !f.food.some((y) => y.plan === id) ? { plan: id } : {}) });
      }
      await daily.save();
      const ticked = await foodGoals(f);
      await putDay(f);
      return { ok: true, ticked };
    }
    case 'food.del': {
      const f = await getDay();
      f.food = (f.food || []).filter((x) => x.id !== body.id);
      await foodGoals(f);
      await putDay(f);
      return { ok: true };
    }
    // Day plan: what you intend to eat. Marking an item done logs it as eaten.
    case 'plan.add': {
      const f = await getDay();
      f.plan ||= [];
      const list = incoming();
      if (f.plan.length + list.length > 40) bad('That’s a lot of planned food for one day');
      const daily = await dailyBook(f, me.id, list);
      for (const { daily: every, ...x } of list) {
        if (every) daily.add(x); else f.plan.push({ id: 'p' + rid(4), ...x });
      }
      await daily.save();
      await putDay(f);
      return { ok: true };
    }
    case 'plan.toggle': {
      const f = await getDay();
      const item = dayPlan(f, await store.get(P.member(me.id))).find((x) => x.id === body.id);
      if (!item) bad('That item is not in today’s plan');
      f.food ||= [];
      const logged = f.food.some((x) => x.plan === item.id);
      if (body.on && !logged) {
        if (f.food.length >= 80) bad('That’s a lot of food entries for one day');
        const { id, daily, ...food } = item;
        f.food.push({ id: 'f' + rid(4), ts: Date.now(), ...food, plan: id });
      } else if (!body.on) f.food = f.food.filter((x) => x.plan !== item.id);
      const ticked = await foodGoals(f);
      await putDay(f);
      return { ok: true, ticked };
    }
    case 'plan.del': {
      // Removing a plan item keeps anything already logged as eaten.
      const f = await getDay();
      f.plan = (f.plan || []).filter((x) => x.id !== body.id);
      const mf = await store.get(P.member(me.id));
      if ((mf?.daily || []).some((x) => x.id === body.id)) f.skip = [...new Set([...(f.skip || []), body.id])]; // today only
      await putDay(f);
      return { ok: true };
    }
    case 'food.daily': {
      // Stop repeating a daily food. It stays on today's list.
      const f = await getDay();
      const mf = (await store.get(P.member(me.id))) || {};
      const item = (mf.daily || []).find((x) => x.id === body.id);
      if (!item) return { ok: true };
      mf.daily = mf.daily.filter((x) => x !== item);
      if (!(f.skip || []).includes(item.id)) (f.plan ||= []).unshift(item);
      await store.put(P.member(me.id), mf);
      await putDay(f);
      return { ok: true };
    }
    case 'food.profile': {
      // Body details for daily food limits. Kept on the member's private record.
      const w = Math.round(+body.w * 10) / 10, h = Math.round(+body.h), age = Math.round(+body.age);
      if (!(w >= 25 && w <= 250)) bad('Enter your weight in kg (25–250)');
      if (!(h >= 100 && h <= 230)) bad('Enter your height in cm (100–230)');
      if (!(age >= 10 && age <= 100)) bad('Enter your age');
      const pick = (v, list) => (list.includes(v) ? v : bad('Choose every option'));
      const mf = (await store.get(P.member(me.id))) || {};
      mf.weight = w;
      mf.body = { h, age, sex: pick(body.sex, ['m', 'f']), act: pick(body.act, ['low', 'light', 'mid', 'high']), goal: pick(body.goal, ['lose', 'keep', 'gain']) };
      await store.put(P.member(me.id), mf);
      const f = await getDay();
      const ticked = await foodGoals(f);
      await putDay(f);
      return { ok: true, ticked };
    }
    case 'badge.award': {
      const t = byId(body.to);
      if (!t || t.id === me.id) bad('Pick a teammate');
      const title = clean(body.title, 24), emoji = clean(body.emoji, 8) || '🏅', msg = clean(body.msg, 80);
      if (title.length < 2) bad('Give the badge a name');
      const color = HEX.test(body.color || '') ? body.color : '#f59e0b';
      const doc = (await store.get(P.awards)) || { list: [] };
      if (doc.list.filter((x) => x.by === me.id && x.day === today).length >= 5) bad('That’s 5 badges today — save some for tomorrow');
      const award = { id: 'b' + rid(4), by: me.id, to: t.id, ts: Date.now(), day: today, e: emoji, t: title, c: color, m: msg };
      doc.list.unshift(award); doc.list = doc.list.slice(0, 200);
      await store.put(P.awards, doc);
      try { await forumLog({ type: 'award', me, config, today, award }, sendPush); } catch {}
      await sendPush([t.id], { title: `🏅 ${me.name} gave you a badge`, body: `${emoji} ${title}${msg ? ' — ' + msg : ''}`, url: '/?tab=board', tag: 'badge-' + award.id });
      return { ok: true, id: award.id };
    }
    case 'badge.remove': {
      const doc = (await store.get(P.awards)) || { list: [] };
      const a = doc.list.find((x) => x.id === body.id);
      if (!a) return { ok: true };
      if (a.by !== me.id && !me.admin) bad('Only the creator or the admin can remove this', 403);
      doc.list = doc.list.filter((x) => x.id !== a.id);
      await store.put(P.awards, doc);
      try { await forumLog({ type: 'unaward', me, config, today, bid: a.id }, sendPush); } catch {}
      return { ok: true };
    }
    case 'cheer': {
      const t = byId(body.targetId);
      if (!t || t.id === me.id) bad('Pick a teammate');
      const emoji = clean(body.emoji, 4) || '🔥';
      const f = await getDay();
      f.cheers ||= {};
      const was = f.cheers[t.id];
      f.cheers[t.id] = emoji;
      await putDay(f);
      if (was !== emoji) await sendPush([t.id], { title: `${emoji} ${me.name} is cheering you on`, body: 'Keep going — your squad is watching.', url: '/', tag: 'cheer-' + me.id });
      return { ok: true };
    }
    case 'nudge': {
      const t = byId(body.targetId);
      if (!t || t.id === me.id) bad('Pick a teammate');
      const f = await getDay();
      f.nudges ||= {};
      if (Date.now() - (f.nudges[t.id] || 0) < 20 * 60 * 1000) bad('Easy — you nudged them a moment ago');
      f.nudges[t.id] = Date.now();
      await putDay(f);
      await sendPush([t.id], { title: `👋 ${me.name} nudged you`, body: 'You still have tasks left today. Your squad is waiting.', url: '/', tag: 'nudge-' + me.id });
      return { ok: true };
    }
    case 'pass': {
      const f = await getDay();
      if (body.on) {
        const summary = (await store.get(P.summary)) || L.newSummary(config.squad.created);
        const bank = summary.tot[me.id]?.passes ?? 1;
        if (bank < 1) bad('No rest passes banked — earn one with a perfect week');
        f.pass = true;
      } else delete f.pass;
      await putDay(f);
      try { await forumLog({ type: 'pass', me, config, today, on: !!body.on }, sendPush); } catch {}
      return { ok: true };
    }
    case 'habit.save': {
      const x = body.habit || {};
      const title = clean(x.title, 60);
      if (!title) bad('Give the habit a name');
      const kind = ['daily', 'weekly', 'once'].includes(x.kind) ? x.kind : 'daily';
      const upd = { title, emoji: clean(x.emoji, 4) || '✅', kind, perWeek: kind === 'weekly' ? Math.min(7, Math.max(1, +x.perWeek || 3)) : undefined, due: kind === 'once' && /^\d{4}-\d{2}-\d{2}$/.test(x.due || '') ? x.due : null };
      if (x.id) {
        const h = config.habits.find((k) => k.id === x.id);
        if (!h) bad('Unknown habit');
        if (!canEdit(h)) bad('Only ' + (h.scope === 'squad' ? 'the squad admin' : 'its owner') + ' can edit this habit', 403);
        Object.assign(h, upd);
      } else {
        const squad = x.scope === 'squad';
        if (squad && !me.admin) bad('Only the squad admin can add squad goals', 403);
        if (config.habits.filter((h) => !h.archived && h.owner === me.id).length >= 25) bad('That’s a lot of habits — archive some first');
        const nh = { id: 'h' + rid(3), ...upd, scope: squad ? 'squad' : 'personal', owner: squad ? undefined : me.id, assignees: squad ? ['*'] : [me.id], from: today, by: me.id };
        config.habits.push(nh);
        await store.put(P.config, config);
        try { await forumLog({ type: 'habit', me, config, today, h: nh }, sendPush); } catch {}
      }
      await store.put(P.config, config);
      return { ok: true };
    }
    case 'habit.archive': {
      const h = config.habits.find((k) => k.id === body.id);
      if (!h) bad('Unknown habit');
      if (!canEdit(h)) bad('You can’t archive this habit', 403);
      h.archived = true; h.archivedOn = today;
      await store.put(P.config, config);
      return { ok: true };
    }
    case 'admin.photo': {
      if (!me.admin) bad('Only the squad admin can do that', 403);
      const m = byId(body.memberId);
      if (!m) bad('Unknown member');
      profileFields(m, { photo: body.photo });
      await store.put(P.config, config);
      return { ok: true };
    }
    case 'profile.save': {
      const m = byId(me.id);
      profileFields(m, body);
      await store.put(P.config, config);
      return { ok: true };
    }
    case 'tut.done': {
      byId(me.id).tut = true;
      await store.put(P.config, config);
      return { ok: true };
    }
    case 'pw.change': {
      const mf = (await store.get(P.member(me.id))) || {};
      if (!checkPassword(mf, body.old)) bad('Current password is wrong', 403);
      setPassword(mf, body.password);
      await store.put(P.member(me.id), mf);
      return { ok: true };
    }
    case 'squad.update': {
      if (!me.admin) bad('Admins only', 403);
      const n = clean(body.name, 30);
      if (n) config.squad.name = n;
      if (typeof body.locked === 'boolean') config.squad.locked = body.locked;
      await store.put(P.config, config);
      return { ok: true };
    }
    case 'admin.remove': {
      if (!me.admin) bad('Admins only', 403);
      const t = byId(body.memberId);
      if (!t || t.id === me.id) bad('Pick a teammate');
      config.members = config.members.filter((m) => m.id !== t.id);
      for (const h of config.habits) if (h.owner === t.id && !h.archived) { h.archived = true; h.archivedOn = today; }
      await store.put(P.config, config);
      await store.del(P.member(t.id));
      return { ok: true };
    }
    case 'admin.reset': {
      if (!me.admin) bad('Admins only', 403);
      const t = byId(body.memberId);
      if (!t || t.id === me.id) bad('Pick a teammate');
      const temp = rid(4);
      const mf = (await store.get(P.member(t.id))) || {};
      setPassword(mf, temp);
      mf.sess = []; mf.fails = [];
      await store.put(P.member(t.id), mf);
      return { ok: true, temp };
    }
    case 'push.subscribe': {
      const s = body.sub;
      if (!s || !s.endpoint || !s.keys) bad('Bad subscription');
      const mf = (await store.get(P.member(me.id))) || {};
      mf.subs = (mf.subs || []).filter((x) => x.endpoint !== s.endpoint);
      mf.subs.push({ endpoint: s.endpoint, keys: s.keys });
      mf.subs = mf.subs.slice(-5);
      await store.put(P.member(me.id), mf);
      return { ok: true };
    }
    case 'push.unsubscribe': {
      const mf = (await store.get(P.member(me.id))) || {};
      mf.subs = (mf.subs || []).filter((x) => x.endpoint !== body.endpoint);
      await store.put(P.member(me.id), mf);
      return { ok: true };
    }
    case 'push.test': {
      await sendPush([me.id], { title: '🔔 Reminders are on', body: 'You will get an evening nudge and a midnight recap.', url: '/', tag: 'test' });
      return { ok: true, push: pushOK() };
    }
    default:
      bad('Unknown action');
  }
}

// ---------- scheduled reminders ----------
export async function cron(job) {
  const config = await store.get(P.config);
  if (!config) return { ok: true, skipped: 'no squad' };
  const summary = await ensureClosed(config);
  const today = todayOf(config);

  if (job === 'close') {
    try { await trimPhotos(); } catch {}
    const y = summary.days[summary.lastClosed];
    const names = Object.fromEntries(config.members.map((m) => [m.id, m]));
    const rows = Object.entries(y?.m || {}).filter(([, r]) => r.a > 0 || r.p);
    const perfect = rows.filter(([, r]) => r.pf).length;
    const missed = rows.filter(([, r]) => !r.pf && !r.p).map(([id]) => names[id]?.name).filter(Boolean);
    const winners = Object.entries(y?.m || {}).filter(([, r]) => r.ww).map(([id, r]) => `${names[id]?.name} ${L.TIERS[r.ww].e}`);
    let body = y
      ? (y.sp ? `Squad perfect day! 🎉 Squad streak: ${summary.squad.streak} 🔥` : `${perfect}/${rows.length} were perfect.${missed.length ? ' Missed: ' + missed.join(', ') + '.' : ''}`)
      : '';
    if (winners.length) body += ` 🏆 Weekly rewards: ${winners.join(', ')}!`;
    await sendPush(config.members.map((m) => m.id), { title: '🌅 Day closed', body: (body + ' A fresh day starts now.').trim(), url: '/?tab=board', tag: 'close' });
    return { ok: true, job, body };
  }

  // evening reminder: finish yours, then review your squad
  const files = {};
  await Promise.all(config.members.map(async (m) => { files[m.id] = (await store.get(P.day(today, m.id))) || {}; }));
  const ev = L.evalDay(config, today, files, {}, summary);
  const left = {};
  for (const m of config.members) { const r = ev.res[m.id]; left[m.id] = r && !r.p ? r.a - r.e : 0; }
  await Promise.all(config.members.map(async (m) => {
    const others = config.members.filter((o) => o.id !== m.id && left[o.id] > 0);
    const mine = left[m.id];
    let title, body = '';
    if (mine > 0) { title = `⏰ ${mine} task${mine > 1 ? 's' : ''} left today`; body = 'The day closes at midnight.'; }
    else { title = '✅ You’re done — now check on your squad'; }
    if (others.length) body += ` ${others.map((o) => o.name).join(', ')} still ${others.length > 1 ? 'have' : 'has'} tasks pending.`;
    else if (mine === 0) body += ' Everyone is done. Send some cheer! 🔥';
    await sendPush([m.id], { title, body: body.trim(), url: '/?tab=squad', tag: 'remind' });
  }));
  return { ok: true, job: 'remind', left };
}
