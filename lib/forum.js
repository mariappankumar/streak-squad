// Squad forum: posts with an optional photo, and unlimited multi-reactions.
import crypto from 'node:crypto';
import { store } from './store.js';

export const REACTIONS = ['👏', '🔥', '💪', '❤️', '😂', '🫡'];
export const TAGS = ['win', 'meal', 'gym', 'vibe', 'ask', 'fun'];
// Storage budget: the database allows ~64 MB. Photos are ~100 KB each, so 200 photos is ~20 MB at most.
// Older photos expire (the post stays) so we can never run out of space.
const MAX_POSTS = 700, MAX_PHOTOS = 200, MAX_IMG = 120000;
const PHOTO_DAYS = 7, IMG_TTL = PHOTO_DAYS * 86400; // photos delete themselves after a week
const rid = (n) => crypto.randomBytes(n).toString('hex');
const clean = (s, n) => String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ' ').trim().slice(0, n);
const fail = (status, message) => Object.assign(new Error(message), { status });
const FP = 'forum-posts', FR = 'forum-react', FRE = 'forum-replies';
const K = { img: (id) => `img/${id}.json`, meta: 'forum-meta.json' };

export async function forumFeed(n = 60) {
  const ids = await store.lrange('forum', Math.max(20, Math.min(300, n)));
  const [posts, all, res] = await Promise.all([store.hmget(FP, ids), store.hgetall(FR), store.hmget(FRE, ids)]);
  const rx = {};
  for (const [k, v] of Object.entries(all)) { const [pid, e, m] = k.split('|'); (rx[pid] ||= {})[e + '|' + m] = Number(v); }
  return ids.map((id, i) => posts[i] && { ...posts[i], r: rx[id] || {}, re: res[i] || [] }).filter(Boolean);
}

// a custom reaction must be exactly one emoji
const seg = new Intl.Segmenter();
export const isEmoji = (e) => typeof e === 'string' && e.length <= 16 && [...seg.segment(e)].length === 1 && /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(e);
const MAX_KINDS = 20; // different emojis on one post
const rxFields = async (id) => Object.keys(await store.hgetall(FR)).filter((k) => k.startsWith(id + '|'));
async function purge(id) {
  await Promise.all([store.hdel(FP, [id]), store.hdel(FRE, [id]), store.hdel(FR, await rxFields(id)), store.del(K.img(id))]);
}
async function put(id, post, memberIds) {
  await store.lrem('forum', id);
  await store.hset(FP, id, post);
  await store.lpush('forum', id);
  const tail = await store.lfrom('forum', MAX_POSTS, 100);
  if (tail.length) { for (const t of tail) { await purge(t); await store.lrem('photos', t); } await store.ltrim('forum', MAX_POSTS); }
}
async function drop(id, memberIds) {
  const [p] = await store.hmget(FP, [id]);
  if (!p) return;
  await store.lrem('forum', id);
  if (p.img) await store.lrem('photos', id);
  await purge(id);
}
// Remove photos older than a week (the database also drops the image itself via its TTL), and keep at most MAX_PHOTOS.
export async function trimPhotos() {
  const all = await store.lrange('photos', MAX_PHOTOS + 100);
  const cutoff = Date.now() - IMG_TTL * 1000;
  const old = all.filter((id) => parseInt(id.slice(1, 9), 36) < cutoff);
  const over = [...new Set([...all.slice(MAX_PHOTOS), ...old])];
  if (!over.length) return;
  for (const id of over) {
    await store.del(K.img(id));
    const [p] = await store.hmget(FP, [id]);
    if (p) await store.hset(FP, id, { ...p, img: false, expired: true });
  }
  for (const id of over) await store.lrem('photos', id);
}

export async function forumAct(a, body, me, config, sendPush) {
  const ids = config.members.map((m) => m.id);
  switch (a) {
    case 'forum.post': {
      const text = clean(body.text, 600);
      const img = typeof body.img === 'string' ? body.img : '';
      if (img && (!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(img) || img.length > MAX_IMG)) throw fail(400, 'That photo is too big — try another one');
      if (!text && !img) throw fail(400, 'Write something or add a photo');
      const id = 'p' + Date.now().toString(36) + rid(6);
      const who = [...new Set(Array.isArray(body.who) ? body.who : [])].filter((x) => x !== me.id && ids.includes(x)).slice(0, 12);
      const post = { id, by: me.id, ts: Date.now(), text, img: !!img, tag: TAGS.includes(body.tag) ? body.tag : null, ...(who.length ? { who } : {}) };
      if (img) { await store.put(K.img(id), { d: img }, IMG_TTL); await store.lpush('photos', id); }
      await put(id, post, ids);
      if (img) await trimPhotos();
      await store.put(K.meta, { last: post.ts, by: me.id });
      if (who.length) await sendPush(who, { title: `🏷️ ${me.name} tagged you`, body: text ? text.slice(0, 100) : '📷 Sent a photo', url: '/?tab=forum&post=' + id, tag: 'tag-' + id });
      await sendPush(ids.filter((m) => m !== me.id && !who.includes(m)), { title: `💬 ${me.name} posted in the forum`, body: text ? text.slice(0, 100) : '📷 Sent a photo', url: '/?tab=forum&post=' + id, tag: 'forum' });
      return { ok: true, id };
    }
    case 'forum.react': {
      const id = clean(body.postId, 40);
      const [post] = await store.hmget(FP, [id]);
      if (!post) throw fail(404, 'That post is gone');
      if (!isEmoji(body.emoji)) throw fail(400, 'Pick a single emoji');
      if (!REACTIONS.includes(body.emoji)) {
        const kinds = new Set((await rxFields(id)).map((k) => k.split('|')[1]));
        if (!kinds.has(body.emoji) && kinds.size >= MAX_KINDS) throw fail(400, 'This post has enough different emojis');
      }
      const n = Math.max(1, Math.min(60, parseInt(body.n, 10) || 1));
      const total = await store.hincr(FR, `${id}|${body.emoji}|${me.id}`, n);
      return { ok: true, total };
    }
    case 'forum.unreact': {
      // takes back my own taps only: n of them, or all of them when n is left out
      const id = clean(body.postId, 40);
      if (!isEmoji(body.emoji)) throw fail(400, 'Pick a single emoji');
      const field = `${id}|${body.emoji}|${me.id}`;
      const mine = Number((await store.hgetall(FR))[field] || 0);
      const n = Math.max(0, parseInt(body.n, 10) || mine);
      if (mine && n >= mine) await store.hdel(FR, [field]);
      else if (mine && n) await store.hincr(FR, field, -n);
      return { ok: true, total: Math.max(0, mine - n) };
    }
    case 'forum.reply': {
      const id = clean(body.postId, 40), text = clean(body.text, 300);
      if (!text) throw fail(400, 'Write a reply first');
      const [post] = await store.hmget(FP, [id]);
      if (!post) throw fail(404, 'That post is gone');
      const [cur] = await store.hmget(FRE, [id]);
      const list = Array.isArray(cur) ? cur : [];
      if (list.length >= 100) throw fail(400, 'This thread is full');
      const rep = { id: 'r' + Date.now().toString(36) + rid(3), by: me.id, ts: Date.now(), text };
      list.push(rep);
      await store.hset(FRE, id, list);
      await store.put(K.meta, { last: rep.ts, by: me.id });
      const who = [...new Set([post.by, ...list.slice(0, -1).map((r) => r.by)])].filter((m) => m !== me.id && ids.includes(m));
      if (who.length) await sendPush(who, { title: `↩️ ${me.name} replied`, body: text.slice(0, 100), url: '/?tab=forum&post=' + id, tag: 'reply-' + id });
      return { ok: true, id: rep.id };
    }
    case 'forum.rdelete': {
      const id = clean(body.postId, 40), rid_ = clean(body.replyId, 40);
      const [cur] = await store.hmget(FRE, [id]);
      const r = (cur || []).find((x) => x.id === rid_);
      if (!r) return { ok: true };
      if (r.by !== me.id && !me.admin) throw fail(403, 'You can only delete your own replies');
      await store.hset(FRE, id, cur.filter((x) => x.id !== rid_));
      return { ok: true };
    }
    case 'forum.delete': {
      const id = clean(body.postId, 40);
      const [post] = await store.hmget(FP, [id]);
      if (!post) return { ok: true };
      if (post.by !== me.id && !me.admin) throw fail(403, 'You can only delete your own posts');
      await drop(id, ids);
      return { ok: true };
    }
  }
  throw fail(400, 'Unknown action');
}

export const forumImage = async (id) => (/^p[a-z0-9]{8,30}$/.test(id) ? (await store.get(K.img(id)))?.d || null : null);
export const forumMeta = async () => (await store.get(K.meta)) || null;

// ---- activity log: every tick, perfect day, rest day, new habit and flag lands in the feed as a small entry ----
export async function forumLog(ev, sendPush) {
  const { me, config, today } = ev, ids = config.members.map((m) => m.id);
  const has = async (id) => (await store.hmget(FP, [id]))[0];
  if (ev.type === 'tick') {
    const { h, on, perfect, total } = ev;
    const id = `t${today}-${me.id}-${h.id}`;
    if (on) { if (!(await has(id))) await put(id, { id, kind: 'tick', by: me.id, ts: Date.now(), day: today, e: h.emoji, t: h.title, sq: h.scope === 'squad' }, ids); }
    else await drop(id, ids);
    const pid = `k${today}-${me.id}`;
    if (perfect) {
      if (!(await has(pid))) {
        await put(pid, { id: pid, kind: 'perfect', by: me.id, ts: Date.now(), day: today, n: total }, ids);
        await sendPush(ids.filter((m) => m !== me.id), { title: `💯 ${me.name} finished everything today`, body: 'Perfect day! Drop a 👏 in the forum.', url: '/?tab=forum&post=' + pid, tag: 'perfect-' + me.id });
      }
    } else await drop(pid, ids);
  } else if (ev.type === 'pass') {
    const id = `s${today}-${me.id}`;
    if (ev.on) await put(id, { id, kind: 'pass', by: me.id, ts: Date.now(), day: today }, ids); else await drop(id, ids);
  } else if (ev.type === 'habit') {
    const id = `h${ev.h.id}`;
    await put(id, { id, kind: 'habit', by: me.id, ts: Date.now(), e: ev.h.emoji, t: ev.h.title, hk: ev.h.kind, perWeek: ev.h.perWeek }, ids);
  } else if (ev.type === 'award') {
    const id = `w${ev.award.id}`;
    await put(id, { id, kind: 'award', by: me.id, to: ev.award.to, ts: Date.now(), e: ev.award.e, t: ev.award.t, c: ev.award.c, bid: ev.award.id }, ids);
  } else if (ev.type === 'unaward') {
    await drop(`w${ev.bid}`, ids);
  } else if (ev.type === 'flag') {
    const id = `g${today}-${me.id}-${ev.to}-${ev.h.id}`;
    if (ev.on) { if (!(await has(id))) await put(id, { id, kind: 'flag', by: me.id, to: ev.to, ts: Date.now(), day: today, e: ev.h.emoji, t: ev.h.title }, ids); }
    else await drop(id, ids);
  }
}
