import { parsePackMeta, isPackProduct, calculatePackStock } from '../shared/packRules.js';

const FINA_API_BASE = 'https://api.finapartner.com';
const TIMEZONE = 'America/Caracas';
const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function getTenantId() {
  return (process.env.FINA_TENANT_ID || 'bbtiendadelicores').trim();
}

function getOrigin() {
  return `https://${getTenantId()}.finapartner.com`;
}

function getReferer() {
  return `${getOrigin()}/`;
}

let inMemoryFinaToken = null;
let inMemoryLastSyncAt = null;
let inMemoryLastSyncCount = null;
let inMemoryLastSyncError = null;
let inFlightSyncPromise = null;

export function decodeJwtExp(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length < 2) return null;

  try {
    let base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    while (base64.length % 4 !== 0) {
      base64 += '=';
    }
    const jsonString = Buffer.from(base64, 'base64').toString('utf8');
    const payload = JSON.parse(jsonString);
    return typeof payload.exp === 'number' ? payload.exp : null;
  } catch {
    return null;
  }
}

export function isJwtExpired(token, bufferMinutes = 15) {
  const expSeconds = decodeJwtExp(token);
  if (!expSeconds) return true;
  const nowSeconds = Math.floor(Date.now() / 1000);
  return expSeconds <= nowSeconds + bufferMinutes * 60;
}

function cleanSupabaseUrl(input) {
  let u = String(input || '').trim().replace(/^["']+|["']+$/g, '').trim();
  if (!u) return '';
  if (u.includes('supabase.com/dashboard/project/')) {
    const match = u.match(/project\/([a-zA-Z0-9_-]+)/);
    if (match?.[1]) return `https://${match[1]}.supabase.co`;
  }
  if (/^[a-z0-9]{15,30}$/i.test(u)) return `https://${u}.supabase.co`;
  if (!u.startsWith('http://') && !u.startsWith('https://')) u = `https://${u}`;
  u = u
    .replace(/\/+$/, '')
    .replace(/\/rest\/v1\/?$/, '')
    .replace(/\/rest\/?$/, '')
    .replace(/\/auth\/v1\/?$/, '');
  try {
    const p = new URL(u);
    return `${p.protocol}//${p.host}`;
  } catch {
    return u;
  }
}

function getSupabaseServerConfig() {
  const url = cleanSupabaseUrl(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL);
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const anonKey = (process.env.VITE_SUPABASE_ANON_KEY || '').trim();
  const key = serviceKey || anonKey;
  return { url, key, hasServiceRole: Boolean(serviceKey) };
}

export async function getCachedTokenFromSupabase() {
  const { url, key } = getSupabaseServerConfig();
  if (!url || !key) return null;

  try {
    const res = await fetch(`${url}/rest/v1/fina_auth_cache?id=eq.1&select=x_access_token,expires_at`, {
      method: 'GET',
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        Accept: 'application/json',
      },
    });

    if (!res.ok) return null;
    const data = await res.json();
    if (Array.isArray(data) && data.length > 0 && data[0].x_access_token) {
      const token = data[0].x_access_token;
      if (!isJwtExpired(token, 15)) return token;
    }
  } catch {
    // fallback gracefully
  }
  return null;
}

export async function saveTokenToSupabase(token) {
  const { url, key } = getSupabaseServerConfig();
  if (!url || !key || !token) return;

  const expSeconds = decodeJwtExp(token);
  const expiresAt = expSeconds
    ? new Date(expSeconds * 1000).toISOString()
    : new Date(Date.now() + 23 * 3600 * 1000).toISOString();

  try {
    await fetch(`${url}/rest/v1/fina_auth_cache`, {
      method: 'POST',
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates',
      },
      body: JSON.stringify({
        id: 1,
        x_access_token: token,
        expires_at: expiresAt,
        updated_at: new Date().toISOString(),
      }),
    });
  } catch {
    // ignore cache write failure
  }
}

export async function loginToFina() {
  const email = (process.env.FINA_EMAIL || '').trim();
  const password = (process.env.FINA_PASSWORD || '').trim();
  const tenantId = getTenantId();

  if (!email || !password) {
    throw new Error('Faltan las variables FINA_EMAIL y/o FINA_PASSWORD en el servidor (Vercel → Environment Variables).');
  }

  const res = await fetch(`${FINA_API_BASE}/api/auth/signin`, {
    method: 'POST',
    headers: {
      accept: 'application/json, text/plain, */*',
      'content-type': 'application/json',
      tenantid: tenantId,
      Origin: getOrigin(),
      Referer: getReferer(),
      'User-Agent': BROWSER_USER_AGENT,
    },
    body: JSON.stringify({
      email,
      password,
      tenantId,
    }),
  });

  if (!res.ok) {
    const errorBody = await res.text().catch(() => '');
    throw new Error(`Fina login error (HTTP ${res.status}): ${errorBody.slice(0, 200)}`);
  }

  const json = await res.json();
  const token =
    json?.data?.token ||
    json?.data?.accessToken ||
    json?.token ||
    json?.accessToken ||
    json?.data?.xAccessToken ||
    null;

  if (!token) {
    throw new Error('Fina login exitoso pero no retornó token JWT.');
  }

  await saveTokenToSupabase(token);
  return token;
}

export async function getValidFinaToken(forceRefresh = false) {
  if (!forceRefresh) {
    if (inMemoryFinaToken && !isJwtExpired(inMemoryFinaToken, 15)) {
      return inMemoryFinaToken;
    }
    const cached = await getCachedTokenFromSupabase();
    if (cached) {
      inMemoryFinaToken = cached;
      return cached;
    }
  }

  const newToken = await loginToFina();
  inMemoryFinaToken = newToken;
  return newToken;
}

export async function fetchFina(endpoint, options = {}) {
  const url = endpoint.startsWith('http')
    ? endpoint
    : `${FINA_API_BASE}${endpoint.startsWith('/') ? '' : '/'}${endpoint}`;

  const tenantId = getTenantId();
  let token = await getValidFinaToken();
  const reqHeaders = new Headers(options.headers || {});
  reqHeaders.set('accept', 'application/json, text/plain, */*');
  reqHeaders.set('tenantid', tenantId);
  reqHeaders.set('Origin', getOrigin());
  reqHeaders.set('Referer', getReferer());
  reqHeaders.set('User-Agent', BROWSER_USER_AGENT);
  reqHeaders.set('timezone', TIMEZONE);
  reqHeaders.set('x-access-token', token);
  reqHeaders.delete('if-none-match');
  reqHeaders.delete('If-None-Match');

  let res = await fetch(url, { ...options, headers: reqHeaders });

  if (res.status === 401 || res.status === 403) {
    token = await getValidFinaToken(true);
    reqHeaders.set('x-access-token', token);
    res = await fetch(url, { ...options, headers: reqHeaders });
  }

  return res;
}

export function getFinaStatus() {
  const { url, key, hasServiceRole } = getSupabaseServerConfig();
  const hasEmail = Boolean((process.env.FINA_EMAIL || '').trim());
  const hasPass = Boolean((process.env.FINA_PASSWORD || '').trim());

  const missingVars = [];
  if (!hasEmail) missingVars.push('FINA_EMAIL');
  if (!hasPass) missingVars.push('FINA_PASSWORD');
  if (!url) missingVars.push('SUPABASE_URL / VITE_SUPABASE_URL');
  if (!key) missingVars.push('SUPABASE_SERVICE_ROLE_KEY / VITE_SUPABASE_ANON_KEY');

  return {
    finaConfigured: hasEmail && hasPass,
    supabaseConfigured: Boolean(url && key),
    hasServiceRole,
    missingVars,
    tenantId: getTenantId(),
  };
}

export async function getLastSyncTimestampFromSupabase() {
  const { url, key } = getSupabaseServerConfig();
  if (!url || !key) return inMemoryLastSyncAt;

  try {
    const res = await fetch(
      `${url}/rest/v1/productos?select=ultima_sincronizacion&ultima_sincronizacion=not.is.null&order=ultima_sincronizacion.desc&limit=1`,
      {
        method: 'GET',
        headers: {
          apikey: key,
          Authorization: `Bearer ${key}`,
          Accept: 'application/json',
        },
      }
    );
    if (!res.ok) return inMemoryLastSyncAt;
    const rows = await res.json();
    const dbTs = rows?.[0]?.ultima_sincronizacion || null;
    if (dbTs && (!inMemoryLastSyncAt || new Date(dbTs).getTime() > new Date(inMemoryLastSyncAt).getTime())) {
      inMemoryLastSyncAt = dbTs;
    }
    return inMemoryLastSyncAt;
  } catch {
    return inMemoryLastSyncAt;
  }
}

export async function getFinaStatusWithLastSync() {
  const base = getFinaStatus();
  const lastSyncAt = await getLastSyncTimestampFromSupabase();
  return {
    ...base,
    autoSyncIntervalSec: 60,
    isSyncing: Boolean(inFlightSyncPromise),
    lastSyncAt,
    lastSyncCount: inMemoryLastSyncCount,
    lastSyncError: inMemoryLastSyncError,
  };
}

function extractPageList(payload, extractKey) {
  if (Array.isArray(payload?.[extractKey])) return payload[extractKey];
  if (Array.isArray(payload?.data)) return payload.data;
  if (Array.isArray(payload?.products)) return payload.products;
  return [];
}

async function fetchSingleFinaPage(path, page, extractKey, attempt = 1) {
  try {
    const res = await fetchFina(path, { method: 'GET' });
    if (!res.ok) {
      if ((res.status === 429 || res.status >= 500) && attempt < 2) {
        await new Promise((r) => setTimeout(r, 450));
        return fetchSingleFinaPage(path, page, extractKey, attempt + 1);
      }
      const errText = await res.text().catch(() => '');
      throw new Error(`Fina respondió HTTP ${res.status} en página ${page}: ${errText.slice(0, 160)}`);
    }
    const payload = await res.json();
    const list = extractPageList(payload, extractKey);
    const totalPages = Number(payload?.totalPages || payload?.pagination?.totalPages || 0);
    return { list, totalPages };
  } catch (err) {
    if (attempt < 2) {
      await new Promise((r) => setTimeout(r, 450));
      return fetchSingleFinaPage(path, page, extractKey, attempt + 1);
    }
    throw err;
  }
}

async function fetchAllFinaPages(buildPath, extractKey, pageSize = 100) {
  const maxPages = 50;
  const first = await fetchSingleFinaPage(buildPath(1, pageSize), 1, extractKey);
  if (first.list.length === 0) return [];

  const all = [...first.list];

  if (first.totalPages > 1) {
    const lastPage = Math.min(first.totalPages, maxPages);
    const remainingPages = [];
    for (let p = 2; p <= lastPage; p++) remainingPages.push(p);

    // Lotes paralelos de 3 páginas para ser rápido en Serverless sin saturar Fina
    const concurrency = 3;
    for (let i = 0; i < remainingPages.length; i += concurrency) {
      const batch = remainingPages.slice(i, i + concurrency);
      const results = await Promise.all(
        batch.map((p) => fetchSingleFinaPage(buildPath(p, pageSize), p, extractKey))
      );
      for (const r of results) {
        if (r.list.length > 0) all.push(...r.list);
      }
    }
    return all;
  }

  if (first.list.length < pageSize) return all;

  for (let page = 2; page <= maxPages; page++) {
    const next = await fetchSingleFinaPage(buildPath(page, pageSize), page, extractKey);
    if (next.list.length === 0) break;
    all.push(...next.list);
    if (next.list.length < pageSize) break;
  }

  return all;
}

function getPrincipalChannelPrice(product) {
  const channels =
    product?.salesChannels && typeof product.salesChannels === 'object'
      ? Object.values(product.salesChannels)
      : [];

  const principal = channels.find(
    (ch) =>
      String(ch?.name || '').trim().toLowerCase() === 'principal' ||
      ch?.salesChannelId === '688913251860c52c656c4f8d'
  );

  if (principal && principal.sellingPrice !== undefined && principal.sellingPrice !== null) {
    return Number(principal.sellingPrice) || 0;
  }

  return Number(product?.sellingPrice ?? product?.price ?? 0) || 0;
}

function getInventoryStock(invItem) {
  if (Array.isArray(invItem?.items) && invItem.items.length > 0) {
    const sumLots = invItem.items.reduce((acc, lot) => {
      if (typeof lot?.amount === 'number') return acc + lot.amount;
      if (Array.isArray(lot?.locationData)) {
        return acc + lot.locationData.reduce((s, loc) => s + (Number(loc?.amount) || 0), 0);
      }
      return acc;
    }, 0);
    return Math.max(0, Math.floor(sumLots));
  }

  if (Array.isArray(invItem?.skuVariations) && invItem.skuVariations.length > 0) {
    const varSum = invItem.skuVariations.reduce(
      (acc, v) => acc + (Number(v?.amountVariation) || 0),
      0
    );
    if (varSum > 0) return Math.floor(varSum);
  }

  return Math.max(0, Math.floor(Number(invItem?.totalAmount ?? invItem?.stock ?? invItem?.amount ?? 0)));
}

export async function syncFinaInventoryIfStale(options = {}) {
  const { minIntervalSec = 55, force = false, customEndpoint, userJwt } = options;

  if (inFlightSyncPromise) {
    return inFlightSyncPromise;
  }

  if (!force) {
    const lastTs = await getLastSyncTimestampFromSupabase();
    if (lastTs) {
      const ageSec = (Date.now() - new Date(lastTs).getTime()) / 1000;
      if (ageSec >= 0 && ageSec < minIntervalSec) {
        return {
          synced: inMemoryLastSyncCount ?? 0,
          source: 'reciente (cache 60s)',
          probe: [`Última sincronización hace ${Math.floor(ageSec)}s`],
          skipped: true,
          lastSyncAt: lastTs,
        };
      }
    }
  }

  inFlightSyncPromise = (async () => {
    try {
      const result = await syncFinaInventory(customEndpoint, userJwt);
      inMemoryLastSyncAt = new Date().toISOString();
      inMemoryLastSyncCount = result.synced;
      inMemoryLastSyncError = null;
      return { ...result, skipped: false, lastSyncAt: inMemoryLastSyncAt };
    } catch (err) {
      inMemoryLastSyncError = err instanceof Error ? err.message : 'Error sincronizando con Fina';
      throw err;
    } finally {
      inFlightSyncPromise = null;
    }
  })();

  return inFlightSyncPromise;
}

export async function syncFinaInventory(customEndpoint, userJwt) {
  const status = getFinaStatus();
  if (!status.finaConfigured) {
    throw new Error(
      `Faltan credenciales de Fina en el servidor (${status.missingVars.join(', ')}). Agrégalas en Vercel → Settings → Environment Variables y haz Redeploy.`
    );
  }

  await getValidFinaToken();

  const priceEndpointTemplate =
    (customEndpoint || process.env.FINA_PRODUCTS_ENDPOINT || '').trim() ||
    '/api/pos/sales-channel/products?currentPage={page}&pageSize={pageSize}&search=&type=item';

  const [priceProducts, inventoryItems] = await Promise.all([
    fetchAllFinaPages(
      (page, pageSize) =>
        priceEndpointTemplate.includes('{page}')
          ? priceEndpointTemplate
              .replaceAll('{page}', String(page))
              .replaceAll('{pageSize}', String(pageSize))
          : `${priceEndpointTemplate}${priceEndpointTemplate.includes('?') ? '&' : '?'}currentPage=${page}&pageSize=${pageSize}`,
      'products',
      100
    ),
    fetchAllFinaPages(
      (page, pageSize) =>
        `/api/inventory?currentPage=${page}&pageSize=${pageSize}&search=&sortedColumn=updatedAt&sortedDirection=desc&useScore=false&useSecurityStock=false`,
      'data',
      100
    ),
  ]);

  const invById = new Map();
  const invBySku = new Map();
  const invByName = new Map();

  for (const inv of inventoryItems) {
    if (inv?._id) invById.set(String(inv._id).trim(), inv);
    if (inv?.SKU) {
      const s = String(inv.SKU).trim().toLowerCase();
      if (s) invBySku.set(s, inv);
    }
    if (inv?.name) {
      const n = String(inv.name).trim().toLowerCase();
      if (n) invByName.set(n, inv);
    }
  }

  const dedupMap = new Map();
  const seenNames = new Set();

  for (const prod of priceProducts) {
    const prodId = prod?._id ? String(prod._id).trim() : '';
    const prodSku = prod?.SKU ? String(prod.SKU).trim() : '';
    const nameRaw = String(prod?.name || '').trim();
    if (!nameRaw) continue;

    const nameKey = nameRaw.toLowerCase();
    const matchedInv =
      (prodSku && invBySku.get(prodSku.toLowerCase())) ||
      (nameKey && invByName.get(nameKey)) ||
      (prodId && invById.get(prodId)) ||
      null;

    const invId = matchedInv?._id ? String(matchedInv._id).trim() : '';
    const invSku = matchedInv?.SKU ? String(matchedInv.SKU).trim() : '';

    // Usar SKU de código de barras si existe; si no, priorizar inv._id (ID canónico de inventario) sobre prod._id
    const sku = prodSku || invSku || invId || prodId;
    if (!sku) continue;

    const altSku = prodId && prodId !== sku ? prodId : null;
    const stock = matchedInv ? getInventoryStock(matchedInv) : 0;

    dedupMap.set(sku.toLowerCase(), {
      sku,
      alt_sku: altSku,
      nombre: nameRaw,
      precio_usd: getPrincipalChannelPrice(prod),
      stock: Math.max(0, Math.floor(stock)),
      categoria_nombre: String(prod?.category || matchedInv?.category || '').trim(),
    });
    seenNames.add(nameKey);
  }

  for (const inv of inventoryItems) {
    const nameRaw = String(inv?.name || '').trim();
    if (!nameRaw) continue;
    const nameKey = nameRaw.toLowerCase();
    if (seenNames.has(nameKey)) continue;

    const invId = inv?._id ? String(inv._id).trim() : '';
    const invSku = inv?.SKU ? String(inv.SKU).trim() : '';
    const sku = invSku || invId;
    if (!sku || dedupMap.has(sku.toLowerCase())) continue;

    dedupMap.set(sku.toLowerCase(), {
      sku,
      alt_sku: null,
      nombre: nameRaw,
      precio_usd: Number(inv?.sellingPrice ?? 0) || 0,
      stock: getInventoryStock(inv),
      categoria_nombre: String(inv?.category || '').trim(),
    });
    seenNames.add(nameKey);
  }

  const normalized = Array.from(dedupMap.values());

  const probeLog = [
    `Precios (Canal Principal): ${priceProducts.length} productos`,
    `Cantidades (/api/inventory): ${inventoryItems.length} registros`,
    `Productos unificados: ${normalized.length}`,
  ];

  const { url, key, hasServiceRole } = getSupabaseServerConfig();
  if (!url || !key) {
    throw new Error(
      'Faltan variables de Supabase en el servidor (SUPABASE_URL / VITE_SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY / VITE_SUPABASE_ANON_KEY).'
    );
  }

  const authBearer = hasServiceRole ? key : userJwt || key;

  const rpcRes = await fetch(`${url}/rest/v1/rpc/sincronizar_productos_fina`, {
    method: 'POST',
    headers: {
      apikey: key,
      Authorization: `Bearer ${authBearer}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ p_items: normalized }),
  });

  if (rpcRes.ok) {
    if (hasServiceRole || userJwt) {
      await cleanupDuplicateAndStaleRest(url, key, authBearer, normalized).catch(() => {});
    }
    const packStats = await recalculatePackStocksInSupabase(url, key, authBearer, normalized).catch(
      () => ({ totalPacks: 0, updatedPacks: 0 })
    );
    if (packStats.totalPacks > 0) {
      probeLog.push(
        `Packs/Cajas recalculados: ${packStats.updatedPacks} actualizados de ${packStats.totalPacks}`
      );
    }
    return {
      synced: normalized.length,
      packsUpdated: packStats.updatedPacks,
      totalPacks: packStats.totalPacks,
      source: '/api/pos/sales-channel/products + /api/inventory',
      probe: probeLog,
    };
  }

  const errText = await rpcRes.text();
  if (rpcRes.status !== 404 && !errText.includes('PGRST202')) {
    throw new Error(`Error sincronizando con Supabase: ${errText}`);
  }

  await upsertProductsDirectRest(url, key, authBearer, normalized);
  const packStats = await recalculatePackStocksInSupabase(url, key, authBearer, normalized).catch(
    () => ({ totalPacks: 0, updatedPacks: 0 })
  );
  if (packStats.totalPacks > 0) {
    probeLog.push(
      `Packs/Cajas recalculados: ${packStats.updatedPacks} actualizados de ${packStats.totalPacks}`
    );
  }

  return {
    synced: normalized.length,
    packsUpdated: packStats.updatedPacks,
    totalPacks: packStats.totalPacks,
    source: '/api/pos/sales-channel/products + /api/inventory (REST)',
    probe: probeLog,
  };
}

function slugifyCategory(name) {
  return (
    name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'general'
  );
}

async function cleanupDuplicateAndStaleRest(url, key, authBearer, items) {
  const headers = {
    apikey: key,
    Authorization: `Bearer ${authBearer}`,
    'Content-Type': 'application/json',
  };

  const res = await fetch(
    `${url}/rest/v1/productos?select=id,sku,nombre,descripcion,stock,precio_usd,precio_bloqueado,imagen_url,destacado,activo,ultima_sincronizacion&limit=10000`,
    { headers }
  );
  if (!res.ok) return;

  const existing = await res.json();
  const canonicalSkuSet = new Set(items.map((i) => i.sku.trim().toLowerCase()));
  const byName = new Map();

  for (const row of existing) {
    if (isPackProduct(row)) continue;
    const k = String(row.nombre || '').trim().toLowerCase();
    if (!k) continue;
    const arr = byName.get(k) || [];
    arr.push(row);
    byName.set(k, arr);
  }

  for (const group of byName.values()) {
    if (group.length <= 1) continue;
    const sorted = [...group].sort((a, b) => {
      const aCanon = canonicalSkuSet.has(String(a.sku || '').trim().toLowerCase()) ? 1 : 0;
      const bCanon = canonicalSkuSet.has(String(b.sku || '').trim().toLowerCase()) ? 1 : 0;
      if (bCanon !== aCanon) return bCanon - aCanon;
      return (b.imagen_url ? 1 : 0) - (a.imagen_url ? 1 : 0);
    });

    const keeper = sorted[0];
    const dups = sorted.slice(1);

    const patchKeeper = {};
    for (const d of dups) {
      if (!keeper.imagen_url && d.imagen_url && !patchKeeper.imagen_url) patchKeeper.imagen_url = d.imagen_url;
      if (!keeper.destacado && d.destacado) patchKeeper.destacado = true;
      if (!keeper.precio_bloqueado && d.precio_bloqueado) {
        patchKeeper.precio_bloqueado = true;
        patchKeeper.precio_usd = d.precio_usd;
      }
    }
    if (Object.keys(patchKeeper).length > 0) {
      await fetch(`${url}/rest/v1/productos?id=eq.${keeper.id}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify(patchKeeper),
      });
    }

    for (const d of dups) {
      const delRes = await fetch(`${url}/rest/v1/productos?id=eq.${d.id}`, {
        method: 'DELETE',
        headers,
      });
      if (!delRes.ok) {
        await fetch(`${url}/rest/v1/productos?id=eq.${d.id}`, {
          method: 'PATCH',
          headers,
          body: JSON.stringify({ activo: false, stock: 0 }),
        });
      }
    }
  }

  if (items.length >= 50) {
    const staleIds = existing
      .filter((row) => {
        if (isPackProduct(row)) return false;
        const skuLower = String(row.sku || '').trim().toLowerCase();
        const looksLikeFina = /^[0-9a-f]{24}$/i.test(skuLower) || Boolean(row.ultima_sincronizacion);
        return looksLikeFina && !canonicalSkuSet.has(skuLower) && (row.activo !== false || Number(row.stock || 0) > 0);
      })
      .map((r) => r.id);

    for (let i = 0; i < staleIds.length; i += 100) {
      const slice = staleIds.slice(i, i + 100);
      const inList = slice.map((id) => `"${id}"`).join(',');
      await fetch(`${url}/rest/v1/productos?id=in.(${inList})`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ activo: false, stock: 0 }),
      });
    }
  }
}

async function recalculatePackStocksInSupabase(url, key, authBearer, items) {
  const headers = {
    apikey: key,
    Authorization: `Bearer ${authBearer}`,
    'Content-Type': 'application/json',
  };

  const res = await fetch(
    `${url}/rest/v1/productos?descripcion=like.*BBT_PACK*&select=id,sku,nombre,descripcion,stock,activo&limit=1000`,
    { headers }
  );
  if (!res.ok) return { totalPacks: 0, updatedPacks: 0 };

  const packRows = await res.json();
  if (!Array.isArray(packRows) || packRows.length === 0) {
    return { totalPacks: 0, updatedPacks: 0 };
  }

  const bySku = new Map();
  const byAltSku = new Map();
  const byName = new Map();

  for (const item of items) {
    if (item.sku) bySku.set(String(item.sku).trim().toLowerCase(), item);
    if (item.alt_sku) byAltSku.set(String(item.alt_sku).trim().toLowerCase(), item);
    if (item.nombre) byName.set(String(item.nombre).trim().toLowerCase(), item);
  }

  const nowIso = new Date().toISOString();
  let totalPacks = 0;
  let updatedPacks = 0;

  for (const pack of packRows) {
    if (pack.activo === false) continue;
    const meta = parsePackMeta(pack.descripcion);
    if (!meta) continue;
    totalPacks += 1;

    const skuKey = meta.base_sku.toLowerCase();
    const nameKey = meta.base_name.toLowerCase();
    const baseItem =
      (skuKey && (bySku.get(skuKey) || byAltSku.get(skuKey))) ||
      (nameKey && byName.get(nameKey)) ||
      null;

    // Si el producto base desapareció de Fina, su stock efectivo es 0
    const baseStock = baseItem ? Number(baseItem.stock || 0) : 0;
    const nextStock = calculatePackStock(baseStock, meta.units);

    if (Number(pack.stock ?? -1) === nextStock) continue;

    const patchRes = await fetch(`${url}/rest/v1/productos?id=eq.${pack.id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({
        stock: nextStock,
        actualizado_en: nowIso,
      }),
    });
    if (patchRes.ok) {
      updatedPacks += 1;
    }
  }

  return { totalPacks, updatedPacks };
}

async function upsertProductsDirectRest(url, key, authBearer, items) {
  const headers = {
    apikey: key,
    Authorization: `Bearer ${authBearer}`,
    'Content-Type': 'application/json',
  };

  const catRes = await fetch(`${url}/rest/v1/categorias?select=id,nombre,slug&limit=1000`, {
    headers,
  });
  if (!catRes.ok) {
    throw new Error(`Error leyendo categorías de Supabase: ${await catRes.text()}`);
  }
  const existingCats = await catRes.json();
  const catByLower = new Map();
  existingCats.forEach((c) => {
    if (c.nombre) catByLower.set(c.nombre.trim().toLowerCase(), c.id);
  });

  const missingCatNames = Array.from(
    new Set(items.map((i) => i.categoria_nombre.trim()).filter((n) => n && !catByLower.has(n.toLowerCase())))
  );

  if (missingCatNames.length > 0) {
    const toInsert = missingCatNames.map((nombre) => ({
      nombre,
      slug: slugifyCategory(nombre),
      activo: true,
    }));
    const insCatRes = await fetch(`${url}/rest/v1/categorias?on_conflict=nombre`, {
      method: 'POST',
      headers: {
        ...headers,
        Prefer: 'resolution=ignore-duplicates,return=representation',
      },
      body: JSON.stringify(toInsert),
    });
    if (insCatRes.ok) {
      const createdCats = await insCatRes.json();
      createdCats.forEach((c) => {
        if (c.nombre && c.id) catByLower.set(c.nombre.trim().toLowerCase(), c.id);
      });
    }
    const refreshCatRes = await fetch(`${url}/rest/v1/categorias?select=id,nombre&limit=1000`, {
      headers,
    });
    if (refreshCatRes.ok) {
      const refreshed = await refreshCatRes.json();
      refreshed.forEach((c) => {
        if (c.nombre && c.id) catByLower.set(c.nombre.trim().toLowerCase(), c.id);
      });
    }
  }

  const prodRes = await fetch(
    `${url}/rest/v1/productos?select=sku,precio_bloqueado,precio_usd,categoria_id&limit=10000`,
    { headers }
  );
  if (!prodRes.ok) {
    throw new Error(`Error leyendo productos de Supabase: ${await prodRes.text()}`);
  }
  const existingProds = await prodRes.json();
  const prodBySku = new Map(existingProds.map((p) => [p.sku, p]));

  const nowIso = new Date().toISOString();
  const rowsToUpsert = items.map((item) => {
    const prev = prodBySku.get(item.sku);
    const catId = catByLower.get(item.categoria_nombre.toLowerCase()) || prev?.categoria_id || null;
    const precioUsd = prev?.precio_bloqueado ? Number(prev.precio_usd ?? item.precio_usd) : item.precio_usd;
    return {
      sku: item.sku,
      nombre: item.nombre,
      precio_usd: precioUsd,
      stock: item.stock,
      categoria_id: catId,
      activo: true,
      actualizado_en: nowIso,
      ultima_sincronizacion: nowIso,
    };
  });

  const chunkSize = 200;
  for (let i = 0; i < rowsToUpsert.length; i += chunkSize) {
    const chunk = rowsToUpsert.slice(i, i + chunkSize);
    const upRes = await fetch(`${url}/rest/v1/productos?on_conflict=sku`, {
      method: 'POST',
      headers: {
        ...headers,
        Prefer: 'resolution=merge-duplicates',
      },
      body: JSON.stringify(chunk),
    });
    if (!upRes.ok) {
      const upErr = await upRes.text();
      if (upErr.includes('42501')) {
        throw new Error(
          'Permiso RLS denegado en productos (42501). Configura SUPABASE_SERVICE_ROLE_KEY en el servidor o ejecuta supabase_migration.sql en tu SQL Editor.'
        );
      }
      throw new Error(`Error guardando lote en productos: ${upErr}`);
    }
  }

  await cleanupDuplicateAndStaleRest(url, key, authBearer, items);
}
