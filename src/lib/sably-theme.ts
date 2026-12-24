import { basePais, enlaceDelSitio } from './modo-sitio';

/** A CMS URL is data, never an executable protocol. */
function urlSegura(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const url = value.trim();
  if (url.startsWith('/') && !url.startsWith('//')) return url;
  if (url.startsWith('#')) return url;
  try { return ['https:', 'http:', 'mailto:', 'tel:'].includes(new URL(url).protocol) ? url : null; }
  catch { return null; }
}

/** La misma, como existe en este sitio: en el modo global, sin país y sin secciones que aquí no están. */
export function safeEditorialUrl(value: unknown): string | null {
  const url = urlSegura(value);
  return url === null ? null : enlaceDelSitio(url);
}

/** Stored menus use /co as their neutral market; render them in the selected market. */
export function marketMenuUrl(value: string, country: string): string | null {
  const url = safeEditorialUrl(value);
  return url?.replace(/^\/co(?=\/|$)/, basePais(country)) ?? null;
}
