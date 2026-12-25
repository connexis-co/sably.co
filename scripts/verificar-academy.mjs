#!/usr/bin/env node
/**
 * Comprueba sably.academy (modo global) de punta a punta, solo con GET y sin abrir ningún enlace de compra.
 *
 *   node scripts/verificar-academy.mjs --base http://localhost:4411 --referencia http://localhost:4412
 *   node scripts/verificar-academy.mjs --base https://sably.academy --referencia https://sably.co
 *
 *   --base <url>          el sitio que se revisa (por defecto http://localhost:4411)
 *   --referencia <url>    sably.co con la misma versión: sus enlaces de compra tienen que ser los mismos salvo el origen
 *   --a-la-vez <n>        peticiones simultáneas (por defecto 10)
 *   --detalle             lista todos los fallos, no solo los primeros de cada regla
 *
 * 1. Recorre el sitemap: 200, un solo H1, canónica limpia, sin hreflang, sin noindex, ningún enlace con país ni a
 *    sably.co u otra web propia, ningún «en Colombia» suelto y ninguna etiqueta de medición ajena al contenedor propio.
 * 2. Lo que no existe aquí da 404 (`/co/…`, vídeos, homologaciones, cuentas).
 * 3. Cada curso en los 8 países: mismo título, H1, descripción y preguntas; la moneda del Offer es la que se ve; y el
 *    enlace de compra es el de la referencia salvo `src` y `utm_source`.
 *
 * Sale con 1 si hay algún fallo y con 2 si no pudo comprobar. El país se pide con la cookie del selector.
 */
import { parseArgs } from 'node:util';

const PAISES = ['co', 'mx', 'pe', 'ec', 'cl', 'ar', 'es', 'us'];
const DOMINIO = 'https://sably.academy';
const ENTIDADES = { amp: '&', quot: '"', lt: '<', gt: '>', apos: "'", nbsp: ' ' };
export const decodificar = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (todo, e) =>
  e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENTIDADES[e.toLowerCase()] ?? todo);
const plano = (html) => decodificar(html.replace(/<(script|style|template)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

/** Enlace de compra sin la etiqueta de origen, para comparar los dos sitios. */
export function sinOrigen(href) {
  const url = new URL(href);
  const origen = `${url.searchParams.get('src')}|${url.searchParams.get('utm_source')}`;
  url.searchParams.delete('src');
  url.searchParams.delete('utm_source');
  url.searchParams.sort();
  return { origen, resto: url.href };
}

/** Todos los enlaces de Hotmart de la página, también los que guardan los guiones (con y sin cupón). */
export function enlacesDeCompra(html) {
  return [...new Set([...html.matchAll(/="(https:\/\/(?:[a-z]+\.)?(?:hotm\.(?:io|art)|hotmart\.com)\/[^"]*)"/gi)].map((m) => decodificar(m[1])))]
    .filter((u) => new URL(u).searchParams.has('src')).sort();
}

export function jsonLd(html) {
  const nodos = [...html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)].flatMap((m) => {
    try { const d = JSON.parse(m[1]); return Array.isArray(d) ? d : d['@graph'] ?? [d]; } catch { return [{ '@type': 'ILEGIBLE' }]; }
  });
  return { nodos, de: (tipo) => nodos.filter((n) => [n['@type']].flat().includes(tipo)) };
}

const etiqueta = (html, re) => decodificar(html.match(re)?.[1] ?? '').trim();
export function ficha(html) {
  return {
    titulo: etiqueta(html, /<title>([\s\S]*?)<\/title>/i),
    descripcion: etiqueta(html, /<meta name="description" content="([^"]*)"/i),
    canonica: etiqueta(html, /<link rel="canonical" href="([^"]*)"/i),
    robots: etiqueta(html, /<meta name="robots" content="([^"]*)"/i),
    h1: [...html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)].map((m) => plano(m[1])),
  };
}

/** Solo se admite el contenedor propio; ni el de sably.co ni píxeles de publicidad. */
const CONTENEDOR = 'GTM-M84T8KWZ';
const MEDICION = /\bG-RZF4MSX5B7\b|\bGTM-(?!M84T8KWZ\b)[A-Z0-9]{4,}|\bfbq\(\s*['"]init|connect\.facebook|\boaiq\(|clarity\.ms|hotjar|adsbygoogle|analytics\.tiktok/i;
const RUTA_CON_PAIS = new RegExp(`^/(?:${PAISES.join('|')})(?:/|$)`, 'i');
const SECCION_FUERA = /^\/(?:homologaciones|videos|ingresar|mi-cuenta|narraciones|api\/cuenta)(?:\/|$)/;
/** Webs del mismo dueño. Los archivos de cdn.sably.co y media.sably.co sí pueden usarse. */
const WEB_PROPIA = /(?:^|\.)(?:sably\.co|academiadebelleza\.(?:edu\.)?co|cursodeglobosonline\.com|connexis\.co)$/i;
const ARCHIVOS = new Set(['cdn.sably.co', 'media.sably.co']);

export function enlacesMalos(html) {
  const malos = [];
  for (const [, atributo, valor] of html.matchAll(/\s(href|action|src|content|data-href|data-url)="([^"]*)"/gi)) {
    const v = decodificar(valor);
    let url;
    try { url = new URL(v, DOMINIO); } catch { continue; }
    if (!/^https?:$/.test(url.protocol) || !/^(?:https?:)?\/{1,2}[^\s]/i.test(v)) continue;
    const propio = url.hostname === 'sably.academy';
    if (propio ? RUTA_CON_PAIS.test(url.pathname) || SECCION_FUERA.test(url.pathname) : WEB_PROPIA.test(url.hostname) && !ARCHIVOS.has(url.hostname)) malos.push(`${atributo}=${v}`);
  }
  return [...new Set(malos)];
}

const OTRO_PAIS = /México|Perú|Ecuador|Chile|Argentina|España|Estados Unidos|Guatemala|Venezuela|Latinoam[eé]rica|Centroam[eé]rica/;
/**
 * «Colombia» donde debía ir el texto global. En título, descripción y H1 siempre es un fallo. En el cuerpo devuelve la
 * frase: si se repite en varias páginas es de la plantilla (fallo); si sale en una sola es contenido que habla de
 * Colombia a propósito («el ICA», la biografía de un docente) y solo se cuenta.
 */
export function colombiaSuelta(html, ruta) {
  const f = ficha(html);
  const libre = /^\/(?:legal|nosotros|blog)\//.test(ruta); // textos editoriales que pueden hablar de un país
  const fijos = [], frases = [];
  const suelta = (t) => /Colombia/.test(t) && !OTRO_PAIS.test(t);
  if (!libre) for (const [campo, texto] of [['title', f.titulo], ['description', f.descripcion], ['h1', f.h1.join(' ')]]) if (suelta(texto)) fijos.push(`${campo}: ${texto}`);
  const cuerpo = html.replace(/<(form|select|details)\b[^>]*(?:data-selector-moneda|name="country"|data-pie-pais)[\s\S]*?<\/\1>/gi, ' ').replace(/<select\b[\s\S]*?<\/select>/gi, ' ')
    .replace(/<ul\b[^>]*aria-labelledby="pie-paises"[\s\S]*?<\/ul>/gi, ' ').replace(/<section\b[^>]*data-paises-global[\s\S]*?<\/section>/gi, ' ').replace(/<\/(?:p|li|h[1-6]|dd|dt|div|summary|button)>/gi, '. ');
  if (!libre) for (const frase of plano(cuerpo).split(/(?<=[.!?])\s+/)) {
    if (suelta(frase.replace(/hora de Colombia/g, ''))) frases.push(frase.replace(/\.{2,}$/, '.').slice(0, 160));
  }
  return { fijos, frases: [...new Set(frases)] };
}

async function enTandas(lista, aLaVez, trabajo) {
  const cola = lista[Symbol.iterator]();
  await Promise.all(Array.from({ length: aLaVez }, async () => { for (const x of cola) await trabajo(x); }));
}

async function principal() {
  const { values: o } = parseArgs({ options: { base: { type: 'string', default: 'http://localhost:4411' }, referencia: { type: 'string' }, 'a-la-vez': { type: 'string', default: '10' }, detalle: { type: 'boolean', default: false } } });
  const base = o.base.replace(/\/+$/, ''), referencia = o.referencia?.replace(/\/+$/, ''), aLaVez = Number(o['a-la-vez']);
  const inicio = Date.now();
  const fallos = new Map();
  const falla = (regla, detalle) => fallos.set(regla, [...(fallos.get(regla) ?? []), detalle]);
  const menciones = new Map();
  let peticiones = 0;
  const pedir = async (url, pais) => {
    for (let intento = 0; ; intento++) {
      try {
        peticiones++;
        const r = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(30_000), headers: { 'user-agent': 'verificar-academy/1.0', ...(pais ? { cookie: `sably_pais=${pais}` } : {}) } });
        const texto = await r.text();
        if (r.status >= 502 && intento < 2) continue;
        return { estado: r.status, texto, cabeceras: r.headers };
      } catch (e) { if (intento >= 2) return { estado: 0, texto: '', error: e.message, cabeceras: new Headers() }; }
    }
  };
  const locs = (xml) => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => decodificar(m[1]));
  const local = (url) => base + url.slice(DOMINIO.length);

  // --- Sitemaps, robots y llms
  const indice = locs((await pedir(`${base}/sitemap-index.xml`)).texto);
  if (!indice.length) { console.error('No hay sitemap que recorrer en', base); process.exit(2); }
  const nombres = indice.map((u) => u.match(/sitemap-([\w-]+)\.xml$/)?.[1]);
  if (nombres.join() !== 'pages,categorias,blog,cursos') falla('sitemap', `índice: ${nombres.join()}`);
  const urls = [], cursos = [];
  for (const u of indice) {
    const lista = u.startsWith(`${DOMINIO}/`) ? locs((await pedir(local(u))).texto) : [];
    if (!lista.length) falla('sitemap', `vacío: ${u}`);
    urls.push(...lista);
    if (u.endsWith('sitemap-cursos.xml')) cursos.push(...lista.map((x) => new URL(x).pathname));
  }
  if (new Set(urls).size !== urls.length) falla('sitemap', `${urls.length - new Set(urls).size} URL repetidas`);
  for (const [ruta, prueba] of [['/robots.txt', (t) => t.includes(`Sitemap: ${DOMINIO}/`)], ['/llms.txt', (t) => t.includes(`${DOMINIO}/cursos/`)], ['/llms-full.txt', (t) => t.includes(`${DOMINIO}/`)]]) {
    const r = await pedir(base + ruta);
    if (r.estado !== 200 || !prueba(r.texto) || /sably\.co\b/.test(r.texto) || new RegExp(`academy/(?:${PAISES.join('|')})/`).test(r.texto)) falla('rastreo', `${ruta} (${r.estado})`);
  }

  // --- 1. Cada página del sitemap
  await enTandas(urls, aLaVez, async (url) => {
    if (!url.startsWith(`${DOMINIO}/`)) return falla('sitemap', `otro dominio: ${url}`);
    const ruta = new URL(url).pathname;
    if (RUTA_CON_PAIS.test(ruta) || SECCION_FUERA.test(ruta)) falla('sitemap', `no debería estar: ${ruta}`);
    const { estado, texto: html, cabeceras, error } = await pedir(local(url), 'mx');
    if (estado !== 200) return falla('estado', `${estado || error} ${ruta}`);
    const f = ficha(html);
    if (f.h1.length !== 1 || !f.h1[0]) falla('h1', `${f.h1.length} en ${ruta}`);
    if (f.canonica !== url) falla('canonica', `${ruta} → ${f.canonica || 'sin canónica'}`);
    if (/noindex/.test(`${f.robots} ${cabeceras.get('x-robots-tag') ?? ''}`)) falla('noindex', ruta);
    if (/\shreflang="/.test(html)) falla('hreflang', ruta);
    if (/\| (?:Blog de )?Sably$/.test(f.titulo) || !html.includes('og:site_name" content="Sably Academy"')) falla('nombre', `${ruta} ${f.titulo}`);
    if (!f.titulo || !f.descripcion) falla('meta', `${ruta} sin título o descripción`);
    if (!/no-store/.test(cabeceras.get('cloudflare-cdn-cache-control') ?? 'no-store')) falla('borde', `${ruta}: ${cabeceras.get('cloudflare-cdn-cache-control')}`);
    for (const m of enlacesMalos(html)) falla('enlaces', `${ruta} ${m}`);
    const { fijos, frases } = colombiaSuelta(html, ruta);
    for (const c of fijos) falla('colombia', `${ruta} ${c}`);
    for (const c of frases) menciones.set(c, [...(menciones.get(c) ?? []), ruta]);
    const medida = html.match(MEDICION); if (medida) falla('medicion', `${ruta} ${medida[0]}`);
    if (base.startsWith(DOMINIO) && !html.includes(CONTENEDOR)) falla('medicion', `${ruta} sin ${CONTENEDOR}`);
    const ld = jsonLd(html);
    for (const n of ld.nodos) if (n['@type'] === 'ILEGIBLE') falla('json-ld', `${ruta} ilegible`);
    if (/"https:\/\/(?:www\.)?sably\.co\//.test(JSON.stringify(ld.nodos))) falla('json-ld', `${ruta} nombra sably.co`);
    if (new RegExp(`"https://sably\\.academy/(?:${PAISES.join('|')})/`).test(JSON.stringify(ld.nodos))) falla('json-ld', `${ruta} lleva país en una URL`);
  });

  const editoriales = [...menciones].filter(([frase, rutas]) => {
    if (rutas.length > 2) falla('colombia', `en ${rutas.length} páginas: ${frase}`);
    return rutas.length <= 2;
  });

  // --- 2. Lo que aquí no existe
  const cursoUno = cursos[0] ?? '/curso/';
  for (const ruta of ['/co/', '/mx/', `/co${cursoUno}`, '/es/cursos/', '/videos/', '/homologaciones/', '/ingresar/', '/mi-cuenta/', '/api/cuenta/yo', '/ads.txt']) {
    const { estado } = await pedir(base + ruta);
    if (estado !== 404) falla('fuera', `${ruta} da ${estado}`);
  }

  // --- 3. Cada curso en cada país
  let comparados = 0;
  const precioDe = (html) => jsonLd(html).de('Course')[0]?.offers;
  await enTandas(cursos.flatMap((c) => PAISES.map((p) => [c, p])), aLaVez, async ([ruta, pais]) => {
    const [aqui, alla] = await Promise.all([pedir(base + ruta, pais), referencia ? pedir(`${referencia}/${pais}${ruta}`) : null]);
    const quien = `${ruta} ${pais}`;
    if (aqui.estado !== 200) return falla('estado', `${aqui.estado} ${quien}`);
    const f = ficha(aqui.texto);
    const preguntas = JSON.stringify(jsonLd(aqui.texto).de('FAQPage')[0]?.mainEntity ?? null);
    const comun = JSON.stringify([f.titulo, f.descripcion, f.h1, f.canonica, preguntas]);
    const previo = vistos.get(ruta);
    if (previo && previo.comun !== comun) falla('texto-por-pais', `${ruta}: ${pais} no dice lo mismo que ${previo.pais}`);
    else if (!previo) vistos.set(ruta, { pais, comun });
    const oferta = precioDe(aqui.texto);
    const importe = plano(aqui.texto.match(/data-bloque="importe"[\s\S]*?<\/div>/)?.[0] ?? '');
    if (oferta && !importe.includes(oferta.priceCurrency)) falla('moneda', `${quien}: Offer en ${oferta.priceCurrency} y la caja dice «${importe.slice(0, 60)}»`);
    const mios = enlacesDeCompra(aqui.texto).map(sinOrigen);
    for (const e of mios) if (e.origen !== 'sablyacademy|sably.academy') falla('origen', `${quien}: ${e.origen}`);
    if (!alla) return;
    if (alla.estado !== 200) return falla('referencia', `${alla.estado} en ${pais}${ruta}`);
    const suyos = enlacesDeCompra(alla.texto).map(sinOrigen);
    const lista = (l) => [...new Set(l.map((e) => e.resto))].sort().join('\n');
    if (lista(mios) !== lista(suyos)) falla('compra', `${quien}\n      aquí:       ${lista(mios) || 'ninguno'}\n      referencia: ${lista(suyos) || 'ninguno'}`);
    if (mios.length) comparados++;
  });

  const seg = ((Date.now() - inicio) / 1000).toFixed(0);
  console.log(`${urls.length} URL del sitemap · ${cursos.length} cursos × ${PAISES.length} países · ${referencia ? `${comparados} fichas con enlaces de compra comparadas` : 'SIN comparar enlaces (falta --referencia)'} · ${peticiones} peticiones en ${seg} s`);
  if (editoriales.length) console.log(`${editoriales.length} frases de contenido nombran solo Colombia (no es un fallo${o.detalle ? '' : '; se listan con --detalle'})`);
  if (o.detalle) for (const [frase, rutas] of editoriales) console.log(`    ${rutas[0]} ${frase}`);
  for (const [regla, lista] of fallos) {
    console.log(`\n✗ ${regla}: ${lista.length}`);
    for (const d of o.detalle ? lista : lista.slice(0, 6)) console.log(`    ${d}`);
  }
  const total = [...fallos.values()].reduce((n, l) => n + l.length, 0);
  console.log(total ? `\n${total} fallos` : '\nTodo en orden');
  process.exit(total ? 1 : 0);
}
const vistos = new Map();

if (import.meta.filename === process.argv[1]) await principal();
