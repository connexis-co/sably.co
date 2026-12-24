/**
 * Rutas del modo global (sably.academy). Las páginas son las mismas de sably.co (`src/pages/[country]/…`): la
 * frontera de Node (request-handler.ts) resuelve por dentro `/cursos/` como `/{país de la visita}/cursos/`, con los
 * mismos cargadores y vistas. Por fuera ninguna URL lleva país: `/co/…` y las secciones que no existen aquí dan 404.
 */
import { SECCION_FUERA, esPaisSitio } from './modo-sitio';

/** Primer tramo que ya tiene su página o su archivo y no es ni un curso ni un listado. */
const PROPIAS = new Set(['_astro', '_emdash', '_image', '_server-islands', 'admin', 'api', 'internal', 'cdn-cgi', '404', 'blog', 'contacto', 'legal',
  'nosotros', 'health', 'sitemap', 'sitemaps', 'v2-blog', 'v2', 'og', 'brand', 'covers', 'heroes']);

export type RutaGlobal = { tipo: 'fuera' } | { tipo: 'propia' } | { tipo: 'pais'; destino: string };

/** Qué hacer con la ruta pedida. `destino` es la ruta interna, con el país de la visita. */
export function resolverRutaGlobal(pathname: string, pais: string): RutaGlobal {
  const tramos = pathname.split('/').filter(Boolean);
  const primero = tramos[0]?.toLowerCase() ?? '';
  if (esPaisSitio(primero) || SECCION_FUERA.test(pathname)) return { tipo: 'fuera' };
  if (!tramos.length) return { tipo: 'pais', destino: `/${pais}/` };
  if (PROPIAS.has(primero) || /\.[a-z0-9]{2,12}$/i.test(tramos.at(-1)!)) return { tipo: 'propia' };
  const interna = primero === 'cursos' ? tramos.length <= 2
    : primero === 'creadores' ? tramos.length === 2
      : tramos.length === 1;
  return interna ? { tipo: 'pais', destino: `/${pais}/${tramos.join('/')}/` } : { tipo: 'propia' };
}
