import { forumImage } from '../lib/forum.js';

export default async function handler(req, res) {
  try {
    const d = await forumImage(String(req.query.id || ''));
    if (!d) return res.status(404).end();
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=604800');
    res.status(200).send(Buffer.from(d.split(',')[1], 'base64'));
  } catch (e) {
    res.status(500).end();
  }
}
