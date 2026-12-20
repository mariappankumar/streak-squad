// Tiny JSON store.
//  - Upstash Redis (strongly consistent) in production
//  - ./.data on disk for local dev
// Every value is a JSON document addressed by a path-like key.
import fs from 'node:fs/promises';
import path from 'node:path';

const PREFIX = (process.env.DATA_PREFIX || 'dev') + ':';
const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

async function redis(cmds, pipeline) {
  const r = await fetch(pipeline ? `${URL_}/pipeline` : URL_, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify(cmds),
    cache: 'no-store',
  });
  const j = await r.json();
  if (!r.ok) throw new Error('store failed: ' + (j.error || r.status));
  return j;
}

const redisStore = {
  async get(p) {
    const { result } = await redis(['GET', PREFIX + p]);
    return result ? JSON.parse(result) : null;
  },
  async put(p, obj, ttl) {
    await redis(ttl ? ['SET', PREFIX + p, JSON.stringify(obj), 'EX', ttl] : ['SET', PREFIX + p, JSON.stringify(obj)]);
  },
  async del(p) {
    await redis(['DEL', PREFIX + p]);
  },
  async getMany(paths) {
    if (!paths.length) return [];
    const res = await redis(paths.map((p) => ['GET', PREFIX + p]), true);
    return res.map((x) => (x.result ? JSON.parse(x.result) : null));
  },
  // lists (newest first) and counters (hashes)
  async lpush(list, id) { await redis(['LPUSH', PREFIX + list, id]); },
  async lrange(list, n) {
    const { result } = await redis(['LRANGE', PREFIX + list, 0, n - 1]);
    return result || [];
  },
  async lfrom(list, start, count) {
    const { result } = await redis(['LRANGE', PREFIX + list, start, start + count - 1]);
    return result || [];
  },
  async ltrim(list, n) { await redis(['LTRIM', PREFIX + list, 0, n - 1]); },
  // hashes of JSON documents (one command to read many)
  async hset(key, field, obj) { await redis(['HSET', PREFIX + key, field, JSON.stringify(obj)]); },
  async hmget(key, fields) {
    if (!fields.length) return [];
    const { result } = await redis(['HMGET', PREFIX + key, ...fields]);
    return result.map((x) => (x ? JSON.parse(x) : null));
  },
  async hdel(key, fields) { if (fields.length) await redis(['HDEL', PREFIX + key, ...fields]); },
  async hgetall(key) {
    const { result } = await redis(['HGETALL', PREFIX + key]);
    const o = {}, a = result || [];
    for (let i = 0; i < a.length; i += 2) o[a[i]] = a[i + 1];
    return o;
  },
  async lrem(list, id) { await redis(['LREM', PREFIX + list, 0, id]); },
  async hincr(key, field, n) {
    const { result } = await redis(['HINCRBY', PREFIX + key, field, n]);
    return result;
  },
  async hallMany(keys) {
    if (!keys.length) return [];
    const res = await redis(keys.map((k) => ['HGETALL', PREFIX + k]), true);
    return res.map((x) => {
      const o = {}, a = x.result || [];
      for (let i = 0; i < a.length; i += 2) o[a[i]] = Number(a[i + 1]);
      return o;
    });
  },
};

const DIR = path.resolve('.data');
const fileStore = {
  async get(p) {
    try { return JSON.parse(await fs.readFile(path.join(DIR, p), 'utf8')); } catch { return null; }
  },
  async put(p, obj) {
    const f = path.join(DIR, p);
    await fs.mkdir(path.dirname(f), { recursive: true });
    await fs.writeFile(f, JSON.stringify(obj));
  },
  async del(p) { try { await fs.unlink(path.join(DIR, p)); } catch {} },
  async getMany(paths) { return Promise.all(paths.map((p) => this.get(p))); },
  async lpush(list, id) { const a = (await this.get('list/' + list + '.json')) || []; a.unshift(id); await this.put('list/' + list + '.json', a); },
  async lfrom(list, start, count) { return ((await this.get('list/' + list + '.json')) || []).slice(start, start + count); },
  async ltrim(list, n) { const a = (await this.get('list/' + list + '.json')) || []; await this.put('list/' + list + '.json', a.slice(0, n)); },
  async hset(key, field, obj) { const o = (await this.get('hash/' + key + '.json')) || {}; o[field] = JSON.stringify(obj); await this.put('hash/' + key + '.json', o); },
  async hmget(key, fields) { const o = (await this.get('hash/' + key + '.json')) || {}; return fields.map((f) => (o[f] ? JSON.parse(o[f]) : null)); },
  async hdel(key, fields) { const o = (await this.get('hash/' + key + '.json')) || {}; fields.forEach((f) => delete o[f]); await this.put('hash/' + key + '.json', o); },
  async hgetall(key) { return (await this.get('hash/' + key + '.json')) || {}; },
  async lrange(list, n) { return ((await this.get('list/' + list + '.json')) || []).slice(0, n); },
  async lrem(list, id) { const a = (await this.get('list/' + list + '.json')) || []; await this.put('list/' + list + '.json', a.filter((x) => x !== id)); },
  async hincr(key, field, n) { const o = (await this.get('hash/' + key + '.json')) || {}; o[field] = (o[field] || 0) + n; await this.put('hash/' + key + '.json', o); return o[field]; },
  async hallMany(keys) { return Promise.all(keys.map(async (k) => (await this.get('hash/' + k + '.json')) || {})); },
};

export const store = URL_ && TOKEN ? redisStore : fileStore;
export const storeKind = URL_ && TOKEN ? 'redis' : 'file';
