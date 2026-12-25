#!/usr/bin/env node
/**
 * Vigía de enlaces de compra: sigue el enlace REAL del botón de cada curso, como
 * lo haría quien pulsa, y exige que termine en una página de pago válida de Hotmart
 * con la comisión puesta. `verificar-precio-hotmart.mjs` pregunta por el código del
 * producto: por eso Soldadura estuvo en 404 sin que nada fallara.
 *
 *   node scripts/vigia-enlaces.mjs                      # todos los cursos del listado (/co/)
 *   node scripts/vigia-enlaces.mjs --turno hoy          # la séptima parte que toca hoy (0-6 para elegir)
 *   node scripts/vigia-enlaces.mjs --curso curso-de-soldadura --curso curso-de-masajes
 *   node scripts/vigia-enlaces.mjs --pais mx --json informe.json
 *
 * CADA VISITA PUEDE CONTAR COMO CLIC en Hotmart y en el acortador. Para separarlas
 * de las de verdad, el origen `src=sably` se cambia por `src=vigia_enlaces` (y las
 * utm por las propias): en los informes de Hotmart basta excluir ese origen.
 *
 * Solo lee: no ejecuta la página de pago, no envía formularios ni compra. Una
 * petición cada 700 ms. Sale con 1 si hay enlaces rotos y con 2 si no pudo
 * comprobar más del 10 % (bloqueo o caída: no prueba que estén rotos).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { allowedHotmartUrl } from '../src/lib/hotmart-catalog.mjs';
import { leerTarjetas } from './verificar-precio-hotmart.mjs';

export const ORIGEN_VIGIA = 'vigia_enlaces';
export const TURNOS = 7;
const UA = 'Mozilla/5.0 (compatible; sably-vigia-enlaces/1.0; +https://sably.co)';
const PAUSA_MS = 700;
const MAX_SALTOS = 8;

/** Destinos distintos de los botones de pago de una ficha (sin repetir por posición en la página). */
export function leerEnlacesDePago(html) {
  const enlaces = new Map();
  for (const [etiqueta] of html.matchAll(/<a\b[^>]*\sdata-cta-hotmart="true"[^>]*>/g)) {
    const href = etiqueta.match(/\shref="([^"]*)"/)?.[1]?.replace(/&amp;|&#38;/g, '&');
    if (!href) continue;
    let clave = href;
    try { const u = new URL(href); clave = u.origin + u.pathname; } catch { /* enlace ilegible: lo rechaza `seguir` */ }
    if (!enlaces.has(clave)) enlaces.set(clave, href);
  }
  return [...enlaces.values()];
}

/** El mismo enlace, con el origen del vigía en vez del de las ventas. */
export function marcarVigia(enlace) {
  const url = new URL(enlace);
  for (const nombre of [...url.searchParams.keys()]) if (nombre.startsWith('utm_') || nombre === 'sck') url.searchParams.delete(nombre);
  url.searchParams.set('src', ORIGEN_VIGIA);
  url.searchParams.set('utm_source', ORIGEN_VIGIA);
  return url.href;
}

const esperar = (ms) => new Promise((ok) => setTimeout(ok, ms));

/** Sigue las redirecciones una a una, solo por dominios de Hotmart. */
export async function seguir(enlace, { fetcher = fetch, pausa = PAUSA_MS } = {}) {
  let url = enlace;
  for (let salto = 0; salto <= MAX_SALTOS; salto++) {
    if (!allowedHotmartUrl(url)) return { final: url, estado: 0, fallo: 'sale de los dominios de pago de Hotmart' };
    await esperar(pausa);
    let respuesta;
    try {
      respuesta = await fetcher(url, { redirect: 'manual', headers: { 'user-agent': UA }, signal: AbortSignal.timeout(25_000) });
      const destino = respuesta.status >= 300 && respuesta.status < 400 ? respuesta.headers.get('location') : null;
      if (destino) { url = new URL(destino, url).href; continue; }
      return { final: url, estado: respuesta.status, html: await respuesta.text() };
    } catch (error) {
      return { final: url, estado: 0, sinRespuesta: true, fallo: `sin respuesta (${error?.name ?? 'error'})` };
    }
  }
  return { final: url, estado: 0, fallo: 'demasiadas redirecciones' };
}

/** { nivel: 'ok' | 'error' | 'sin-comprobar', detalle } de un enlace ya seguido. */
export function juzgar(enlace, visita, codigo) {
  const error = (detalle) => ({ nivel: 'error', detalle });
  if (visita.sinRespuesta || [403, 408, 425, 429].includes(visita.estado) || visita.estado >= 500) {
    return { nivel: 'sin-comprobar', detalle: visita.fallo ?? `Hotmart respondió ${visita.estado}` };
  }
  if (visita.fallo) return error(visita.fallo);
  const final = new URL(visita.final);
  if (visita.estado !== 200) return error(`responde ${visita.estado} en ${final.hostname}${final.pathname}`);
  if (final.hostname !== 'pay.hotmart.com') return error(`termina en ${final.hostname}${final.pathname}, que no es la página de pago`);
  if (/no longer available|ya no está disponible/i.test(visita.html ?? '')) return error('la página de pago dice que el producto ya no está disponible');
  if (codigo && final.pathname !== `/${codigo}`) return error(`cobra ${final.pathname.slice(1)} y el precio de la ficha se lee de ${codigo}`);
  if (!final.searchParams.get('ref')) return error('llega al pago sin la comisión de Sably (falta «ref»)');
  const cupon = new URL(enlace).searchParams.get('offDiscount');
  if (cupon && final.searchParams.get('offDiscount') !== cupon) return error(`pierde el cupón ${cupon} por el camino`);
  return { nivel: 'ok', detalle: `${final.hostname}${final.pathname}` };
}

/** La parte del listado que toca en un turno: cada curso, siempre el mismo día de la semana. */
export function delTurno(slugs, turno) {
  return [...slugs].sort().filter((_, i) => i % TURNOS === turno);
}

async function comprobarCurso(base, pais, slug, codigo) {
  const ficha = `/${pais}/${slug}/`;
  await esperar(PAUSA_MS);
  const pagina = await fetch(base + ficha, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(25_000) }).catch(() => null);
  if (!pagina?.ok) return [{ ficha, nivel: 'sin-comprobar', detalle: `la ficha respondió ${pagina?.status ?? 'sin conexión'}` }];
  const enlaces = leerEnlacesDePago(await pagina.text());
  if (!enlaces.length) return [{ ficha, nivel: 'sin-boton', detalle: 'la ficha no tiene botón de pago' }];
  const filas = [];
  for (const original of enlaces) {
    let enlace;
    try { enlace = marcarVigia(original); } catch { filas.push({ ficha, enlace: original, nivel: 'error', detalle: 'enlace ilegible' }); continue; }
    let veredicto;
    let visita;
    for (let intento = 0; intento < 2; intento++) {
      if (intento) await esperar(10_000);
      visita = await seguir(enlace);
      veredicto = juzgar(enlace, visita, codigo);
      if (veredicto.nivel !== 'sin-comprobar') break;
    }
    filas.push({ ficha, enlace: original.split('?')[0], final: visita.final.split('?')[0], estado: visita.estado, ...veredicto });
  }
  return filas;
}

async function main() {
  const args = process.argv.slice(2);
  const opciones = (nombre) => args.flatMap((a, i) => (a === `--${nombre}` ? [args[i + 1]] : []));
  const pais = opciones('pais')[0] ?? 'co';
  const base = (opciones('base')[0] ?? 'https://sably.co').replace(/\/$/, '');
  const fuentes = JSON.parse(readFileSync(new URL('../src/data/fuentes-precios.json', import.meta.url), 'utf8'));
  let slugs = opciones('curso');
  if (!slugs.length) {
    const listado = await fetch(`${base}/${pais}/cursos/`, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(30_000) }).catch(() => null);
    const enListado = listado?.ok ? leerTarjetas(await listado.text(), pais).map((t) => t.slug) : [];
    if (!enListado.length) { console.error(`El listado /${pais}/cursos/ no respondió o llegó vacío: no se comprobó nada.`); process.exit(2); }
    slugs = [...new Set([...enListado, ...Object.keys(fuentes)])].sort();
  }
  const turno = opciones('turno')[0];
  if (turno !== undefined) {
    const n = turno === 'hoy' ? new Date().getUTCDay() : Number(turno);
    if (!Number.isInteger(n) || n < 0 || n >= TURNOS) { console.error(`--turno: «hoy» o de 0 a ${TURNOS - 1}.`); process.exit(2); }
    slugs = delTurno(slugs, n);
  }
  const filas = [];
  for (const slug of slugs) {
    for (const fila of await comprobarCurso(base, pais, slug, fuentes[slug]?.codigo)) {
      filas.push(fila);
      console.log(`${fila.nivel.toUpperCase().padEnd(13)} ${fila.ficha}  ${fila.detalle}`);
    }
  }
  const de = (nivel) => filas.filter((f) => f.nivel === nivel);
  const [rotos, dudas] = [de('error'), de('sin-comprobar')];
  console.log(`\n${slugs.length} cursos: ${de('ok').length} enlaces bien, ${rotos.length} rotos, ${dudas.length} sin comprobar, ${de('sin-boton').length} sin botón de pago.`);
  if (rotos.length) console.log(`\nNo se puede comprar en:\n${rotos.map((f) => `  - ${base}${f.ficha} → ${f.enlace}: ${f.detalle}`).join('\n')}`);
  if (opciones('json')[0]) writeFileSync(opciones('json')[0], JSON.stringify({ fecha: new Date().toISOString(), pais, filas }, null, 2));
  process.exit(rotos.length ? 1 : dudas.length > slugs.length * 0.1 ? 2 : 0);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
