/**
 * El `Offer` de un curso en el JSON-LD de un listado, con las mismas reglas que
 * el de su ficha (src/lib/ficha.ts): lo que se paga hoy según `cotizarCurso`,
 * en la moneda del checkout y con la fecha hasta la que ese importe no cambia.
 *
 * Reglas puras, sin base de datos ni red, para poder probarlas.
 */
import { precioDeTarjeta, type CotizacionCurso, type PrecioTarjeta } from '@/lib/precio-tarjeta';
import { finDelTramo, type PromoCtx, type Promocion } from '@/lib/promo';

export interface CotizacionParaMarcado extends Omit<CotizacionCurso, 'reduced' | 'coupon'> {
  conOferta: boolean;
  coupon: string | null;
  quote: { reduced: number | null } | null;
  promoRow: Promocion | null;
  promoCtx: PromoCtx;
}

export interface OfertaMarcado {
  precio: PrecioTarjeta;
  /**
   * Fin (ms) del tramo con el mismo cupón y el mismo porcentaje: si la campaña
   * siguiente empalma sin hueco y deja el mismo precio, el final de la última.
   * `null` sin cupón o si el tramo no tiene cierre: no se inventa una fecha.
   */
  validaHasta: number | null;
}

/** `null` = no hay importe que declarar (curso sin checkout o sin precio de Hotmart). */
export function ofertaParaMarcado(c: CotizacionParaMarcado, proximas: Promocion[]): OfertaMarcado | null {
  const precio = precioDeTarjeta({
    sinProducto: c.sinProducto,
    conPrecio: c.conPrecio,
    currency: c.currency,
    baseAmount: c.baseAmount,
    reduced: c.conOferta && c.quote ? c.quote.reduced : null,
    coupon: c.conOferta ? c.coupon : null,
    saving: c.saving,
  });
  if (!precio) return null;
  return { precio, validaHasta: precio.normal !== null && c.promoRow ? finDelTramo(proximas, c.promoRow, c.promoCtx) : null };
}
