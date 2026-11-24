import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  getFinaStatus,
  getFinaStatusWithLastSync,
  syncFinaInventoryIfStale,
} from './server/finaClient.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = 3000;
const AUTO_SYNC_INTERVAL_MS = 60_000;

let cachedBcvRate: { rate: number; updatedAt: number } | null = null;

async function startServer() {
  const app = express();
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/bcv', async (_req, res) => {
    const now = Date.now();
    if (cachedBcvRate && now - cachedBcvRate.updatedAt < 15 * 60 * 1000) {
      return res.json({ rate: cachedBcvRate.rate, cached: true });
    }

    try {
      const response = await fetch('https://ve.dolarapi.com/v1/dolares/oficial', {
        headers: { Accept: 'application/json' },
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const data = (await response.json()) as { promedio?: number | string };
      const rate = parseFloat(String(data.promedio ?? ''));
      if (rate && rate > 0) {
        cachedBcvRate = { rate, updatedAt: now };
        return res.json({ rate, cached: false });
      }
      throw new Error('Invalid BCV rate payload');
    } catch {
      if (cachedBcvRate) {
        return res.json({ rate: cachedBcvRate.rate, cached: true, stale: true });
      }
      return res.status(502).json({ rate: null, error: 'BCV API unavailable' });
    }
  });

  app.get('/api/fina/status', async (_req, res) => {
    try {
      const status = await getFinaStatusWithLastSync();
      res.json(status);
    } catch (err) {
      res.status(500).json({
        ...getFinaStatus(),
        error: err instanceof Error ? err.message : 'Error leyendo estado de Fina',
      });
    }
  });

  const handleFinaSyncRequest = async (req: express.Request, res: express.Response) => {
    try {
      const isAuto =
        req.query.auto === '1' ||
        req.query.auto === 'true' ||
        req.body?.auto === true ||
        req.body?.auto === '1';

      const authHeader = req.headers.authorization || '';
      const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

      const cronSecret = (process.env.CRON_SECRET || '').trim();
      if (req.method === 'GET' && !isAuto && cronSecret) {
        const providedSecret = String(req.query.secret || bearer || '').trim();
        if (providedSecret !== cronSecret) {
          return res.status(401).json({ ok: false, error: 'No autorizado (CRON_SECRET inválido).' });
        }
      }

      const customEndpoint =
        typeof req.body?.endpoint === 'string' && req.body.endpoint.trim()
          ? req.body.endpoint.trim()
          : undefined;
      const userJwt = req.method === 'POST' && bearer ? bearer : undefined;

      const result = await syncFinaInventoryIfStale({
        force: !isAuto,
        minIntervalSec: 55,
        customEndpoint,
        userJwt,
      });
      return res.json({ ok: true, ...result });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Error sincronizando con Fina';
      return res.status(400).json({ ok: false, error: message });
    }
  };

  app.get('/api/fina/sync', handleFinaSyncRequest);
  app.post('/api/fina/sync', handleFinaSyncRequest);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.use((_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);

    // Sincronización automática cada 60 segundos si Fina está configurado
    const triggerAutoSync = async () => {
      const status = getFinaStatus();
      if (!status.finaConfigured) return;
      try {
        const res = await syncFinaInventoryIfStale({ force: false, minIntervalSec: 55 });
        if (!res.skipped) {
          console.log(`[AutoSync 60s] Sincronizados ${res.synced} productos desde Fina.`);
        }
      } catch (err) {
        console.warn('[AutoSync 60s] Error:', err instanceof Error ? err.message : err);
      }
    };

    setTimeout(triggerAutoSync, 2500);
    setInterval(triggerAutoSync, AUTO_SYNC_INTERVAL_MS);
  });
}

startServer();
