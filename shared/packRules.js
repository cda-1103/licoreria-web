export const PACK_TAG_PREFIX = '[BBT_PACK:';
export const PACK_TAG_REGEX = /\[BBT_PACK:(\{[^\]\r\n]*\})\]/;

export const PACK_PRESETS = [
  {
    key: 'caja_rt',
    label: 'Caja RT (36 unds)',
    shortLabel: 'CAJA RT',
    units: 36,
    namePrefix: 'CAJA RT 36 UNDS - ',
  },
  {
    key: 'caja_lata',
    label: 'Caja Lata (24 unds)',
    shortLabel: 'CAJA LATA',
    units: 24,
    namePrefix: 'CAJA LATA 24 UNDS - ',
  },
  {
    key: 'six_pack',
    label: 'Six Pack Lata (6 unds)',
    shortLabel: 'SIX PACK',
    units: 6,
    namePrefix: 'SIX PACK 6 UNDS - ',
  },
  {
    key: 'custom',
    label: 'Personalizado',
    shortLabel: 'PACK',
    units: 12,
    namePrefix: 'PACK - ',
  },
];

export function parsePackMeta(descripcion) {
  if (typeof descripcion !== 'string' || !descripcion.includes(PACK_TAG_PREFIX)) {
    return null;
  }
  const match = descripcion.match(PACK_TAG_REGEX);
  if (!match?.[1]) return null;

  try {
    const parsed = JSON.parse(match[1]);
    const baseSku = String(parsed?.base_sku || '').trim();
    const baseName = String(parsed?.base_name || '').trim();
    const units = Math.floor(Number(parsed?.units) || 0);
    if ((!baseSku && !baseName) || units < 2) return null;

    return {
      base_sku: baseSku,
      base_name: baseName,
      units,
      preset: String(parsed?.preset || 'custom'),
    };
  } catch {
    return null;
  }
}

export function stripPackMeta(descripcion) {
  if (typeof descripcion !== 'string') return '';
  return descripcion.replace(PACK_TAG_REGEX, '').trim();
}

export function encodePackMeta(meta, cleanDescription = '') {
  const units = Math.max(2, Math.floor(Number(meta?.units) || 6));
  const payload = {
    base_sku: String(meta?.base_sku || '').trim(),
    base_name: String(meta?.base_name || '').trim(),
    units,
    preset: String(meta?.preset || 'custom').trim(),
  };
  const tag = `${PACK_TAG_PREFIX}${JSON.stringify(payload)}]`;
  const clean = stripPackMeta(cleanDescription);
  return clean ? `${tag} ${clean}` : tag;
}

export function isPackProduct(product) {
  return Boolean(parsePackMeta(product?.descripcion));
}

export function calculatePackStock(baseUnitStock, unitsPerPack) {
  const base = Math.max(0, Math.floor(Number(baseUnitStock) || 0));
  const units = Math.max(1, Math.floor(Number(unitsPerPack) || 1));
  return Math.floor(base / units);
}

export function buildPackSku(baseSku, units) {
  const cleanBase = String(baseSku || 'ITEM')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]+/g, '')
    .slice(0, 32);
  const cleanUnits = Math.max(2, Math.floor(Number(units) || 6));
  return `PACK-${cleanUnits}-${cleanBase || 'ITEM'}`;
}

export function findBaseProductForPack(packMeta, products) {
  if (!packMeta || !Array.isArray(products)) return null;
  const targetSku = packMeta.base_sku?.toLowerCase() || '';
  const targetName = packMeta.base_name?.toLowerCase() || '';

  if (targetSku) {
    const bySku = products.find(
      (p) => !isPackProduct(p) && String(p.sku || '').trim().toLowerCase() === targetSku
    );
    if (bySku) return bySku;
  }

  if (targetName) {
    const byName = products.find(
      (p) => !isPackProduct(p) && String(p.nombre || '').trim().toLowerCase() === targetName
    );
    if (byName) return byName;
  }

  return null;
}

export function resolveEffectivePackStocks(products) {
  if (!Array.isArray(products) || products.length === 0) return products || [];

  const nonPacks = products.filter((p) => !isPackProduct(p));
  const bySku = new Map();
  const byName = new Map();

  for (const p of nonPacks) {
    if (p.sku) bySku.set(String(p.sku).trim().toLowerCase(), p);
    if (p.nombre) byName.set(String(p.nombre).trim().toLowerCase(), p);
  }

  return products.map((product) => {
    const meta = parsePackMeta(product.descripcion);
    if (!meta) return product;

    const base =
      (meta.base_sku && bySku.get(meta.base_sku.toLowerCase())) ||
      (meta.base_name && byName.get(meta.base_name.toLowerCase())) ||
      null;

    if (!base) return product;

    const computedStock = calculatePackStock(base.stock, meta.units);
    if (computedStock === Number(product.stock || 0)) return product;
    return { ...product, stock: computedStock };
  });
}

function getPoolKeyForProduct(product, nonPackLookup) {
  const meta = parsePackMeta(product?.descripcion);
  if (!meta) {
    const skuKey = String(product?.sku || '').trim().toLowerCase();
    return {
      poolKey: skuKey ? `sku:${skuKey}` : `name:${String(product?.nombre || '').trim().toLowerCase()}`,
      unitsPerItem: 1,
      baseStock: Math.max(0, Math.floor(Number(product?.stock) || 0)),
    };
  }

  const base =
    (meta.base_sku && nonPackLookup.bySku.get(meta.base_sku.toLowerCase())) ||
    (meta.base_name && nonPackLookup.byName.get(meta.base_name.toLowerCase())) ||
    null;

  if (!base) {
    return {
      poolKey: `pack:${String(product?.sku || '').trim().toLowerCase()}`,
      unitsPerItem: 1,
      baseStock: Math.max(0, Math.floor(Number(product?.stock) || 0)),
    };
  }

  const baseSkuKey = String(base.sku || '').trim().toLowerCase();
  return {
    poolKey: baseSkuKey ? `sku:${baseSkuKey}` : `name:${String(base.nombre || '').trim().toLowerCase()}`,
    unitsPerItem: meta.units,
    baseStock: Math.max(0, Math.floor(Number(base.stock) || 0)),
  };
}

/**
 * Returns the maximum total quantity of `targetProduct` allowed in the cart,
 * accounting for shared base unit stock across individual units, six-packs, and boxes.
 */
export function getMaxAllowedCartQty(targetProduct, cart, allProducts) {
  if (!targetProduct) return 0;

  const nonPackLookup = { bySku: new Map(), byName: new Map() };
  for (const p of allProducts || []) {
    if (isPackProduct(p)) continue;
    if (p.sku) nonPackLookup.bySku.set(String(p.sku).trim().toLowerCase(), p);
    if (p.nombre) nonPackLookup.byName.set(String(p.nombre).trim().toLowerCase(), p);
  }

  const targetInfo = getPoolKeyForProduct(targetProduct, nonPackLookup);
  const targetSkuLower = String(targetProduct.sku || '').trim().toLowerCase();

  let unitsUsedByOtherItems = 0;
  for (const item of cart || []) {
    if (String(item.sku || '').trim().toLowerCase() === targetSkuLower) continue;
    const itemInfo = getPoolKeyForProduct(item, nonPackLookup);
    if (itemInfo.poolKey === targetInfo.poolKey) {
      unitsUsedByOtherItems += Math.max(0, Number(item.qty) || 0) * itemInfo.unitsPerItem;
    }
  }

  const remainingUnits = Math.max(0, targetInfo.baseStock - unitsUsedByOtherItems);
  return Math.floor(remainingUnits / targetInfo.unitsPerItem);
}
