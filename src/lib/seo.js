import { stripImageFraming } from './imageFraming';

const DEFAULT_TITLE = 'B.B.T. Tienda de Licores · Delivery en Mérida';
const DEFAULT_DESCRIPTION =
  'Compra whisky, ron, vinos, cervezas y destilados en Mérida con B.B.T. Tienda de Licores. Stock real en USD y Bs (BCV), delivery rápido o retiro en C.C. Millenium.';

function setMetaTag(attr, key, content) {
  if (typeof document === 'undefined' || !content) return;
  let el = document.head.querySelector(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function setCanonicalLink(url) {
  if (typeof document === 'undefined' || !url) return;
  let link = document.head.querySelector('link[rel="canonical"]');
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', url);
}

function setJsonLdScript(id, payload) {
  if (typeof document === 'undefined') return;
  let script = document.getElementById(id);
  if (!payload) {
    if (script) script.remove();
    return;
  }
  if (!script) {
    script = document.createElement('script');
    script.type = 'application/ld+json';
    script.id = id;
    document.head.appendChild(script);
  }
  script.textContent = JSON.stringify(payload);
}

function resolveAbsoluteUrl(pathOrUrl) {
  if (typeof window === 'undefined') return pathOrUrl || '';
  if (!pathOrUrl) return `${window.location.origin}/logo.png`;
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
  const normalized = pathOrUrl.startsWith('/') ? pathOrUrl : `/${pathOrUrl}`;
  return `${window.location.origin}${normalized}`;
}

export function syncBaseSeoMetadata({ title, description, imageUrl } = {}) {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  const canonicalUrl = `${window.location.origin}${window.location.pathname}`;
  const finalTitle = title || DEFAULT_TITLE;
  const finalDesc = description || DEFAULT_DESCRIPTION;
  const cleanImage = stripImageFraming(imageUrl || '');
  const finalImage = resolveAbsoluteUrl(
    cleanImage && !cleanImage.startsWith('data:') ? cleanImage : '/logo.png'
  );

  document.title = finalTitle;
  setCanonicalLink(canonicalUrl);

  setMetaTag('name', 'description', finalDesc);
  setMetaTag('property', 'og:url', canonicalUrl);
  setMetaTag('property', 'og:title', finalTitle);
  setMetaTag('property', 'og:description', finalDesc);
  setMetaTag('property', 'og:image', finalImage);
  setMetaTag('name', 'twitter:title', finalTitle);
  setMetaTag('name', 'twitter:description', finalDesc);
  setMetaTag('name', 'twitter:image', finalImage);
}

export function syncCatalogJsonLd({ products = [], quickViewProduct = null, categoryNameById }) {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const baseUrl = `${window.location.origin}${window.location.pathname}`;

  if (quickViewProduct) {
    const cleanImg = stripImageFraming(quickViewProduct.imagen_url || '');
    const productSchema = {
      '@context': 'https://schema.org',
      '@type': 'Product',
      name: quickViewProduct.nombre,
      category: categoryNameById?.get?.(quickViewProduct.categoria_id) || 'Licores',
      image: cleanImg && !cleanImg.startsWith('data:') ? resolveAbsoluteUrl(cleanImg) : resolveAbsoluteUrl('/logo.png'),
      description: `${quickViewProduct.nombre} disponible por delivery en Mérida o retiro en tienda en B.B.T. Tienda de Licores (C.C. Millenium).`,
      offers: {
        '@type': 'Offer',
        url: baseUrl,
        priceCurrency: 'USD',
        price: Number(quickViewProduct.precio_usd || 0).toFixed(2),
        availability:
          Number(quickViewProduct.stock || 0) > 0
            ? 'https://schema.org/InStock'
            : 'https://schema.org/OutOfStock',
        seller: {
          '@type': 'LiquorStore',
          name: 'B.B.T. Tienda de Licores',
        },
      },
    };
    setJsonLdScript('bbt-product-jsonld', productSchema);
  } else {
    setJsonLdScript('bbt-product-jsonld', null);
  }

  const inStockProducts = products.filter((p) => Number(p.stock || 0) > 0 && Number(p.precio_usd || 0) > 0);
  if (inStockProducts.length === 0) return;

  const topItems = [...inStockProducts]
    .sort((a, b) => Number(Boolean(b.destacado)) - Number(Boolean(a.destacado)))
    .slice(0, 24);

  const itemListSchema = {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: 'Catálogo B.B.T. Tienda de Licores · Mérida',
    numberOfItems: inStockProducts.length,
    itemListElement: topItems.map((p, idx) => {
      const cleanImg = stripImageFraming(p.imagen_url || '');
      return {
        '@type': 'ListItem',
        position: idx + 1,
        item: {
          '@type': 'Product',
          name: p.nombre,
          image:
            cleanImg && !cleanImg.startsWith('data:')
              ? resolveAbsoluteUrl(cleanImg)
              : resolveAbsoluteUrl('/logo.png'),
          offers: {
            '@type': 'Offer',
            priceCurrency: 'USD',
            price: Number(p.precio_usd).toFixed(2),
            availability: 'https://schema.org/InStock',
            url: baseUrl,
          },
        },
      };
    }),
  };

  setJsonLdScript('bbt-catalog-jsonld', itemListSchema);
}
