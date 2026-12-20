import { forumFeed } from '../lib/forum.js';
import { getMe } from '../lib/core.js';

export default async function handler(req, res) {
  try {
    const me = await getMe(req.headers['x-token'] || '');
    if (!me) return res.status(401).json({ error: 'Not signed in' });
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({ posts: await forumFeed(parseInt(req.query?.n, 10) || 60) });
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
  }
}
