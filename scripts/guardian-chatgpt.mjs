#!/usr/bin/env node
/**
 * Guardián de lo que trae visitas desde ChatGPT: compara un sitio con la foto de referencia.
 *
 *   node scripts/guardian-chatgpt.mjs --foto foto.json.br                                 # producción, ~120 URL, ~1 min
 *   node scripts/guardian-chatgpt.mjs --foto foto.json.br --base http://localhost:4402    # una rama en local
 *   node scripts/guardian-chatgpt.mjs --foto foto.json.br --completo                      # todo (~10 min en producción)
 *
 *   --esperados <json>  cambios previstos (ver scripts/guardian/comparar.mjs, aplicarEsperados)
 *   --url <ruta>        solo esa ruta; se puede repetir. --filtro <texto> elige las que lo contienen
 *   --muestra <n>       tamaño de la muestra (120)
 *   --pausa <ms>        separación entre peticiones a producción (500; menos no se admite)
 *   --sin-cache         añade un parámetro único: lee el servidor y no la copia de Cloudflare (úsalo tras desplegar)
 *   --informe <json>    guarda todos los hallazgos
 *   --detalle           enseña también los avisos uno a uno
 *   --capturar <foto>   no compara: vuelve a tomar la foto de las mismas URL y la guarda
 *
 * Sale con 1 si hay algún BLOQUEO. A sably.co nunca le hace más de 2 peticiones por segundo.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { brotliCompressSync, brotliDecompressSync, constants } from 'node:zlib';
import { extraer, rutaPropia } from './guardian/extraer.mjs';
import { aplicarEsperados, comparar } from './guardian/comparar.mjs';

const PRODUCCION = 'https://sably.co';
const UA = 'sably-guardian/1.0 (control interno de publicaciones)';
const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));

export const leerFoto = (ruta) => JSON.parse(brotliDecompressSync(readFileSync(ruta)).toString('utf8'));
export const guardarFoto = (ruta, foto) => writeFileSync(ruta, brotliCompressSync(JSON.stringify(foto), {
  params: { [constants.BROTLI_PARAM_QUALITY]: 9, [constants.BROTLI_PARAM_LGWIN]: 24 } }));

/** Reparte los arranques: como mucho uno cada `intervalo` ms. */
export function turnos(intervalo, reloj = Date.now, dormir = espera) {
  let siguiente = 0;
  return async () => {
    const ahora = reloj();
    const turno = Math.max(ahora, siguiente);
    siguiente = turno + intervalo;
    if (turno > ahora) await dormir(turno - ahora);
  };
}

/** Quita el `?guardian=…` que añade `--sin-cache`: el sitio lo conserva en las 301 y en los enlaces de país. */
export const sinMarca = (texto) => texto.replace(/([?&]|&amp;|&#38;)guardian=[a-z0-9]+(&amp;|&#38;|&)?/g, (_, antes, sigue) => (sigue ? antes : ''));

/** Respuesta → registro comparable. Los archivos de rastreo se guardan literales. */
export function registrar({ codigo, cabeceras, cuerpo: recibido }) {
  const cuerpo = sinMarca(recibido);
  const r = { codigo, xrobots: cabeceras.get('x-robots-tag') ?? null };
  const destino = cabeceras.get('location') && sinMarca(cabeceras.get('location'));
  if (codigo >= 300 && codigo < 400) return { ...r, destino: destino ? rutaPropia(destino) ?? destino : null };
  if (codigo !== 200) return r;
  if ((cabeceras.get('content-type') ?? '').includes('text/html')) return { ...r, pagina: extraer(cuerpo) };
  return { ...r, literal: cuerpo.replace(/<lastmod>[^<]*<\/lastmod>/g, '').trim() };
}

async function pedir(base, ruta, turno, sinCache) {
  const url = `${base}${ruta}${sinCache ? `${ruta.includes('?') ? '&' : '?'}guardian=${Date.now().toString(36)}` : ''}`;
  let ultimo;
  for (let intento = 0; intento < 3; intento++) {
    if (intento) await espera(2000 * intento);
    await turno();
    try {
      const r = await fetch(url, { redirect: 'manual', headers: { 'user-agent': UA, 'x-guardian': '1' }, signal: AbortSignal.timeout(45_000) });
      ultimo = { codigo: r.status, cabeceras: r.headers, cuerpo: await r.text() };
      if (r.status < 500 && r.status !== 429) break;
    } catch { ultimo = { codigo: 0, cabeceras: new Headers(), cuerpo: '' }; }
  }
  return registrar(ultimo);
}

/** Rutas que toca mirar. `orden` lleva primero una de cada tipo y país y después las de más visitas y citas. */
export function elegir(foto, { completo, muestra = 120, urls = [], filtro }) {
  if (urls.length) return urls.map((u) => (rutaPropia(u) ?? u));
  const todas = [...foto.orden, ...Object.keys(foto.urls).filter((u) => !foto.orden.includes(u))];
  if (filtro) return todas.filter((u) => u.includes(filtro));
  return completo ? todas : todas.slice(0, muestra);
}

/** Junta el mismo hallazgo repetido en muchas URL. */
export function agrupar(resultados, nivel) {
  const g = new Map();
  for (const { ruta, hallazgos } of resultados) {
    for (const x of hallazgos) {
      if (x.nivel !== nivel) continue;
      const clave = `${x.campo}|${x.detalle}`;
      if (!g.has(clave)) g.set(clave, { ...x, rutas: [] });
      g.get(clave).rutas.push(ruta);
    }
  }
  return [...g.values()].sort((a, b) => b.rutas.length - a.rutas.length);
}

async function principal() {
  const args = process.argv.slice(2);
  const tiene = (n) => args.includes(`--${n}`);
  const valores = (n) => args.flatMap((a, i) => (a === `--${n}` ? [args[i + 1]] : []));
  const valor = (n) => valores(n).at(-1);
  const rutaFoto = valor('foto') ?? process.env.SABLY_FOTO;
  if (!rutaFoto) throw new Error('Falta --foto <archivo.json.br>');
  const base = (valor('base') ?? PRODUCCION).replace(/\/$/, '');
  const esLocal = /^http:\/\/(localhost|127\.0\.0\.1)(:|$)/.test(base);
  const foto = leerFoto(rutaFoto);
  const capturar = valor('capturar');
  const rutas = elegir(foto, { completo: tiene('completo') || Boolean(capturar), muestra: Number(valor('muestra') ?? 120), urls: valores('url'), filtro: valor('filtro') });
  const sinFoto = rutas.filter((r) => !foto.urls[r]);
  if (sinFoto.length) throw new Error(`No están en la foto: ${sinFoto.slice(0, 5).join(', ')}`);
  if (!rutas.length) throw new Error('Ninguna URL que comparar');

  const turno = turnos(esLocal ? 0 : Math.max(500, Number(valor('pausa')) || 0));
  const inicio = Date.now();
  const registros = {};
  const pendientes = [...rutas];
  await Promise.all(Array.from({ length: esLocal ? 4 : 6 }, async () => {
    for (let ruta; (ruta = pendientes.shift()) !== undefined;) {
      registros[ruta] = await pedir(base, ruta, turno, tiene('sin-cache'));
      const n = rutas.length - pendientes.length;
      if (n % 100 === 0) console.error(`${n}/${rutas.length}`);
    }
  }));
  if (capturar) {
    const caidas = rutas.filter((r) => !registros[r].codigo || registros[r].codigo >= 500);
    if (caidas.length) throw new Error(`No guardo la foto: ${caidas.length} URL no respondieron (${caidas.slice(0, 3).join(', ')})`);
    guardarFoto(capturar, { ...foto, tomada: new Date().toISOString(), base, urls: Object.fromEntries(rutas.map((r) => [r, registros[r]])) });
    return console.log(`Foto nueva de ${rutas.length} URL en ${capturar}`);
  }

  const resultados = rutas.map((ruta) => ({ ruta, hallazgos: comparar(foto.urls[ruta], registros[ruta]) }));
  const archivo = valor('esperados');
  const reglas = archivo ? aplicarEsperados(resultados, JSON.parse(readFileSync(archivo, 'utf8'))) : [];
  const total = (nivel) => resultados.reduce((n, r) => n + r.hallazgos.filter((x) => x.nivel === nivel).length, 0);
  const pintar = (titulo, nivel, tope) => {
    const grupos = agrupar(resultados, nivel);
    if (!grupos.length) return;
    console.log(`\n${titulo}`);
    for (const g of grupos.slice(0, tope)) console.log(`  [${g.campo}] ${g.detalle}${g.motivo ? `  (${g.motivo})` : ''}\n      ${g.rutas.length} URL: ${g.rutas.slice(0, 3).join('  ')}`);
    if (grupos.length > tope) console.log(`  … y ${grupos.length - tope} grupos más (--informe los guarda todos)`);
  };
  pintar('BLOQUEOS', 'BLOQUEO', 60);
  pintar('Cambios esperados', 'ESPERADO', 20);
  if (tiene('detalle')) { pintar('Avisos', 'AVISO', 60); pintar('Ya estaba así en la foto', 'PREVIO', 10); }
  else {
    const campos = Object.entries(Object.groupBy(resultados.flatMap((r) => r.hallazgos.filter((x) => x.nivel === 'AVISO')), (x) => x.campo));
    if (campos.length) console.log(`\nAvisos: ${campos.map(([c, l]) => `${c} ${l.length}`).join(' · ')}  (--detalle los enseña)`);
  }
  for (const r of reglas.filter((x) => !x.veces)) console.log(`\nOJO: no se vio el cambio esperado «${r.motivo}» (${r.campo} en ${r.urls})`);
  if (valor('informe')) writeFileSync(valor('informe'), JSON.stringify({ base, foto: foto.tomada, fecha: new Date().toISOString(), rutas: rutas.length, reglas, resultados: resultados.filter((r) => r.hallazgos.length) }, null, 1));
  const bloqueos = total('BLOQUEO');
  console.log(`\n${bloqueos ? 'NO PUBLICAR' : 'BIEN'}: ${bloqueos} bloqueos, ${total('ESPERADO')} esperados, ${total('AVISO')} avisos, ${total('PREVIO')} fallos que ya estaban · ${rutas.length} URL de ${base} en ${Math.round((Date.now() - inicio) / 1000)} s · foto del ${foto.tomada}`);
  process.exitCode = bloqueos ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  principal().catch((e) => { console.error(e.message); process.exit(2); });
}
