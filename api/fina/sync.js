import { syncFinaInventoryIfStale } from '../../server/finaClient.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'GET' && req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ ok: false, error: 'Método no permitido' });
  }

  try {
    const query = req.query || {};
    let body = {};
    if (typeof req.body === 'string') {
      try {
        body = JSON.parse(req.body || '{}');
      } catch {
        body = {};
      }
    } else if (req.body && typeof req.body === 'object') {
      body = req.body;
    }

    const isAuto =
      query.auto === '1' ||
      query.auto === 'true' ||
      body?.auto === true ||
      body?.auto === '1';

    const authHeader = String(req.headers?.authorization || '');
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

    // Validación opcional de CRON_SECRET para llamadas GET externas de cron (sin bloquear ?auto=1)
    const cronSecret = (process.env.CRON_SECRET || '').trim();
    if (req.method === 'GET' && !isAuto && cronSecret) {
      const providedSecret = String(query.secret || bearer || '').trim();
      if (providedSecret !== cronSecret) {
        return res.status(401).json({ ok: false, error: 'No autorizado (CRON_SECRET inválido).' });
      }
    }

    const customEndpoint =
      typeof body?.endpoint === 'string' && body.endpoint.trim()
        ? body.endpoint.trim()
        : undefined;

    const userJwt = req.method === 'POST' && bearer ? bearer : undefined;

    const result = await syncFinaInventoryIfStale({
      force: !isAuto,
      minIntervalSec: 55,
      customEndpoint,
      userJwt,
    });

    return res.status(200).json({ ok: true, ...result });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Error sincronizando con Fina';
    return res.status(400).json({ ok: false, error: message });
  }
}
