/**
 * Interruptor de tema: `sably-classic` (el de siempre) o `sably-v2` (rediseño).
 *
 * El tema por defecto lo decide un ajuste del sitio (plugin sably-operations,
 * `temaPorDefecto`) y, si nadie lo tocó, la variable de entorno
 * `SABLY_TEMA_POR_DEFECTO`. Sin ninguno de los dos, el clásico: V2 nace apagado.
 *
 * `?tema=v2` y `?tema=clasico` fuerzan uno u otro para revisar (`?tema=v2b`, la ficha mejorada). Una página
 * forzada nunca entra en la caché compartida (lleva query, y `canCachePublicPage`
 * rechaza cualquier query), lleva `X-Robots-Tag: noindex` y su canónica es la URL
 * sin parámetros: Google y ChatGPT solo ven la versión por defecto.
 */
export type Tema = 'clasico' | 'v2';

/**
 * Diseños de la ficha de curso: los dos temas y la «V2 mejorada» (`v2b`, 9-dic-2026), que es la ficha V2 con el
 * precio y el botón de pago junto al título en el celular. No es un tema del sitio: solo existe en la ficha.
 */
export type DisenoFicha = Tema | 'v2b';
export const DISENOS_FICHA = ['clasico', 'v2', 'v2b'] as const satisfies readonly DisenoFicha[];

export interface TemaResuelto {
  tema: Tema;
  /** true si la petición pidió un tema con `?tema=`: no se indexa ni se cachea. */
  forzado: boolean;
  /** Solo con `?tema=v2b`: la vista de revisión pide la ficha mejorada (el resto del sitio va en V2). */
  ficha?: DisenoFicha;
}

export const PARAMETRO_TEMA = 'tema';
export const CLAVE_AJUSTE_TEMA = 'plugin:sably-operations:settings:temaPorDefecto';

/** Acepta lo que puede escribir una persona: «v2», «V2», «clasico», «clásico», «classic». */
export function normalizarTema(valor: unknown): Tema | null {
  if (typeof valor !== 'string') return null;
  const v = valor.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  if (v === 'v2' || v === 'sably-v2') return 'v2';
  if (v === 'clasico' || v === 'classic' || v === 'sably-classic') return 'clasico';
  return null;
}

/** El ajuste del panel gana a la variable de entorno; sin ninguno, el clásico. */
export function temaPorDefecto(ajuste: unknown, entorno: unknown): Tema {
  return normalizarTema(ajuste) ?? normalizarTema(entorno) ?? 'clasico';
}

/** Como `normalizarTema`, más la ficha mejorada: «v2b», «V2B», «v2-mejorada». */
export function normalizarFicha(valor: unknown): DisenoFicha | null {
  if (typeof valor === 'string' && /^(v2b|v2-mejorada)$/i.test(valor.trim())) return 'v2b';
  return normalizarTema(valor);
}

export function resolverTema(url: URL, porDefecto: Tema): TemaResuelto {
  const pedido = normalizarFicha(url.searchParams.get(PARAMETRO_TEMA));
  if (!pedido) return { tema: porDefecto, forzado: false };
  // `?tema=v2b` revisa la ficha mejorada: fuera de la ficha es el tema V2 de siempre.
  return pedido === 'v2b' ? { tema: 'v2', forzado: true, ficha: 'v2b' } : { tema: pedido, forzado: true };
}
