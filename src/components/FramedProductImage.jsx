import React from 'react';
import { parseImageFraming } from '../lib/imageFraming';

export default function FramedProductImage({
  url,
  alt,
  zoomOverride,
  offsetYOverride,
  hoverZoom = false,
  imgClassName = 'max-h-full max-w-full object-contain',
  loading,
}) {
  const parsed = parseImageFraming(url);
  const zoom = zoomOverride !== undefined ? zoomOverride : parsed.zoom;
  const offsetY = offsetYOverride !== undefined ? offsetYOverride : parsed.offsetY;

  if (!parsed.src) return null;

  return (
    <img
      src={parsed.src}
      alt={alt}
      loading={loading}
      referrerPolicy="no-referrer"
      style={{ '--img-zoom': zoom, '--img-y': `${offsetY}%` }}
      className={`framed-product-img ${
        hoverZoom ? 'framed-product-img-hover transition-transform duration-300' : ''
      } ${imgClassName}`}
    />
  );
}
