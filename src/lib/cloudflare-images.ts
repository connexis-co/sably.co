import { MODO_GLOBAL, ORIGEN_SITIO } from './modo-sitio';

/** Public delivery variants; source URLs stored in EmDash remain unchanged. */
export const IMAGE_WIDTHS = [96, 160, 320, 480, 768, 1024, 1280, 1600];

export function cloudflareImageUrl(src: string, width: number, siteOrigin?: string): string | undefined {
  const origin = siteOrigin?.replace(/\/+$/, '');
  // Cloudflare's origin fetch cannot authenticate against the private dev gate.
  // En sably.academy, solo si la zona tiene activadas las transformaciones de imagen (PUBLIC_CF_IMAGENES=1 al compilar):
  // sin ellas `/cdn-cgi/image/…` responde 404 y no quedaría ni la foto original.
  if (MODO_GLOBAL && import.meta.env?.PUBLIC_CF_IMAGENES !== '1') return undefined;
  if (origin !== ORIGEN_SITIO || !Number.isFinite(width) || width <= 0) return undefined;
  if (src.startsWith('//')) return undefined;
  let source: URL;
  try { source = new URL(src, origin); } catch { return undefined; }
  if (![ORIGEN_SITIO, 'https://cdn.sably.co'].includes(source.origin) || source.username || source.password || source.search || source.hash) return undefined;
  const native = source.origin === origin && source.pathname.startsWith('/_emdash/api/media/file/');
  const publicAsset = /^\/(?:covers|heroes)\//.test(source.pathname);
  if ((!native && !publicAsset) || /\.(?:svg|gif)$/i.test(source.pathname)) return undefined;
  const path = source.origin === origin ? source.pathname.slice(1) : source.href;
  // Opciones separadas con la coma codificada: Cloudflare la acepta igual (mismos bytes, formato y
  // caché, comprobado el 25-nov-2026) y Bing, que corta el `srcset` en cada coma, deja de pedir
  // rutas inventadas como `/curso/onerror=redirect/_emdash/…`.
  return `/cdn-cgi/image/${[`width=${Math.min(Math.round(width), 1600)}`, 'quality=80', 'format=auto', 'fit=scale-down', 'onerror=redirect'].join('%2C')}/${path}`;
}

export function imageWidths(width: number): number[] {
  if (!Number.isFinite(width) || width <= 0) return [];
  const max = Math.min(Math.round(width), 1600);
  return [...new Set([...IMAGE_WIDTHS.filter(w => w < max), max])];
}
