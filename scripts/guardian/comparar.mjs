/** Compara dos extracciones de la misma URL. BLOQUEO: puede costar visitas o ventas. AVISO: cambió, míralo. PREVIO: ya estaba mal en la foto. */
import { importes } from './extraer.mjs';

const corto = (t, n = 160) => (t.length > n ? `${t.slice(0, n)}…` : t);
const cuenta = (lista) => lista.reduce((m, x) => m.set(x, (m.get(x) ?? 0) + 1), new Map());
/** Elementos de `a` que `b` no tiene, contando repeticiones. */
const resta = (a, b) => { const c = cuenta(b); return a.filter((x) => { const n = c.get(x) ?? 0; c.set(x, n - 1); return n <= 0; }); };

/**
 * Lo que cambia solo, sin que nadie publique nada: el importe (Hotmart y la cotización; se vigila aparte),
 * el reloj de la promoción y la fecha de lectura del precio. Un porcentaje o un cupón sí cuentan como texto.
 */
const UNIDAD = String.raw`\d{1,3}\s?(?:d[ií]as?|horas?|min(?:utos?)?|seg(?:undos?)?|d|h|m|s)(?![\p{L}])`;
const HORA = String.raw`\d{1,2}\s?:\s?\d{2}(?:\s?:\s?\d{2})?`;
const RELOJ = new RegExp(`(?:(?:${UNIDAD}|${HORA})[\\s,:]*(?:y\\s)?)+`, 'gu');
/** Bloques que son un reloj entero o que lo anuncian; «Duración: 2 h 30 min» no entra. */
const ES_RELOJ = new RegExp(`^(?:(?:${UNIDAD}|${HORA})[\\s,:]*){2,}$|\\b(?:Quedan?|Termina en|Faltan?)\\s+\\d`, 'u');
export function estable(texto) {
  let t = texto;
  for (const i of importes(texto)) t = t.replace(i, '‹precio›');
  if (ES_RELOJ.test(t)) t = t.replace(RELOJ, '‹reloj› ').replace(/(?:‹reloj› ?)+/g, '‹reloj› ');
  return t
    .replace(/(Precio leído en Hotmart el) \d{1,2} \p{L}+\.? \d{4}/u, '$1 ‹fecha›')
    .replace(/\s+/g, ' ').trim();
}

function diferenciaCompra(antes, despues) {
  if (!despues) return `sin sustituto (era ${antes})`;
  const [a, b] = [antes, despues].map((u) => new URL(`https://${u}`));
  const cambios = a.host + a.pathname === b.host + b.pathname ? [] : [`producto ${a.host}${a.pathname} → ${b.host}${b.pathname}`];
  for (const k of new Set([...a.searchParams.keys(), ...b.searchParams.keys()])) {
    const [x, y] = [a.searchParams.get(k), b.searchParams.get(k)];
    if (x !== y) cambios.push(`${k} ${x ?? '(nada)'} → ${y ?? '(nada)'}`);
  }
  return cambios.join('; ');
}

/** El visible puede ir redondeado al entero (31.517 CLP por 31516,56): eso no es una diferencia. */
const mismoPrecio = (visible, dato) => Math.abs(visible - dato) <= (Number.isInteger(visible) ? 0.5 : 0.011);

/** Precios de los datos estructurados que no coinciden con el que se ve en la misma página. */
export function preciosIncoherentes(p) {
  const malos = new Map();
  for (const { url, campo, valor } of p.ld.precios) {
    if (campo === 'highPrice') continue;
    const propia = p.canonica[0] && url === new URL(p.canonica[0]).pathname;
    const vistos = propia ? p.precioFicha : p.precioTarjeta[url] ?? [];
    if (vistos.length && !vistos.some((v) => mismoPrecio(v, valor))) malos.set(url, `${url}: datos estructurados ${valor}, visible ${vistos.join(' / ')}`);
  }
  return malos;
}

/** @returns {{nivel:'BLOQUEO'|'AVISO'|'PREVIO', campo:string, detalle:string}[]} */
export function comparar(foto, hoy) {
  const h = [];
  const anotar = (nivel, campo, detalle) => h.push({ nivel, campo, detalle });
  if (foto.codigo !== hoy.codigo) {
    anotar('BLOQUEO', 'codigo', `${foto.codigo} → ${hoy.codigo}${hoy.destino ? ` hacia ${hoy.destino}` : ''}`);
    return h;
  }
  if ((foto.destino ?? null) !== (hoy.destino ?? null)) anotar('BLOQUEO', 'redireccion', `${foto.destino} → ${hoy.destino}`);
  if (/noindex|none|nosnippet/i.test(hoy.xrobots ?? '') && (foto.xrobots ?? '') !== hoy.xrobots) anotar('BLOQUEO', 'robots', `cabecera X-Robots-Tag: ${hoy.xrobots}`);
  if (foto.literal !== undefined && foto.literal !== hoy.literal) anotar('BLOQUEO', 'archivo', 'el contenido del archivo cambió');
  if (!foto.pagina || !hoy.pagina) return h;
  const [a, b] = [foto.pagina, hoy.pagina];

  if (a.title !== b.title) anotar('BLOQUEO', 'title', `«${a.title}» → «${b.title}»`);
  for (const [campo, clave] of [['h1', 'h1'], ['canonica', 'canonica'], ['hreflang', 'hreflang'], ['robots', 'robots']]) {
    if (JSON.stringify(a[clave]) === JSON.stringify(b[clave])) continue;
    const [fuera, dentro] = [resta(a[clave], b[clave]), resta(b[clave], a[clave])];
    anotar('BLOQUEO', campo, fuera.length || dentro.length ? `falta ${JSON.stringify(fuera)}, aparece ${JSON.stringify(dentro)}` : 'mismo contenido en otro orden');
  }
  if (a.descripcion !== b.descripcion) anotar('AVISO', 'descripcion', `«${corto(a.descripcion ?? '')}» → «${corto(b.descripcion ?? '')}»`);

  // Texto: un bloque puede partirse, unirse o moverse; solo falta si no está en ningún sitio de lo nuevo.
  const [ta, tb] = [a.bloques.map(estable), b.bloques.map(estable)];
  const nuevos = resta(tb, ta);
  const enNuevos = nuevos.join(' ').replace(/\s+/g, ' ');
  const vivos = new Set(tb);
  for (const t of new Set(resta(ta, tb))) {
    if (vivos.has(t)) anotar('AVISO', 'texto-repetido', `sale menos veces: «${corto(t)}»`);
    else if (!` ${enNuevos} `.includes(` ${t} `)) anotar('BLOQUEO', 'texto', `desaparece «${corto(t)}»`);
  }
  for (const t of new Set(nuevos)) if (!ta.includes(t)) anotar('AVISO', 'texto-nuevo', `«${corto(t)}»`);
  for (const [donde, x, y] of [['página', a.preguntas, b.preguntas], ['datos estructurados', a.ld.preguntas, b.ld.preguntas]]) {
    for (const p of resta(x, y)) anotar('BLOQUEO', 'pregunta', `falta en ${donde}: «${p}»`);
    for (const p of resta(y, x)) anotar('AVISO', 'pregunta-nueva', `en ${donde}: «${p}»`);
  }
  for (const t of resta(a.encabezados, b.encabezados)) if (!t.startsWith('h1')) anotar('AVISO', 'encabezado', `ya no está «${t}»`);

  const urls = (p) => new Set([...p.compra.map((c) => c.url), ...p.compraOtros.map((c) => c.slice(c.indexOf(' ') + 1))]);
  const [ua, ub] = [urls(a), urls(b)];
  const posiciones = new Set(a.compra.map((c) => c.posicion));
  const contadas = new Set();
  for (const pos of posiciones) {
    const [x, y] = [a, b].map((p) => p.compra.filter((c) => c.posicion === pos).map((c) => c.url));
    const [fuera, dentro] = [resta(x, y), resta(y, x)];
    fuera.forEach((u, i) => { contadas.add(u); anotar('BLOQUEO', 'compra', `botón «${pos || 'sin posición'}»: ${diferenciaCompra(u, dentro[i])}`); });
  }
  for (const u of ua) if (!ub.has(u) && !contadas.has(u)) anotar('BLOQUEO', 'compra', `ya no está el enlace ${u}`);
  for (const u of ub) {
    if (ua.has(u)) continue;
    const q = new URL(`https://${u}`);
    const sinComision = /^(go|pay)\.hotmart\.com$/.test(q.hostname) && !q.searchParams.get('ref') && !q.searchParams.get('ap');
    anotar(sinComision ? 'BLOQUEO' : 'AVISO', sinComision ? 'compra' : 'compra-nueva', `${sinComision ? 'enlace sin ref ni ap' : 'enlace nuevo'}: ${u}`);
  }

  const [ma, mb] = [preciosIncoherentes(a), preciosIncoherentes(b)];
  for (const [url, detalle] of mb) anotar(ma.has(url) ? 'PREVIO' : 'BLOQUEO', 'precio-datos', detalle);
  if (JSON.stringify(a.precioFicha) !== JSON.stringify(b.precioFicha)) anotar('AVISO', 'precio', `precio de la ficha ${a.precioFicha.join(' / ') || '(ninguno)'} → ${b.precioFicha.join(' / ') || '(ninguno)'}`);
  const tarjetas = Object.keys(a.precioTarjeta).filter((u) => JSON.stringify(a.precioTarjeta[u]) !== JSON.stringify(b.precioTarjeta[u]));
  if (tarjetas.length) anotar('AVISO', 'precio', `cambia el precio de ${tarjetas.length} tarjeta(s), p. ej. ${tarjetas[0]} ${a.precioTarjeta[tarjetas[0]]} → ${b.precioTarjeta[tarjetas[0]] ?? '(sin precio)'}`);
  if (a.ld.precios.length && !b.ld.precios.length) anotar('AVISO', 'datos-tipos', 'los datos estructurados ya no llevan precio');
  for (const x of b.ld.invalidos) if (!a.ld.invalidos.includes(x)) anotar('BLOQUEO', 'datos-rotos', `JSON-LD que no se puede leer: ${x}`);
  for (const [falta, x, y] of [[true, a, b], [false, b, a]]) {
    const t = [...cuenta(resta(x.ld.tipos, y.ld.tipos))].map(([k, n]) => (n > 1 ? `${k}×${n}` : k));
    if (t.length) anotar('AVISO', 'datos-tipos', `${falta ? 'ya no están' : 'aparecen'} ${t.join(', ')}`);
  }
  const perdidos = resta(a.enlaces, b.enlaces);
  if (perdidos.length) anotar('AVISO', 'enlaces', `${perdidos.length} enlace(s) interno(s) menos: ${perdidos.slice(0, 4).join(', ')}`);
  return h;
}

/**
 * Cambios que se esperan: `[{ "urls": "regex", "campo": "compra", "detalle": "regex", "motivo": "…" }]`.
 * Un bloqueo que encaja pasa a ESPERADO; las reglas que nadie cumple se devuelven para avisar de que el cambio no salió.
 */
export function aplicarEsperados(resultados, reglas) {
  const usos = reglas.map((r, i) => {
    if (!r.urls || !r.campo || !r.motivo) throw new Error(`Regla ${i + 1} de esperados: hacen falta urls, campo y motivo`);
    return { ...r, _u: new RegExp(r.urls), _d: new RegExp(r.detalle ?? ''), veces: 0 };
  });
  for (const { ruta, hallazgos } of resultados) {
    for (const x of hallazgos) {
      const regla = usos.find((r) => (r.campo === x.campo) && r._u.test(ruta) && r._d.test(x.detalle));
      if (!regla) continue;
      regla.veces++;
      if (x.nivel === 'BLOQUEO') { x.nivel = 'ESPERADO'; x.motivo = regla.motivo; }
    }
  }
  return usos.map(({ _u, _d, ...r }) => r);
}
