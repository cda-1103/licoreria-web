export default async function handler(_req, res) {
  try {
    const response = await fetch('https://ve.dolarapi.com/v1/dolares/oficial', {
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const data = await response.json();
    const rate = parseFloat(String(data.promedio ?? ''));
    if (!rate || rate <= 0) {
      throw new Error('Invalid BCV rate payload');
    }

    res.setHeader('Cache-Control', 's-maxage=900, stale-while-revalidate=3600');
    return res.status(200).json({ rate, cached: false });
  } catch {
    return res.status(502).json({ rate: null, error: 'BCV API unavailable' });
  }
}
