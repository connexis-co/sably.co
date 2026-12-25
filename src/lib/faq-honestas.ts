/**
 * FAQ de ficha sin precios, descuentos ni medios de pago inventados.
 *
 * Las 968 variantes de país se redactaron con IA en agosto y cada una fijó su
 * propio precio en las FAQ («El precio de $32 USD ya es el precio final»), un
 * «40 % de descuento de lanzamiento» y medios de pago por país que nadie
 * verificó en el checkout (Daviplata y Bizum ni existen en Hotmart; ver
 * medios-de-pago.ts). Los precios cambiaron y
 * esas respuestas no: el 27-oct, en 180 de las 201 fichas cuya FAQ daba un
 * precio del curso, ese precio difería más de un 20 % del de la oferta, y el
 * FAQPage repetía la cifra falsa a Google y a los LLM.
 *
 * El texto vive en el CMS, así que se corrige al pintar y no en la fuente: una
 * reimportación no lo devuelve. Lo que se cae se sustituye por una respuesta
 * construida con el precio que la propia ficha muestra.
 */

import { fechaFinPromo } from './fecha-promo';

export interface Faq {
  q: string;
  a: string;
}

/** Un importe con su moneda: «$32 USD», «US$49,99», «35 dólares», «29 €». */
const IMPORTE =
  /(?:US\$|\$|€|S\/)\s?\d[\d.,]*|\d[\d.,]*\s?(?:USD|EUR|COP|MXN|PEN|CLP|ARS|d[oó]lares?|euros?|soles|pesos)\b/i;

/** Palabras que hacen del importe el precio del curso. */
const PRECIO =
  /\b(?:precio|valor|pago|pagas|pagar|cobro|cargo|cuesta|costo|coste|inversi[oó]n|importe|monto|tarifa|matr[ií]cula)\b/i;

/* Frases en las que el importe es de lo que cobra el alumno a sus clientes o de
   lo que cuestan los materiales: no hablan del precio del curso. */
const NEGOCIO =
  /\b(?:cobrar|cobras|cobran|ganar|ganancias?|clientes?|vender|vendes|venden|se vende|servicios?|sesi[oó]n|por hora|materiales|kit|insumos|herramientas)\b/i;

/** Un descuento concreto que la ficha no puede respaldar. */
const DESCUENTO =
  /\d+\s?%\s*(?:de\s+)?(?:descuento|dto\.?)|descuento\s+(?:del?\s+)?\d+\s?%|(?:descuento|precio|oferta|promoci[oó]n)\s+de\s+lanzamiento/i;

/** Medios de pago concretos: dependen del checkout de cada país y no se verificaron. */
const MEDIO_DE_PAGO =
  /\b(?:Nequi|Daviplata|PSE|Efecty|Baloto|Bizum|OXXO|Yape|Plin|PagoEfectivo|Mercado\s?Pago|Rapipago|Pago\s?F[aá]cil|Webpay|Khipu|SPEI|PayPal|Discover|American Express|Amex|transferencia bancaria|criptomonedas?)\b/i;

/** «Pago único», «sin mensualidades»: falso en un curso que con tarjeta solo se paga en cuotas (peluquería). */
const SIN_CUOTAS = /\bpago único\b|\bun solo pago\b|\bsin (?:mensualidades|cuotas)\b/i;

const PREGUNTA_PRECIO = '¿Cuánto cuesta el curso?';
/** ¿La pregunta ya es la del precio del curso? «¿Cuánto cuesta montar un taller?» no lo es. */
const PREGUNTA_POR_EL_PRECIO = /\b(?:cu[aá]nto (?:cuesta|vale|sale)|precio|valor)\b.*\b(?:curso|programa|formaci[oó]n|inscripci[oó]n)\b/i;
const PREGUNTA_DE_PAGO = /\bpag(?:o|ar|as)\b|\bmoneda\b/i;

type Motivo = 'precio' | 'descuento' | 'medio-de-pago';

/** Por qué una FAQ no se puede publicar, o null si se puede. */
export function motivoFaqFalsa(faq: Faq): Motivo | null {
  const texto = `${faq.q} ${faq.a}`;
  /* La palabra de precio suele ir en la pregunta y el importe en la respuesta;
     lo que descarta un importe de negocio es su propia frase. */
  const frases = texto.split(/(?<=[.?!])\s+/);
  if (PRECIO.test(texto) && frases.some((f) => IMPORTE.test(f) && !NEGOCIO.test(f))) return 'precio';
  if (DESCUENTO.test(texto)) return 'descuento';
  if (MEDIO_DE_PAGO.test(texto)) return 'medio-de-pago';
  return null;
}

interface Contexto {
  /**
   * El precio de LISTA tal como lo pinta la ficha («US$49,99», «$294.950 COP»):
   * el importe sin cupón, el que la caja de compra muestra tachado cuando hay
   * promoción. Nunca el rebajado: hasta el 24-nov-2026 se pasaba aquí el precio
   * con cupón y la respuesta llamaba «precio de lista» a 93.067 COP mientras la
   * caja decía que el de lista era 186.134.
   */
  /** `null` cuando la ficha no pudo leer el precio en Hotmart: la respuesta no da cifra. */
  precioTexto: string | null;
  /** La promoción que la caja de compra aplica ahora mismo, si hay alguna. */
  oferta?: { precio: string; cupon: string; hasta: number | null } | null;
  /** La FAQ de pago con los medios verificados del país; nunca se filtra. */
  faqPago: Faq;
  /** Cuotas con las que Hotmart cobra siempre este curso con tarjeta (medios-de-pago.ts, `cuotasObligatorias`). */
  cuotas?: number | null;
  /** Venta en pausa (venta-pausada.ts): no hay precio que dar ni pago al que mandar. */
  ventaPausada?: boolean;
  /** Respuesta fija a «¿Cuánto cuesta?», sin cifra (modo global: las preguntas no cambian con el país de la visita). */
  respuestaPrecio?: string;
}

export const RESPUESTA_EN_PAUSA = 'Las inscripciones de este curso están en pausa. Escríbenos por WhatsApp o déjanos tus datos y te avisamos cuando se pueda comprar.';

/** Respuesta de precio: el de lista y, aparte, lo que queda con el cupón vigente. */
export function respuestaPrecio(precioTexto: string | null, oferta?: Contexto['oferta'], cuotas?: number | null): string {
  if (precioTexto === null) return 'El precio en tu moneda lo ves en Hotmart antes de pagar: esta página no lo muestra porque no pudo leerlo en Hotmart en este momento.';
  if (cuotas) return `El precio total es ${precioTexto}. Con tarjeta, Hotmart lo cobra en ${cuotas} cuotas mensuales; el importe de cada una lo ves antes de pagar.`;
  if (!oferta) {
    return `El precio de lista es ${precioTexto}. Si hay una promoción vigente, el precio con descuento aparece en esta página antes de pagar.`;
  }
  const vigencia = oferta.hasta ? ` hasta el ${fechaFinPromo(oferta.hasta)} (hora de Colombia)` : '';
  return `El precio de lista es ${precioTexto}. Con el cupón ${oferta.cupon}, que esta página aplica al enlace de pago, queda en ${oferta.precio}${vigencia}. El importe final lo confirma Hotmart antes de pagar.`;
}

/** La respuesta «es de pago único, sin mensualidades» de un curso que Hotmart cobra en cuotas: cambia solo esas frases. */
function conCuotas(faq: Faq, cuotas: number): Faq {
  const frases = faq.a.split(/(?<=[.?!])\s+/).filter((f) => !SIN_CUOTAS.test(f));
  return { q: faq.q, a: [`No es gratis ni es una suscripción: con tarjeta, Hotmart divide el precio total en ${cuotas} cuotas mensuales y no cobra nada más al terminarlas.`, ...frases].join(' ') };
}

/**
 * Quita las FAQ con precio, descuento o medio de pago inventados. La primera
 * que se cae deja su sitio a una de precio con la cifra de la ficha; si con
 * ella se fue la única pregunta de pago, se añade la verificada del país.
 * Si no se cae ninguna y nadie responde cuánto cuesta el curso, la de precio
 * se añade antes de la pregunta de pago (o al final): 224 fichas no la tenían.
 */
export function faqsHonestas(faqs: Faq[], { precioTexto, oferta, faqPago, cuotas = null, ventaPausada = false, respuestaPrecio: fija }: Contexto): Faq[] {
  const faqPrecio: Faq = {
    q: PREGUNTA_PRECIO,
    a: ventaPausada ? RESPUESTA_EN_PAUSA : fija ?? respuestaPrecio(precioTexto, oferta, cuotas),
  };
  const salida: Faq[] = [];
  let cayoAlguna = false;
  for (const faq of faqs) {
    if (faq === faqPago || !motivoFaqFalsa(faq)) {
      salida.push(cuotas && SIN_CUOTAS.test(faq.a) ? conCuotas(faq, cuotas) : faq);
    } else if (!cayoAlguna) {
      cayoAlguna = true;
      salida.push(faqPrecio);
    }
  }
  if (!cayoAlguna && !ventaPausada && !salida.some((f) => PREGUNTA_POR_EL_PRECIO.test(f.q))) {
    const pago = salida.findIndex((f) => PREGUNTA_DE_PAGO.test(f.q));
    salida.splice(pago < 0 ? salida.length : pago, 0, faqPrecio);
  }
  /* Basta con mirar las preguntas: «una vez completado el pago» en otra
     respuesta no explica cómo se paga. */
  if (cayoAlguna && !ventaPausada && !salida.some((f) => f !== faqPrecio && PREGUNTA_DE_PAGO.test(f.q))) {
    salida.splice(salida.indexOf(faqPrecio) + 1, 0, faqPago);
  }
  return salida;
}
