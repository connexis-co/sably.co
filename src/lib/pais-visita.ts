/**
 * País de la visita en el modo global (sably.academy): decide precio, moneda, medios de pago y el `countrycode` del
 * enlace de Hotmart. Nunca cambia title, H1, descripción, canónica, texto ni preguntas.
 *
 * Orden: `?pais=xx` (selector de moneda) → cookie de esa elección → `CF-IPCountry`, que pone Cloudflare. Un país sin
 * precio propio, un valor raro o ninguna señal ven dólares.
 */
import { DEFAULT_COUNTRY } from './countries';
import { MODO_GLOBAL, esPaisSitio, type CodigoPais } from './modo-sitio';

export const PARAMETRO_PAIS = 'pais';
export const COOKIE_PAIS = 'sably_pais';
/** El país con el que se cotiza en dólares para quien no está en la lista. */
export const PAIS_EN_DOLARES: CodigoPais = 'us';
const UN_ANO = 31_536_000;

function valido(valor: string | null | undefined): CodigoPais | null {
  const codigo = valor?.trim().toLowerCase() ?? '';
  return esPaisSitio(codigo) ? codigo : null;
}

function cookieDe(cabecera: string | null): string | null {
  for (const parte of (cabecera ?? '').split(';')) {
    const [nombre, ...resto] = parte.split('=');
    if (nombre?.trim() === COOKIE_PAIS) return resto.join('=').trim();
  }
  return null;
}

/** Lo que la persona eligió en el selector, si es un país de la lista. */
export const paisElegido = (peticion: Request): CodigoPais | null =>
  valido(new URL(peticion.url).searchParams.get(PARAMETRO_PAIS));

export interface Visita {
  /** País con el que se cotiza y se pinta la página: uno de los ocho. */
  pais: CodigoPais;
  /**
   * País que va en `countrycode` del enlace de Hotmart (ISO 3166-1, mayúsculas). Es el mismo salvo para quien nos visita
   * desde fuera de los ocho: ve dólares, pero el checkout tiene que abrirse en SU país. Hotmart lo acepta y le ofrece
   * su moneda y sus medios (comprobado el 24-dic-2026 en la cotización: GT, BO, CR, DO, UY, PY y FR). Un código que no
   * existe lo toma por Brasil, así que sin país conocido se queda el de los dólares.
   */
  comprador: string;
}

/** `XX` (desconocido) y `T1` (Tor) son respuestas de Cloudflare, no países. */
const PAIS_ISO = /^[A-Z]{2}$/;
function paisDeCloudflare(peticion: Request): string | null {
  const codigo = peticion.headers.get('cf-ipcountry')?.trim().toUpperCase() ?? '';
  return PAIS_ISO.test(codigo) && codigo !== 'XX' ? codigo : null;
}

export function detectarVisita(peticion: Request): Visita {
  const elegido = paisElegido(peticion) ?? valido(cookieDe(peticion.headers.get('cookie')));
  if (elegido) return { pais: elegido, comprador: elegido.toUpperCase() };
  const real = paisDeCloudflare(peticion);
  const pais = valido(real);
  return pais ? { pais, comprador: pais.toUpperCase() } : { pais: PAIS_EN_DOLARES, comprador: real ?? PAIS_EN_DOLARES.toUpperCase() };
}

export const detectarPais = (peticion: Request): CodigoPais => detectarVisita(peticion).pais;

/** Preferencia de moneda (no es un identificador): un año, solo este sitio. */
export const cookiePais = (codigo: CodigoPais): string => `${COOKIE_PAIS}=${codigo}; Path=/; Max-Age=${UN_ANO}; SameSite=Lax; Secure`;

/** País con el que se pinta una página que no lo lleva en la ruta (blog, nosotros, legales, contacto). */
export const paisDeLaPagina = (locals: { sablyPais?: string }): string =>
  (MODO_GLOBAL ? locals.sablyPais ?? PAIS_EN_DOLARES : DEFAULT_COUNTRY);

/** País del comprador para el enlace de pago; el de la página con el modo apagado o si coincide. */
export const paisDelComprador = (locals: { sablyComprador?: string }, pais: string): string =>
  (MODO_GLOBAL ? locals.sablyComprador?.toLowerCase() ?? pais : pais);

/** Junto al precio en dólares, para quien compra desde fuera de los ocho países. */
export const NOTA_MONEDA_LOCAL = 'Hotmart puede mostrarte el total en tu moneda local al pagar.';
