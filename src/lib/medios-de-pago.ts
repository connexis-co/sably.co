/**
 * Medios de pago locales que el checkout de Hotmart admite en cada país, según
 * su centro de ayuda («¿Qué métodos de pago están disponibles y cómo puedo
 * habilitarlos para mi producto?», actualizado el 19-oct-2026):
 * https://help.hotmart.com/es/article/25588460435085/
 *
 * Sustituyen a los que escribieron las variantes de país: Daviplata (Colombia)
 * y Bizum (España) no figuran en esa lista. Tarjeta y PayPal valen en todos los
 * países. Cada curso solo muestra los medios que su creador activó, así que la
 * respuesta remite al checkout en vez de prometerlos.
 */
import censoLeido from '../data/medios-de-pago.json';
import type { Faq } from './faq-honestas';

export const LOCALES: Record<string, string[]> = {
  co: ['PSE', 'Nequi', 'Bancolombia', 'Efecty'],
  mx: ['OXXO', 'SPEI', 'Mercado Pago', 'Kueski'],
  pe: ['Yape', 'PagoEfectivo'],
  ar: ['Mercado Pago'],
  cl: ['MACH', 'Servipag', 'Sencillito'],
  es: ['SEPA', 'Klarna', 'SeQura'],
  us: ['Venmo', 'Apple Pay', 'Klarna'],
};

const enumerar = (items: string[]) =>
  items.length > 1 ? `${items.slice(0, -1).join(', ')} o ${items.at(-1)}` : items.join('');

/**
 * Lo que la página de pago de Hotmart ofrece por curso y país (scripts/censar-medios-pago.mjs), leído el día `leido`.
 * No es la lista general del centro de ayuda (`LOCALES`): el 22-dic-2026, de 112 cursos, 12 no tenían Nequi en
 * Colombia, 14 no tenían Mercado Pago en México, y ni SeQura ni Venmo salieron en ninguno.
 */
export interface CensoMedios {
  leido: string | null;
  cursos: Record<string, { garantia: number | null; medios: Record<string, string[]>; cuotasObligatorias?: Record<string, number> }>;
}
const CENSO = censoLeido as unknown as CensoMedios;

/** Código de Hotmart → nombre que reconoce el comprador, en el orden en que se enumeran. Lo que no esté aquí no se nombra. */
const NOMBRES: [codigo: string, nombre: string][] = [
  ['NEQUI', 'Nequi'], ['DIRECT_DEBIT:PSE', 'PSE'], ['BANCOLOMBIA', 'Bancolombia'], ['YAPE', 'Yape'],
  ['CASH_PAYMENT:OXXO', 'OXXO'], ['DIRECT_DEBIT:SPEI', 'SPEI'], ['MERCADO_PAGO', 'Mercado Pago'],
  ['MACH_PAY', 'MACH'], ['SERVIPAG', 'Servipag'],
  ['CREDIT_CARD', 'tarjeta'],
  ['CASH_PAYMENT:EFECTY', 'Efecty'], ['CASH_PAYMENT:PAGO_EFECTIVO', 'PagoEfectivo'], ['CASH_PAYMENT:SENCILLITO', 'Sencillito'],
  ['PAYPAL', 'PayPal'], ['KLARNA', 'Klarna'], ['APPLE_PAY', 'Apple Pay'], ['GOOGLE_PAY', 'Google Pay'],
  ['DIRECT_DEBIT:SEPA', 'débito SEPA'], ['ADDI', 'Addi'], ['KUESKI', 'Kueski'],
];
const EN_TODAS_PARTES = ['CREDIT_CARD', 'PAYPAL'];

/** Los medios de este curso en este país. Si el curso no se ha leído, solo los que tienen todos los cursos del país. */
export function mediosDeCurso(slug: string, pais: string, censo: CensoMedios = CENSO): string[] {
  const leidos = Object.values(censo.cursos).flatMap((c) => (c.medios[pais] ? [c.medios[pais]] : []));
  const codigos = censo.cursos[slug]?.medios[pais]
    ?? (leidos.length ? leidos.reduce((a, b) => a.filter((m) => b.includes(m))) : EN_TODAS_PARTES);
  return NOMBRES.filter(([codigo]) => codigos.includes(codigo)).map(([, nombre]) => nombre);
}

/** «Nequi, PSE, Bancolombia, tarjeta o Efecty»; con `maximo`, los primeros. */
export function listaDeMedios(medios: string[], maximo = medios.length): string {
  const texto = enumerar(medios.slice(0, maximo));
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

/** Días de garantía que Hotmart aplica al curso; `null` si no se ha leído: la ficha no la anuncia. */
export const diasDeGarantia = (slug: string, censo: CensoMedios = CENSO): number | null => censo.cursos[slug]?.garantia || null;

/** Número de cuotas si con tarjeta no se puede pagar de una vez (peluquería, 9); `null` en los demás. */
export const cuotasObligatorias = (slug: string, pais: string, censo: CensoMedios = CENSO): number | null =>
  censo.cursos[slug]?.cuotasObligatorias?.[pais] ?? null;

/** La pregunta de pago de la ficha. Con `medios` (los del curso, `mediosDeCurso`) nombra solo los que ese curso tiene. */
export function faqPagoPais(country: { code: string; name: string }, medios?: string[]): Faq {
  const locales = medios ? medios.filter((m) => m !== 'tarjeta' && m !== 'PayPal') : LOCALES[country.code] ?? [];
  const extra = !locales.length
    ? ''
    : medios
      ? ` Desde ${country.name} puedes pagar este curso también con ${enumerar(locales)}.`
      : ` Desde ${country.name} el checkout admite además ${enumerar(locales)}, si el curso los tiene activados.`;
  return {
    q: `¿Cómo puedo pagar desde ${country.name}?`,
    a: `El pago se hace en el checkout seguro de Hotmart con tarjeta de crédito o débito, o con PayPal.${extra} Los medios disponibles aparecen antes de pagar.`,
  };
}
