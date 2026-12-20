import { act } from '../lib/core.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
    body.token = body.token || req.headers['x-token'];
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json(await act(body));
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
  }
}
