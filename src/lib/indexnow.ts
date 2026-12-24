/**
 * IndexNow al publicar: avisa a Bing (y a Yandex, Naver, Seznam y Yep) de que una ficha o una entrada cambió.
 * ChatGPT busca sobre todo en el índice de Bing, así que una página nueva o editada llega antes a sus respuestas.
 * Solo avisa: no cambia URL, canónicas ni contenido. La clave es pública por diseño (public/<clave>.txt,
 * la misma que usa scripts/indexar.mjs). Solo corre en producción: dev.sably.co nunca avisa.
 */
import { HOST_SITIO, ORIGEN_SITIO, rutaPais } from './modo-sitio';

export const CLAVE_INDEXNOW = '60efb6327213c3f264d445b5357cb63d';
const SITIO_PRODUCCION = ORIGEN_SITIO;

interface Entrada { slug?: unknown; data?: unknown; [campo: string]: unknown }

function datosDe(entrada: Entrada) {
  const datos = (entrada.data && typeof entrada.data === 'object' ? entrada.data : entrada) as Record<string, unknown>;
  const slug = typeof entrada.slug === 'string' ? entrada.slug : typeof datos.slug === 'string' ? datos.slug : '';
  return { datos, slug };
}

/**
 * Las URL públicas que cambian al publicar una entrada. Un curso existe en cada país (`/{país}/{curso}/`, la misma
 * estructura que cita ChatGPT); uno sin producto en Hotmart (PENDIENTE) lleva noindex y no se avisa.
 */
export function urlsAlPublicar(coleccion: string, entrada: Entrada, paises: readonly string[], sitio = SITIO_PRODUCCION): string[] {
  const { datos, slug } = datosDe(entrada);
  if (!/^[a-z0-9-]+$/.test(slug)) return [];
  if (coleccion === 'blog') return [`${sitio}/blog/${slug}/`];
  if (coleccion !== 'courses') return [];
  const hotmart = String(datos.hotmart_url ?? datos.hotmartUrl ?? '');
  if (!hotmart || /PENDIENTE/i.test(hotmart)) return [];
  return [...new Set(paises.map((pais) => `${sitio}${rutaPais(pais, `/${slug}/`)}`))];
}

export const esProduccion = (sitio: string): boolean => sitio.replace(/\/+$/, '') === SITIO_PRODUCCION;

/** Un solo envío, con espera corta: si IndexNow falla, la publicación sigue igual y Bing lo verá con el sitemap. */
export async function avisarIndexNow(urls: string[], registro: { info: (m: string, d?: object) => void; warn: (m: string, d?: object) => void }, pedir: typeof fetch = fetch): Promise<number | null> {
  if (!urls.length) return null;
  try {
    const r = await pedir('https://api.indexnow.org/indexnow', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ host: HOST_SITIO, key: CLAVE_INDEXNOW, keyLocation: `${SITIO_PRODUCCION}/${CLAVE_INDEXNOW}.txt`, urlList: urls }),
      signal: AbortSignal.timeout(8000),
    });
    registro.info('IndexNow', { urls: urls.length, estado: r.status });
    return r.status;
  } catch (e) {
    registro.warn('IndexNow no respondió', { error: (e as Error).message });
    return null;
  }
}
