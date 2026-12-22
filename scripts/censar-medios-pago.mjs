#!/usr/bin/env node
/**
 * Medios de pago, garantía y cuotas de cada curso en cada país, tal como los da la página de pago de Hotmart.
 *
 *   node scripts/censar-medios-pago.mjs                       # los 8 países → src/data/medios-de-pago.json
 *   node scripts/censar-medios-pago.mjs --paises co,mx        # solo esos; lo demás se conserva
 *   node scripts/censar-medios-pago.mjs --cursos curso-de-masajes
 *
 * Solo lee: es la misma consulta pública con la que la ficha pide el precio (src/lib/checkout-price.ts), sin
 * enlace de comisión (no cuenta como clic), de una en una y con pausa. Lo que no se pudo leer conserva el dato
 * anterior o queda sin dato, y la ficha dice entonces solo «Tarjeta o PayPal» (src/lib/medios-de-pago.ts).
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const opcion = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };
const ruta = (r) => fileURLToPath(new URL(`../${r}`, import.meta.url));
const SALIDA = opcion('salida', ruta('src/data/medios-de-pago.json'));
const fuentes = JSON.parse(readFileSync(ruta('src/data/fuentes-precios.json'), 'utf8'));
const PAISES = opcion('paises', 'co,mx,pe,ec,cl,ar,es,us').split(',');
const CURSOS = opcion('cursos', Object.keys(fuentes).join(',')).split(',');
const PAUSA_MS = 550;
const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));

async function leer(fuente, pais) {
  const r = await fetch('https://pay.hotmart.com/api/next/load', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10_000),
    headers: { 'content-type': 'application/json', origin: 'https://pay.hotmart.com', referer: `https://pay.hotmart.com/${fuente.codigo}${fuente.oferta ? `?off=${fuente.oferta}` : ''}` },
    body: JSON.stringify({ items: [{ affiliation: fuente.codigo, quantity: 1, ...(fuente.oferta ? { offer: fuente.oferta } : {}) }], countryIsoCode: pais.toUpperCase(), device: 'DESKTOP' }),
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const producto = (await r.json())?.data?.products?.find((p) => String(p.id) === String(fuente.product));
  const metodos = producto?.offer?.paymentMethods;
  if (!metodos?.length) throw new Error('sin medios de pago');
  const tarjeta = metodos.find((m) => m.type === 'CREDIT_CARD');
  /* Pago obligatorio en cuotas: la tarjeta no ofrece pagar de una vez (peluquería, 9 cuotas). */
  const cuotas = tarjeta?.installments?.length ? Math.min(...tarjeta.installments.map((c) => c.number)) : 1;
  return {
    garantia: producto.warrantyDays ?? null,
    medios: [...new Set(metodos.map((m) => (m.additionalData?.provider ? `${m.type}:${m.additionalData.provider}` : m.type)))].sort(),
    cuotas: cuotas > 1 ? cuotas : null,
  };
}

const datos = existsSync(SALIDA) ? JSON.parse(readFileSync(SALIDA, 'utf8')) : { leido: null, cursos: {} };
const fallos = [];
for (const slug of CURSOS) for (const pais of PAISES) {
  let leido = null;
  for (let intento = 1; intento <= 2 && !leido; intento++) {
    try { leido = await leer(fuentes[slug], pais); } catch (e) { if (intento === 2) fallos.push(`${slug} ${pais}: ${e.message}`); else await espera(3000); }
    await espera(PAUSA_MS);
  }
  if (!leido) continue;
  const curso = (datos.cursos[slug] ??= { garantia: null, medios: {} });
  curso.garantia = leido.garantia;
  curso.medios[pais] = leido.medios;
  if (leido.cuotas) (curso.cuotasObligatorias ??= {})[pais] = leido.cuotas;
  else if (curso.cuotasObligatorias) { delete curso.cuotasObligatorias[pais]; if (!Object.keys(curso.cuotasObligatorias).length) delete curso.cuotasObligatorias; }
}
datos.leido = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date());
datos.cursos = Object.fromEntries(Object.entries(datos.cursos).sort(([a], [b]) => a.localeCompare(b)));
/* Una línea por curso: el archivo se revisa en un diff. */
writeFileSync(SALIDA, `{\n  "leido": ${JSON.stringify(datos.leido)},\n  "cursos": {\n${Object.entries(datos.cursos).map(([s, c]) => `    ${JSON.stringify(s)}: ${JSON.stringify(c)}`).join(',\n')}\n  }\n}\n`);
console.log(`${Object.keys(datos.cursos).length} cursos · ${fallos.length} fallos`);
for (const f of fallos) console.log(`  ${f}`);
