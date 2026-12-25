/**
 * Un código, dos sitios. `SABLY_TARGET=academy` compila el «modo global» que sirve sably.academy: una sola URL por
 * página, sin país en la ruta, con el precio y la moneda del país de la visita. Con cualquier otro destino el modo
 * está apagado y todo lo de aquí devuelve exactamente lo de sably.co (`/co/…`, `src=sably`).
 *
 * `__SABLY_GLOBAL__` la pone `vite.define` (astro.config.mjs): es una constante de compilación, también en los
 * guiones del navegador, y lo que no aplica al destino desaparece del paquete. Fuera de Vite (pruebas y guiones de
 * Node) no existe y el modo queda apagado; una prueba la enciende con `globalThis.__SABLY_GLOBAL__ = true` antes de
 * importar.
 *
 * Contrato: docs/equipo/2026-12-24/sably-academy/ARQUITECTURA.md (carpeta sably.co).
 */
import { esWebPropia } from './enlaces-propios';

declare const __SABLY_GLOBAL__: boolean | undefined;

export const MODO_GLOBAL: boolean = typeof __SABLY_GLOBAL__ !== 'undefined' && __SABLY_GLOBAL__ === true;

/** Dominio público de este destino; el de producción de sably.co con el modo apagado. */
export const HOST_SITIO = MODO_GLOBAL ? 'sably.academy' : 'sably.co';
export const ORIGEN_SITIO = `https://${HOST_SITIO}`;

/** Nombre del sitio en Google. El de sably.academy es propio (JP, 24-dic-2026): Google no suele dar el mismo a dos webs. */
export const NOMBRE_SITIO = MODO_GLOBAL ? 'Sably Academy' : 'Sably';
/** Firma del <title>: los títulos se guardan con « | Sably» en el CMS y en el código; aquí sale el nombre completo. */
export const tituloFirmado = (titulo: string): string => (MODO_GLOBAL ? titulo.replace(/\| (Blog de )?Sably$/, `| $1${NOMBRE_SITIO}`) : titulo);

/** Etiqueta de origen de los enlaces de Hotmart: dice qué sitio vendió. Es lo ÚNICO que cambia en ellos. */
export const ORIGEN_VENTA = MODO_GLOBAL
  ? { src: 'sablyacademy', utmSource: 'sably.academy' }
  : { src: 'sably', utmSource: 'sably.co' };

/** Países con precio propio (tabla `countries`). El resto del mundo ve dólares. */
export const PAISES_SITIO = ['co', 'mx', 'pe', 'ec', 'cl', 'ar', 'es', 'us'] as const;
export type CodigoPais = (typeof PAISES_SITIO)[number];
export const esPaisSitio = (codigo: string): codigo is CodigoPais => (PAISES_SITIO as readonly string[]).includes(codigo);

/** Base de las rutas de un país: `/co` en sably.co y nada en el modo global. Se usa como `${base}/cursos/`. */
export const basePais = (codigo: string): string => (MODO_GLOBAL ? '' : `/${codigo}`);

/** `rutaPais('co', '/cursos/')` → `/co/cursos/` o `/cursos/`. */
export const rutaPais = (codigo: string, ruta = '/'): string => `${basePais(codigo)}${ruta.startsWith('/') ? ruta : `/${ruta}`}`;

const PREFIJO_PAIS = new RegExp(`^/(?:${PAISES_SITIO.join('|')})(?=/|$)`);

/**
 * La ruta que ve la persona. En el modo global las páginas se resuelven por dentro en `/{país}/…` (ver
 * rutas-globales.ts) y `Astro.url` trae esa ruta interna, que no puede salir en ninguna parte.
 */
export const rutaVisible = (pathname: string): string => (MODO_GLOBAL ? pathname.replace(PREFIJO_PAIS, '') || '/' : pathname);

/** La misma URL con su ruta visible. */
export function urlVisible(url: URL): URL {
  if (!MODO_GLOBAL) return url;
  const visible = new URL(url);
  visible.pathname = rutaVisible(url.pathname);
  return visible;
}

/** Para quién es el sitio cuando no hay una página por país. */
export const LUGAR_GLOBAL = 'Latinoamérica, España y Estados Unidos';

/** El país de la página en los textos fijos («Cursos online en …»). El modo global no nombra el país de la visita. */
export const lugar = (pais: { name: string }): string => (MODO_GLOBAL ? LUGAR_GLOBAL : pais.name);

/** Secciones de sably.co que sably.academy no tiene: ni página, ni API, ni enlace. */
export const SECCION_FUERA = /^\/(?:homologaciones|videos|ingresar|mi-cuenta|narraciones|api\/cuenta|ads\.txt)(?:\/|$)/i;
const HOST_SABLY = /^(?:www\.)?sably\.(?:co|academy)$/i;

/**
 * Un enlace guardado en el CMS (menús, textos, guías), tal como existe en este sitio. En el modo global quita el país
 * (`/co/curso-x/` → `/curso-x/`), convierte los absolutos a sably.co y devuelve `null` si apunta a una sección que
 * aquí no existe o a otra web del mismo dueño: el texto queda, sin enlace.
 */
export function enlaceDelSitio(href: string): string | null {
  if (!MODO_GLOBAL) return href;
  let ruta = href;
  if (/^https?:\/\//i.test(href)) {
    const url = new URL(href);
    if (!HOST_SABLY.test(url.hostname)) return esWebPropia(href) ? null : href;
    ruta = url.pathname + url.search + url.hash;
  }
  if (!ruta.startsWith('/')) return ruta;
  const [, camino = '/', cola = ''] = /^([^?#]*)(.*)$/.exec(ruta)!;
  const conPais = PREFIJO_PAIS.test(camino);
  let limpio = rutaVisible(camino);
  // Las URL antiguas de ciudad (`/co/bogota/curso-x/`) son la ficha del curso.
  const tramos = limpio.split('/').filter(Boolean);
  if (conPais && tramos.length === 2 && tramos[1]!.startsWith('curso-')) limpio = `/${tramos[1]}/`;
  return SECCION_FUERA.test(limpio) ? null : limpio + cola;
}
