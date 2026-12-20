import { cron } from '../lib/core.js';

export default async function handler(req, res) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.authorization !== `Bearer ${secret}`) return res.status(401).json({ error: 'unauthorized' });
  try {
    const job = req.query?.job === 'close' ? 'close' : 'remind';
    res.status(200).json(await cron(job));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
}
