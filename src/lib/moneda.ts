/**
 * Aritmética y formato de precios. SIN datos: este módulo lo importan tanto el
 * build (hotmartLive.ts) como los scripts de cliente, y si viviera junto al
 * JSON de datos vivos, cada página arrastraría el catálogo entero al bundle.
 *
 * Es también la costura con el backend futuro: la promoción activa llega de
 * /api/v1/promo y el precio base de /api/v1/precios; cuando el panel Laravel
 * exista alimentará esas mismas dos fuentes y esta lógica queda igual.
 */

/** `$165.450 COP`, `US$49,99` — el número que cobra el checkout, sin convertir. */
export function formatMonto(monto: number, moneda: string): string {
  const decimales = Number.isInteger(monto) ? 0 : 2;
  const n = new Intl.NumberFormat('es-CO', {
    minimumFractionDigits: decimales,
    maximumFractionDigits: decimales,
  }).format(monto);
  return moneda === 'USD' ? `US$${n}` : `$${n} ${moneda}`;
}

/**
 * «COP», «USD» o «COP y USD»: las monedas que de verdad muestran las tarjetas
 * de un catálogo, la local primero. Manda la cotización de cada curso (tabla
 * hotmart_cotizacion): en Argentina los 112 cotizan en ARS (24-dic-2026) y en
 * Ecuador en dólares, y un curso puede no tener precio local.
 */
export function listaMonedas(monedas: Iterable<string>, local: string): string {
  const unicas = [...new Set(monedas)].filter(Boolean)
    .sort((a, b) => (a === local ? -1 : b === local ? 1 : a.localeCompare(b)));
  if (!unicas.length) return local;
  return unicas.length === 1 ? unicas[0]! : `${unicas.slice(0, -1).join(', ')} y ${unicas.at(-1)}`;
}

/**
 * Precio con el cupón aplicado, redondeado hacia abajo igual que Hotmart.
 * Verificado en el checkout: 165.814 COP con −25 % muestra 124.360 (no
 * 124.361, que daría el redondeo al más cercano). Enteros en monedas sin
 * decimales; centavos en USD/EUR.
 */
export function precioConDescuento(monto: number, moneda: string, pct: number): number {
  const factor = 1 - pct / 100;
  return moneda === 'USD' || moneda === 'EUR'
    ? Math.floor(monto * factor * 100) / 100
    : Math.floor(monto * factor);
}
