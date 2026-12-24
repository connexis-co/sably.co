/**
 * Textos generales del modo global (sably.academy): portada, listado, áreas, nosotros, pie y blog.
 *
 * Los redacta otra tarea en `docs/equipo/2026-12-24/sably-academy/textos-generales.json` y se copian tal cual en
 * `src/data/academy/generales.json`. Todo campo es opcional: lo que falte cae al texto de fábrica de aquí, que nunca
 * nombra el país de la visita. Con el modo apagado `textosGlobales` es `null` y nadie lo lee.
 */
import datos from '../data/academy/generales.json';
import { LUGAR_GLOBAL, MODO_GLOBAL } from './modo-sitio';
import type { Faq } from './faq-honestas';

export interface BloqueGlobal { titulo: string; texto?: string; cuerpo_md?: string }
export interface TextoArea { title?: string; description?: string; h1?: string; intro?: string; cuerpo_md?: string; faqs?: Faq[] }
export interface TextosGlobales {
  portada?: { title?: string; description?: string; h1?: string; subtitulo?: string; bloques?: BloqueGlobal[]; faqs?: Faq[] };
  cursos?: { title?: string; description?: string; h1?: string; intro?: string; faqs?: Faq[] };
  categorias?: Record<string, TextoArea>;
  nosotros?: { title?: string; description?: string; h1?: string; cuerpo_md?: string };
  paises?: { titulo?: string; texto?: string; lista?: string[] };
  pie?: { texto?: string; disponible?: string };
  /** Rótulos cortos del menú, por área (`belleza-online`…) o página (`blog`, `nosotros`, `contacto`, `cursos`). */
  menu?: Record<string, string>;
  blog?: { title?: string; description?: string; h1?: string; intro?: string };
}

export const textosGlobales: TextosGlobales | null = MODO_GLOBAL ? (datos as TextosGlobales) : null;
export const textosDeArea = (slug: string): TextoArea | null => (MODO_GLOBAL ? textosGlobales?.categorias?.[slug] ?? {} : null);

/** Respuestas de la ficha que en sably.co llevan el país, el precio o el cupón: aquí la misma para todas las visitas. */
export const FAQ_PAGO_GLOBAL: Faq = {
  q: '¿Cómo puedo pagar el curso?',
  a: 'El pago se hace en el checkout seguro de Hotmart con tarjeta de crédito o débito, o con PayPal. En varios países de Latinoamérica también hay transferencia o efectivo, según el curso. Los medios disponibles aparecen antes de pagar.',
};
export const RESPUESTA_PRECIO_GLOBAL = 'El precio de hoy está en esta página, en la moneda de tu país o en dólares; puedes cambiarla en el selector de moneda. Si hay un cupón vigente, el enlace de pago ya lo lleva. El importe final lo confirma Hotmart antes de pagar.';

export const FAQS_PORTADA_GLOBAL: Faq[] = [
  { q: '¿Desde qué países puedo tomar los cursos de Sably?', a: `Desde cualquiera. Los cursos son online y en español, y los toman personas de ${LUGAR_GLOBAL}. El precio sale en tu moneda o en dólares.` },
  { q: '¿Recibo un certificado al terminar?', a: 'Sí. Al completar un curso, Hotmart emite un certificado digital de finalización con tu nombre y el del curso.' },
  { q: '¿Cómo se realiza el pago?', a: 'El pago lo procesa Hotmart, con tarjeta, PayPal y los medios locales que cada curso tenga activados en tu país.' },
  { q: '¿Qué pasa si el curso no me gusta?', a: 'Tienes 7 días de garantía: si el curso no cumple tus expectativas, pides en Hotmart el reembolso del 100 % de tu dinero.' },
  { q: '¿Necesito experiencia previa?', a: 'La mayoría de los cursos parten desde cero. El nivel de cada uno aparece en su página.' },
];

export const faqsDeAreaGlobal = (area: string): Faq[] => [
  { q: `¿Puedo aprender ${area} online desde mi país?`, a: `Sí. Los cursos de ${area} de Sably son 100 % online, con clases en video que ves a tu ritmo. Los toman personas de ${LUGAR_GLOBAL}.` },
  { q: '¿Los cursos incluyen certificado?', a: 'Sí. Al completar cada curso, Hotmart emite un certificado digital de finalización.' },
  { q: '¿En qué moneda se pagan?', a: 'El precio aparece en la moneda de tu país cuando Hotmart cobra en ella y, si no, en dólares. Puedes cambiarla en el selector de moneda.' },
  { q: '¿Por cuánto tiempo tengo acceso?', a: 'El acceso es de por vida: pagas una sola vez y puedes repasar las clases cuando quieras.' },
];
