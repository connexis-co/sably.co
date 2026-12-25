/** Conversión de los textos de sably.academy (JSON de cursos y guías en markdown) a los campos del CMS. Sin red ni base. */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { parse as leerYaml } from 'yaml';

export const PAISES = ['co', 'mx', 'pe', 'ec', 'cl', 'ar', 'es', 'us'];
/** Otros sitios de la casa: aquí no se enlazan ni se nombran. */
export const HERMANOS = /academiadebelleza\.edu\.co|cursodeglobosonline\.[a-z]+/i;
/** Marcas de texto sin terminar que nunca pueden publicarse: [PENDIENTE: …], [AQUÍ VA LA CALCULADORA]. */
export const HUECO = /\[(?:PENDIENTE|AQU[IÍ] VA|TODO|FALTA)\b[^\]]*\]?/;

/** Identificador con forma de ULID, siempre el mismo para la misma semilla: el guion se puede repetir. */
export function idDe(semilla) {
  const letras = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  return `01${[...createHash('sha256').update(semilla).digest()].slice(0, 24).map((b) => letras[b % 32]).join('')}`;
}

/* ── Markdown → Portable Text ─────────────────────────────────────────────
   El conversor de EmDash no entiende tablas ni cursivas y parte cada línea en un párrafo. */

/** Posición del paréntesis que cierra el de `desde`, contando los de dentro (…/Libra_(unidad)). */
function cierre(texto, desde, abre, cierra) {
  let nivel = 0;
  for (let i = desde; i < texto.length; i++) {
    if (texto[i] === abre) nivel++;
    else if (texto[i] === cierra && --nivel === 0) return i;
  }
  return -1;
}

export function lineaATramos(texto, clave) {
  const hijos = [], marcasDef = [];
  const poner = (t, marcas) => {
    if (!t) return;
    const ultimo = hijos.at(-1);
    if (ultimo && ultimo.marks.join() === marcas.join()) ultimo.text += t;
    else hijos.push({ _type: 'span', _key: clave(), text: t, marks: [...marcas] });
  };
  const leer = (t, marcas) => {
    let suelto = '';
    const soltar = () => { poner(suelto, marcas); suelto = ''; };
    for (let i = 0; i < t.length; i++) {
      if (t[i] === '\\' && /[*_[\]()#|\\]/.test(t[i + 1] ?? '')) { suelto += t[++i]; continue; }
      if (t[i] === '[') {
        const fin = cierre(t, i, '[', ']');
        const finUrl = fin > 0 && t[fin + 1] === '(' ? cierre(t, fin + 1, '(', ')') : -1;
        if (finUrl > 0) {
          soltar();
          const enlace = { _type: 'link', _key: clave(), href: t.slice(fin + 2, finUrl).trim() };
          marcasDef.push(enlace);
          leer(t.slice(i + 1, fin), [...marcas, enlace._key]);
          i = finUrl; continue;
        }
      }
      if (t.startsWith('**', i)) {
        const fin = t.indexOf('**', i + 2);
        if (fin > i + 2) { soltar(); leer(t.slice(i + 2, fin), [...marcas, 'strong']); i = fin + 1; continue; }
      } else if (t[i] === '*' && /\S/.test(t[i + 1] ?? ' ')) {
        const m = /^\*([^*\n]*[^*\s])\*(?!\*)/.exec(t.slice(i));
        if (m) { soltar(); leer(m[1], [...marcas, 'em']); i += m[0].length - 1; continue; }
      }
      suelto += t[i];
    }
    soltar();
  };
  leer(texto, []);
  return { children: hijos.length ? hijos : [{ _type: 'span', _key: clave(), text: '', marks: [] }], markDefs: marcasDef };
}

const celdas = (linea) => linea.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim());
const SEPARADOR = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
const LISTA = /^(\s*)(?:([-*+])|(\d+)[.)])\s+(.*)$/;

export function markdownAPortableText(markdown, prefijo = 'k') {
  let n = 0;
  const clave = () => `${prefijo}${(n++).toString(36)}`;
  const lineas = markdown.replace(/\r\n?/g, '\n').replace(/<!--[\s\S]*?-->/g, '').split('\n');
  const bloques = [];
  const bloque = (style, texto, extra = {}) => {
    const { children, markDefs } = lineaATramos(texto.trim(), clave);
    bloques.push({ _type: 'block', _key: clave(), style, ...extra, markDefs, children });
  };
  const especial = (l, sig) => !l.trim() || /^#{1,6}\s/.test(l) || LISTA.test(l) || /^\s*>/.test(l) || /^\s*([-*_])(\s*\1){2,}\s*$/.test(l)
    || (l.includes('|') && SEPARADOR.test(sig ?? '') && (sig ?? '').includes('|'));
  for (let i = 0; i < lineas.length; i++) {
    const l = lineas[i];
    if (!l.trim() || /^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) continue;
    const titulo = /^(#{1,6})\s+(.+?)\s*#*$/.exec(l);
    if (titulo) { bloque(`h${titulo[1].length}`, titulo[2]); continue; }
    if (l.includes('|') && SEPARADOR.test(lineas[i + 1] ?? '') && lineas[i + 1].includes('|')) {
      const filas = [celdas(l)];
      for (i += 2; i < lineas.length && lineas[i].includes('|') && lineas[i].trim(); i++) filas.push(celdas(lineas[i]));
      i--;
      const ancho = filas[0].length;
      const mala = filas.find((f) => f.length !== ancho);
      if (mala) throw new Error(`Tabla con filas de distinto ancho: «${mala.join(' | ').slice(0, 80)}»`);
      bloques.push({ _type: 'table', _key: clave(), hasHeaderRow: true, rows: filas.map((fila, f) => ({
        _type: 'tableRow', _key: clave(), cells: fila.map((celda) => {
          const { children, markDefs } = lineaATramos(celda, clave);
          return { _type: 'tableCell', _key: clave(), content: children, ...(markDefs.length ? { markDefs } : {}), ...(f === 0 ? { isHeader: true } : {}) };
        }) })) });
      continue;
    }
    const item = LISTA.exec(l);
    if (item) {
      let texto = item[4];
      while (i + 1 < lineas.length && /^\s{2,}\S/.test(lineas[i + 1]) && !LISTA.test(lineas[i + 1])) texto += ` ${lineas[++i].trim()}`;
      bloque('normal', texto, { listItem: item[2] ? 'bullet' : 'number', level: Math.min(3, 1 + Math.floor(item[1].length / 2)) });
      continue;
    }
    const cita = /^\s*>/.test(l);
    let texto = cita ? l.replace(/^\s*>\s?/, '') : l.trim();
    while (i + 1 < lineas.length && (cita ? /^\s*>/.test(lineas[i + 1]) : !especial(lineas[i + 1], lineas[i + 2]))) texto += ` ${lineas[++i].replace(cita ? /^\s*>\s?/ : /^\s+/, '').trim()}`;
    bloque(cita ? 'blockquote' : 'normal', texto);
  }
  return bloques;
}

export const textoDe = (bloques) => (bloques ?? []).map((b) => b._type === 'table'
  ? b.rows.map((f) => f.cells.map((c) => c.content.map((s) => s.text).join('')).join(' ')).join('\n')
  : (b.children ?? []).map((s) => s.text ?? '').join('')).join('\n');

/* ── Enlaces ──────────────────────────────────────────────────────────── */

/**
 * Dirección de sably.co → la de este sitio: sin dominio y sin país. `null` cuando aquí no existe (ciudades,
 * homologaciones, cursos sin publicar, guías de sably.co): el texto se queda y el enlace se quita.
 */
export function enlaceDeEsteSitio(href, { cursos, categorias, guias, paginas }) {
  let ruta = String(href ?? '').trim();
  if (HERMANOS.test(ruta)) return null;
  if (/^(mailto:|tel:|#)/.test(ruta)) return ruta;
  if (ruta.startsWith('/_emdash/api/media/')) return ruta; // foto de la mediateca, no una página
  const propio = /^https?:\/\/(?:www\.)?sably\.(?:co|academy)(?=[/?#]|$)/i;
  if (/^https?:\/\//i.test(ruta) && !propio.test(ruta)) return ruta;
  ruta = ruta.replace(propio, '') || '/';
  const [, camino, cola] = /^([^?#]*)(.*)$/.exec(ruta);
  const tramos = camino.split('/').filter(Boolean);
  if (PAISES.includes(tramos[0])) tramos.shift();
  const limpio = tramos.length ? `/${tramos.join('/')}/` : '/';
  const [a, b] = tramos;
  const existe = !tramos.length || paginas.has(limpio)
    || (tramos.length === 1 && (cursos.has(a) || ['cursos', 'blog', 'sitemap'].includes(a)))
    || (tramos.length === 2 && ((a === 'cursos' && categorias.has(b)) || (a === 'blog' && guias.has(b))));
  return existe ? limpio + cola : null;
}

/** Recorre cualquier valor del CMS y arregla enlaces y menciones al dominio. Devuelve una copia. */
export function adaptarValor(valor, destinos, quitados = []) {
  if (typeof valor === 'string') return valor.replace(/(?<![\w@.-])(?:www\.)?sably\.co(?![\w-]|\.\w)/gi, 'sably.academy');
  if (Array.isArray(valor)) return valor.map((v) => adaptarValor(v, destinos, quitados));
  if (!valor || typeof valor !== 'object') return valor;
  const salida = {};
  for (const [k, v] of Object.entries(valor)) {
    if (k === 'markDefs' || k === '_key' || k === '_type') { salida[k] = v; continue; }
    if (typeof v === 'string' && (k === 'href' || /(^|_)url$/.test(k)) && v) {
      const nuevo = enlaceDeEsteSitio(v, destinos);
      if (nuevo === null) quitados.push(v);
      salida[k] = nuevo ?? '';
      continue;
    }
    salida[k] = adaptarValor(v, destinos, quitados);
  }
  if (Array.isArray(valor.markDefs)) {
    const fuera = new Set();
    salida.markDefs = valor.markDefs.flatMap((m) => {
      if (m._type !== 'link') return [m];
      const nuevo = enlaceDeEsteSitio(m.href, destinos);
      if (nuevo === null) { fuera.add(m._key); quitados.push(m.href); return []; }
      return [{ ...m, href: nuevo }];
    });
    const campo = Array.isArray(salida.content) && salida._type === 'tableCell' ? 'content' : 'children';
    if (Array.isArray(salida[campo])) salida[campo] = salida[campo].map((s) => (s.marks ? { ...s, marks: s.marks.filter((m) => !fuera.has(m)) } : s));
  }
  return salida;
}

/* ── Textos de curso ──────────────────────────────────────────────────── */

const LARGOS = { title: [20, 70], meta_description: [100, 165], h1: [10, 110], subtitulo: [60, 260], descripcion_corta: [60, 180] };

export function problemasDeTexto(d, slug) {
  const p = [];
  if (d?.slug !== slug) p.push(`slug «${d?.slug}» distinto del archivo`);
  for (const [campo, [min, max]] of Object.entries(LARGOS)) {
    const v = d?.[campo];
    if (typeof v !== 'string' || !v.trim()) p.push(`falta ${campo}`);
    else if (v.trim().length < min || v.trim().length > max) p.push(`${campo} con ${v.trim().length} caracteres`);
  }
  for (const [campo, min] of [['aprenderas', 3], ['para_quien', 2], ['requisitos', 1]]) {
    if (!Array.isArray(d?.[campo]) || d[campo].length < min || d[campo].some((x) => typeof x !== 'string' || !x.trim())) p.push(`${campo} incompleto`);
  }
  if (!Array.isArray(d?.faqs) || d.faqs.length < 3 || d.faqs.some((f) => !f?.q?.trim?.() || !f?.a?.trim?.())) p.push('faqs incompletas');
  if (typeof d?.principal !== 'string' || !d.principal.trim()) p.push('falta principal');
  const cuerpo = typeof d?.cuerpo_md === 'string' ? d.cuerpo_md : '';
  if (cuerpo.split(/\s+/).length < 300) p.push('cuerpo_md vacío o muy corto');
  if (/^#\s/m.test(cuerpo)) p.push('cuerpo_md con H1');
  const visible = JSON.stringify({ ...d, fuentes: undefined, pendientes: undefined });
  if (/\]\(|https?:\/\//.test(cuerpo)) p.push('cuerpo_md con enlaces');
  if (/sably\.co\b/i.test(visible) || HERMANOS.test(visible)) p.push('nombra otro sitio de la casa');
  if (HUECO.test(visible)) p.push('tiene un hueco sin terminar');
  if (/<\/?[a-z][^>]*>/i.test(visible)) p.push('tiene HTML');
  return p;
}

/** Lee `textos/*.json`. Un archivo mal formado es un error, no un curso sin texto. */
export function leerTextos(carpeta) {
  const textos = new Map(), errores = [];
  if (!existsSync(carpeta)) return { textos, errores: [`No existe ${carpeta}`] };
  for (const archivo of readdirSync(carpeta).filter((f) => f.endsWith('.json') && !f.startsWith('.')).sort()) {
    const slug = basename(archivo, '.json');
    try {
      const d = JSON.parse(readFileSync(join(carpeta, archivo), 'utf8'));
      const p = problemasDeTexto(d, slug);
      if (p.length) errores.push(`${archivo}: ${p.join('; ')}`); else textos.set(slug, d);
    } catch (e) { errores.push(`${archivo}: ${e.message}`); }
  }
  return { textos, errores };
}

const recortar = (lista) => lista.map((s) => s.trim());

/** Palabras del slug que no salen bien del texto. */
const PALABRAS = { airbnb: 'Airbnb', excel: 'Excel', whatsapp: 'WhatsApp', dj: 'DJ', como: 'como', mas: 'más', que: 'que' };
const NOMBRES = { 'curso-de-electricidad-residencial-certificado': 'Curso de electricidad residencial' };
const sinTildes = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/**
 * Nombre del curso (migas, tarjetas, «Programa del …»): el del slug, con las tildes que usa su propio texto. Así cada
 * uno es distinto y dice de qué es el curso entero; la palabra principal a veces nombra solo una parte («alisados» en
 * alisados y keratina). Manda `nombre` si el JSON lo trae.
 */
export function nombreDeCurso(d) {
  if (typeof d.nombre === 'string' && d.nombre.trim()) return d.nombre.trim();
  if (NOMBRES[d.slug]) return NOMBRES[d.slug];
  const formas = new Map();
  const propio = [d.title, d.h1, d.subtitulo, d.principal, ...(d.secundarias ?? []), ...d.aprenderas, d.cuerpo_md, ...d.faqs.flatMap((f) => [f.q, f.a])].join(' ').toLowerCase();
  for (const palabra of propio.match(/\p{L}+/gu) ?? []) {
    const veces = formas.get(sinTildes(palabra)) ?? new Map();
    formas.set(sinTildes(palabra), veces.set(palabra, (veces.get(palabra) ?? 0) + 1));
  }
  const nombre = d.slug.split('-').map((w) => PALABRAS[w] ?? [...formas.get(w) ?? [[w, 1]]].sort((x, y) => y[1] - x[1])[0][0]).join(' ');
  return nombre.charAt(0).toUpperCase() + nombre.slice(1);
}

export function camposDeCurso(d, nombre = nombreDeCurso(d)) {
  const palabras = [...new Set(recortar([d.principal, ...(d.secundarias ?? [])]).filter(Boolean))];
  const aprende = recortar(d.aprenderas), quien = recortar(d.para_quien), pide = recortar(d.requisitos);
  const faqs = d.faqs.map((f) => ({ q: f.q.trim(), a: f.a.trim() }));
  const cuerpo = markdownAPortableText(d.cuerpo_md, 'a');
  const lista = (v) => v.map((text) => ({ text }));
  return {
    curso: {
      title: nombre, meta_title: d.title.trim(), short_description: d.descripcion_corta.trim(), body: cuerpo,
      learning_items: lista(aprende), learnings: aprende, audience_items: lista(quien), audience: quien,
      keyword_items: lista(palabras), keywords: palabras, faq_items: faqs, faqs,
      source_body: null, source_metadata: null, source_path: null, source_sha256: null,
    },
    variante: {
      title: d.h1.trim(), angulo: 'base', meta_title: d.title.trim(), meta_description: d.meta_description.trim(), h1: d.h1.trim(),
      subtitulo: d.subtitulo.trim(), body: cuerpo, faq_items: faqs, faqs, benefit_items: lista(aprende), beneficios: aprende,
      audience_items: lista(quien), para_quien: quien, requirement_items: lista(pide), requisitos: pide,
      descripcion: null, generation_metadata: null, source_metadata: null, source_path: null, source_sha256: null,
    },
  };
}

export const CERTIFICADO = 'Al completar el curso recibes un certificado digital de finalización. Acredita que lo terminaste; no es un título oficial.';
export const GARANTIA = 'Tienes 7 días de garantía en Hotmart: si el curso no te convence, pides allí el reembolso del 100 %.';
/** Lo que ata un texto a un país: su nombre, su gentilicio, su moneda, su medio de pago o el voseo. */
const LOCAL = /colombi|m[eé]xic|per[uú]\b|peruan|ecuador|ecuatorian|chile|argentin|espa[ñn]|estados unidos|ee\. ?uu|soles|pesos|d[oó]lares|euros|\b(?:cop|mxn|pen|clp|ars|eur|usd)\b|yape|plin\b|bizum|nequi|pse\b|oxxo|sunat|\b(?:ten[eé]s|recib[ií]s|pod[eé]s|consider[aá]s|necesit[aá]s|tené)\b|aut[oó]nomo|constancia|diploma/i;
export const sinPais = (texto, defecto) => (typeof texto === 'string' && texto.trim() && !LOCAL.test(texto) ? texto.trim() : defecto);

/* ── Guías del blog ───────────────────────────────────────────────────── */

/** Foto de la mediateca (nombre de archivo) y curso relacionado de cada guía. Miradas una a una el 24-dic-2026. */
export const DATOS_DE_GUIA = {
  'porciones-por-tamano': { foto: 'curso-de-tortas-decoradas-desde-cero-20261127', alt: 'Pastelera colocando flores en un pastel de dos pisos', curso: 'curso-de-tortas-decoradas-desde-cero' },
  'cuanto-fondant-y-cobertura': { foto: 'curso-de-fondant-20261127', alt: 'Manos cortando fondant extendido junto a un pastel cubierto', curso: 'curso-de-fondant' },
  'torta-de-una-libra': { foto: 'curso-de-tortas-decoradas-desde-cero-20261125', alt: 'Pastelero alisando la crema de una torta redonda de un piso', curso: 'curso-de-tortas-decoradas-desde-cero' },
  'crema-para-tortas-clima-caliente': { foto: 'curso-de-cupcakes-20261127', alt: 'Pastelera decorando cupcakes con crema en manga', curso: 'curso-de-cupcakes' },
  'pasteleria-y-reposteria': { foto: 'curso-de-pasteleria-20261125', alt: 'Pastelero terminando tartaletas en una bandeja', curso: 'curso-de-pasteleria' },
  'vender-postres-desde-casa': { foto: 'curso-de-reposteria-20261127', alt: 'Repostera preparando postres variados en la cocina de su casa', curso: 'curso-de-reposteria' },
  'tipos-de-merengue': { curso: 'curso-de-reposteria' },
  'cuanto-cobrar-por-una-torta': { curso: 'curso-de-tortas-decoradas-desde-cero' },
};
const CURSO_DE_GUIA = 'curso-de-pasteleria';

export function leerGuia(contenido, archivo = 'guía') {
  const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(contenido.replace(/\r\n?/g, '\n'));
  if (!m) throw new Error(`${archivo}: falta la cabecera`);
  const c = leerYaml(m[1]);
  const slug = String(c.slug ?? c.url ?? '').split('/').filter(Boolean).at(-1) ?? '';
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) throw new Error(`${archivo}: url sin slug válido`);
  for (const campo of ['titulo', 'descripcion']) if (typeof c[campo] !== 'string' || !c[campo].trim()) throw new Error(`${archivo}: falta ${campo}`);
  let cuerpo = m[2].replace(/<!--[\s\S]*?-->/g, '').trim();
  const hueco = HUECO.exec(`${m[1]}\n${cuerpo}`)?.[0];
  /* El H1 del archivo es el título visible (lo pinta la plantilla) y `titulo`, el de la pestaña. */
  const h1 = /^#\s+(.+)\n?/.exec(cuerpo)?.[1].trim();
  if (!h1) throw new Error(`${archivo}: el cuerpo no empieza con su H1`);
  cuerpo = cuerpo.replace(/^#\s+.*\n?/, '');
  if (/^#\s/m.test(cuerpo)) throw new Error(`${archivo}: tiene más de un H1`);
  /* Las preguntas van en su campo: la plantilla las pinta y las marca. En el cuerpo saldrían dos veces. */
  let faqs = (c.faqs ?? []).map((f) => ({ q: String(f.q).trim(), a: String(f.a).trim() }));
  cuerpo = cuerpo.replace(/^##\s+Preguntas frecuentes\s*\n([\s\S]*?)(?=^##\s|$(?![\s\S]))/m, (_, bloque) => {
    const halladas = [...bloque.matchAll(/^\*\*(.+?)\*\*\s*(.+(?:\n(?!\s*\n|\*\*).+)*)/gm)].map((f) => ({ q: f[1].trim(), a: f[2].replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/\s+/g, ' ').trim() }));
    if (!faqs.length) faqs = halladas;
    if (!faqs.length) throw new Error(`${archivo}: no entiendo sus preguntas frecuentes`);
    return '';
  });
  if (/<\/?[a-z][^>]*>/i.test(cuerpo.replace(/<br\s*\/?>/gi, ' '))) throw new Error(`${archivo}: tiene HTML`);
  if (faqs.some((f) => !f.q || !f.a || f.a === 'undefined')) throw new Error(`${archivo}: pregunta sin respuesta`);
  const extra = DATOS_DE_GUIA[slug] ?? {};
  return {
    slug, h1, titulo: c.titulo.trim(), descripcion: c.descripcion.trim(), hueco,
    categoria: typeof c.categoria === 'string' ? c.categoria : 'panaderia-y-pasteleria',
    curso: typeof c.curso === 'string' ? c.curso : extra.curso ?? CURSO_DE_GUIA,
    foto: typeof c.foto === 'string' ? c.foto : extra.foto, alt: c.alt ?? extra.alt,
    palabras: String(c.consulta ?? '').split('·').map((s) => s.trim()).filter(Boolean), faqs,
    cuerpo: markdownAPortableText(cuerpo.replace(/<br\s*\/?>/gi, ' '), 'g'),
  };
}

export function leerGuias(carpeta) {
  const guias = [], errores = [];
  if (!existsSync(carpeta)) return { guias, errores: [`No existe ${carpeta}`] };
  for (const archivo of readdirSync(carpeta).filter((f) => f.endsWith('.md')).sort()) {
    try {
      const g = leerGuia(readFileSync(join(carpeta, archivo), 'utf8'), archivo);
      if (guias.some((x) => x.slug === g.slug)) throw new Error(`${archivo}: slug repetido ${g.slug}`);
      guias.push(g);
    } catch (e) { errores.push(e.message); }
  }
  return { guias, errores };
}
