const FRAME_MARKER = '#bbt_frame=';

export const MIN_IMAGE_ZOOM = 0.5;
export const MAX_IMAGE_ZOOM = 2.2;
export const MIN_IMAGE_OFFSET_Y = -35;
export const MAX_IMAGE_OFFSET_Y = 35;

const clamp = (val, min, max) => Math.min(max, Math.max(min, val));

export function stripImageFraming(url) {
  if (!url || typeof url !== 'string') return '';
  const idx = url.indexOf(FRAME_MARKER);
  return idx === -1 ? url : url.slice(0, idx);
}

export function parseImageFraming(url) {
  if (!url || typeof url !== 'string') {
    return { src: '', zoom: 1, offsetY: 0, isCustom: false };
  }

  const idx = url.indexOf(FRAME_MARKER);
  if (idx === -1) {
    return { src: url, zoom: 1, offsetY: 0, isCustom: false };
  }

  const src = url.slice(0, idx);
  const rawParams = url.slice(idx + FRAME_MARKER.length);
  let zoom = 1;
  let offsetY = 0;

  for (const part of rawParams.split(',')) {
    const [k, v] = part.split(':');
    const num = Number(v);
    if (!Number.isFinite(num)) continue;
    if (k === 'z') zoom = clamp(num, MIN_IMAGE_ZOOM, MAX_IMAGE_ZOOM);
    if (k === 'y') offsetY = clamp(num, MIN_IMAGE_OFFSET_Y, MAX_IMAGE_OFFSET_Y);
  }

  zoom = Math.round(zoom * 100) / 100;
  offsetY = Math.round(offsetY);

  return {
    src,
    zoom,
    offsetY,
    isCustom: zoom !== 1 || offsetY !== 0,
  };
}

export function encodeImageFraming(url, zoom = 1, offsetY = 0) {
  const base = stripImageFraming(url);
  if (!base) return '';

  const safeZoom = Math.round(clamp(Number(zoom) || 1, MIN_IMAGE_ZOOM, MAX_IMAGE_ZOOM) * 100) / 100;
  const safeOffsetY = Math.round(
    clamp(Number(offsetY) || 0, MIN_IMAGE_OFFSET_Y, MAX_IMAGE_OFFSET_Y)
  );

  if (safeZoom === 1 && safeOffsetY === 0) {
    return base;
  }

  return `${base}${FRAME_MARKER}z:${safeZoom.toFixed(2)},y:${safeOffsetY}`;
}
