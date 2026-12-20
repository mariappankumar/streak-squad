// Local dev server: static files + the same API handlers Vercel runs.
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import state from './api/state.js';
import act from './api/act.js';
import cron from './api/cron.js';
import forum from './api/forum.js';
import img from './api/img.js';

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml' };
const routes = { '/api/state': state, '/api/act': act, '/api/cron': cron, '/api/forum': forum, '/api/img': img };

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const h = routes[url.pathname];
  if (h) {
    let raw = '';
    for await (const c of req) raw += c;
    req.body = raw ? JSON.parse(raw) : {};
    req.query = Object.fromEntries(url.searchParams);
    res.status = (c) => { res.statusCode = c; return res; };
    res.send = (b) => res.end(b);
    res.json = (o) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(o)); };
    return h(req, res);
  }
  let f = path.join('public', url.pathname === '/' ? 'index.html' : url.pathname);
  try {
    const buf = await fs.readFile(f);
    res.setHeader('Content-Type', TYPES[path.extname(f)] || 'application/octet-stream');
    res.setHeader('Cache-Control', 'no-store');
    res.end(buf);
  } catch { res.statusCode = 404; res.end('not found'); }
}).listen(3111, () => console.log('http://localhost:3111'));
