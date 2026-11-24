import { getFinaStatusWithLastSync } from '../../server/finaClient.js';

export default async function handler(_req, res) {
  try {
    const status = await getFinaStatusWithLastSync();
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json(status);
  } catch (err) {
    return res.status(500).json({
      finaConfigured: false,
      error: err instanceof Error ? err.message : 'Error leyendo estado de Fina',
    });
  }
}
