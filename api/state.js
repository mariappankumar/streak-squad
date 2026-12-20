import { getState } from '../lib/core.js';

export default async function handler(req, res) {
  try {
    const s = await getState(req.headers['x-token'] || '');
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json(s);
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
  }
}
