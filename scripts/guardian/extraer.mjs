/**
 * Saca de una página ya renderizada lo que ChatGPT lee y lo que cobra: identidad (title, H1,
 * canónica, hreflang, robots), texto visible, preguntas, precios y enlaces de compra.
 * Sin dependencias: lo usan la foto de referencia y el comparador, para que midan lo mismo.
 */
const VACIAS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const CRUDAS = new Set(['script', 'style', 'textarea', 'title']);
/** No es texto de la página. `template` y `noscript` tampoco los lee un rastreador que no ejecuta nada. */
const MUDAS = new Set(['script', 'style', 'template', 'noscript', 'svg', 'textarea', 'head']);
const BLOQUE = new Set(['address', 'article', 'aside', 'blockquote', 'br', 'button', 'dd', 'details', 'dialog', 'div', 'dl', 'dt', 'fieldset',
  'figcaption', 'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'label', 'legend', 'li', 'main', 'nav', 'ol',
  'option', 'p', 'pre', 'section', 'select', 'summary', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'tr', 'ul']);
const ENTIDADES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', iexcl: '¡', iquest: '¿', ntilde: 'ñ', aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', middot: '·', rarr: '→', hellip: '…', mdash: '—', ndash: '–', euro: '€' };
const ETIQUETA = /<!--[\s\S]*?--!?>|<!doctype[^>]*>|<(\/?)([a-z][\w:-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/gi;
const COMPRA = /^(?:hotm\.io|hotm\.art|(?:[\w-]+\.)?hotmart\.com)$/i;
const IMPORTE = /(?:US\$|S\/\.?|\$|€)\s?\d[\d.,]*\d|(?:US\$|S\/\.?|\$|€)\s?\d|\d[\d.,]*\s?(?:€|(?:COP|MXN|PEN|CLP|ARS|USD|EUR)\b|(?:pesos|soles|d[oó]lares|euros)\b)/g;
const SITIO = 'https://sably.co';

export const decodificar = (t) => t.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (todo, d, x, n) =>
  d ? String.fromCodePoint(Number(d)) : x ? String.fromCodePoint(parseInt(x, 16)) : ENTIDADES[n] ?? todo);
export const limpiar = (t) => decodificar(t).normalize('NFC').replace(/[\s\u200b\u00ad]+/g, ' ').trim();

function atributos(crudo) {
  const r = {};
  for (const m of crudo.matchAll(/([^\s=/"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g)) {
    r[m[1].toLowerCase()] ??= decodificar(m[2] ?? m[3] ?? m[4] ?? '');
  }
  return r;
}

/** «$ 90.839», «US$ 25,50» o «1.234,5» → número. El último separador es decimal solo si le siguen 1 o 2 cifras. */
export function aNumero(importe) {
  const cifra = String(importe).match(/\d[\d.,]*/)?.[0].replace(/[.,]+$/, '') ?? '';
  const m = cifra.match(/^(.*)[.,](\d{1,2})$/);
  return m ? Number(`${m[1].replace(/[.,]/g, '')}.${m[2]}`) : Number(cifra.replace(/[.,]/g, ''));
}
export const importes = (texto) => (texto.match(IMPORTE) ?? []).map((i) => i.trim());

/** Ruta relativa al sitio, para que producción y local se comparen igual. */
export function rutaPropia(href, base = SITIO) {
  let u;
  try { u = new URL(href, base); } catch { return null; }
  if (!/^(?:www\.)?sably\.co$|^localhost$|^127\.0\.0\.1$/.test(u.hostname)) return null;
  return u.pathname + u.search + u.hash;
}

/** Identidad de un enlace de compra: destino más parámetros en orden fijo. */
export function enlaceCompra(href) {
  let u;
  try { u = new URL(href); } catch { return null; }
  if (!COMPRA.test(u.hostname) || /^(?:help|www|static|api)/.test(u.hostname) || u.pathname.length < 2) return null;
  const p = [...u.searchParams].sort(([a, b], [c, d]) => a.localeCompare(c) || b.localeCompare(d));
  return `${u.hostname}${u.pathname}${p.length ? `?${p.map(([k, v]) => `${k}=${v}`).join('&')}` : ''}`;
}

function datosEstructurados(bloques) {
  const tipos = []; const precios = []; const preguntas = []; const invalidos = [];
  const visitar = (n, url) => {
    if (Array.isArray(n)) return n.forEach((x) => visitar(x, url));
    if (!n || typeof n !== 'object') return;
    const tipo = [n['@type']].flat().filter(Boolean);
    if (tipo.length) tipos.push(tipo.join('+'));
    const propia = typeof n.url === 'string' ? rutaPropia(n.url) ?? url : url;
    if (tipo.includes('Question') && n.name) preguntas.push(limpiar(String(n.name)));
    for (const campo of ['price', 'lowPrice', 'highPrice']) {
      if (n[campo] !== undefined && n[campo] !== null) precios.push({ url: propia, campo, valor: Number(n[campo]), moneda: n.priceCurrency ?? null });
    }
    for (const v of Object.values(n)) visitar(v, propia);
  };
  for (const b of bloques) {
    try { visitar(JSON.parse(b), null); } catch { invalidos.push(b.slice(0, 80)); }
  }
  return { tipos: tipos.sort(), precios, preguntas, invalidos };
}

/** @param {string} html */
export function extraer(html) {
  const r = { title: null, descripcion: null, robots: [], canonica: [], hreflang: [], h1: [], encabezados: [], bloques: [], preguntas: [],
    compra: [], compraOtros: [], enlaces: [], precioFicha: [], precioTarjeta: {} };
  const ld = [];
  const pila = [];
  const bajo = html.toLowerCase();
  let mudo = 0; let enMain = 0; let tachado = 0; let bloque = ''; let titular = null; let resumen = null; let fijo = null; let ultimo = 0;
  const cerrarBloque = () => { const t = limpiar(bloque); if (t && enMain) r.bloques.push(t); bloque = ''; };
  const texto = (crudo) => {
    if (mudo || !crudo) return;
    bloque += ` ${crudo}`;
    if (titular) titular.t += ` ${crudo}`;
    if (resumen) resumen.t += ` ${crudo}`;
    if (fijo) fijo.t += ` ${crudo}`;
    if (enMain && !tachado) for (const i of importes(limpiar(crudo))) pila.findLast((e) => e.tarjeta)?.tarjeta.precios.push(aNumero(i));
  };
  const cerrar = (e) => {
    if (BLOQUE.has(e.n)) cerrarBloque();
    if (e.mudo) mudo--;
    if (e.n === 'main') enMain--;
    if (e.tachado) tachado--;
    if (titular?.e === e) {
      const t = limpiar(titular.t);
      if (e.n === 'h1') r.h1.push(t);
      r.encabezados.push(`${e.n} ${t}`); titular = null;
    }
    if (resumen?.e === e) { const t = limpiar(resumen.t); if (t.includes('?')) r.preguntas.push(t); resumen = null; }
    if (fijo?.e === e) { const n = aNumero(limpiar(fijo.t)); if (n) r.precioFicha.push(n); fijo = null; }
    if (e.tarjeta) {
      const cursos = [...new Set(e.tarjeta.enlaces)];
      if (cursos.length === 1 && e.tarjeta.precios.length) r.precioTarjeta[cursos[0]] ??= [...new Set(e.tarjeta.precios)];
    }
  };

  ETIQUETA.lastIndex = 0;
  for (let m; (m = ETIQUETA.exec(html));) {
    texto(html.slice(ultimo, m.index));
    ultimo = ETIQUETA.lastIndex;
    if (!m[2]) continue;
    const n = m[2].toLowerCase();
    if (m[1]) {
      const i = pila.findLastIndex((e) => e.n === n);
      if (i >= 0) while (pila.length > i) cerrar(pila.pop());
      continue;
    }
    const a = atributos(m[3]);
    if (CRUDAS.has(n)) {
      const fin = bajo.indexOf(`</${n}`, ultimo);
      const crudo = html.slice(ultimo, fin < 0 ? undefined : fin);
      if (n === 'title' && r.title === null && !pila.some((e) => e.n === 'svg')) r.title = limpiar(crudo);
      if (n === 'script' && a.type === 'application/ld+json') ld.push(crudo);
      const cierre = fin < 0 ? html.length : html.indexOf('>', fin) + 1;
      ultimo = ETIQUETA.lastIndex = cierre;
      continue;
    }
    if (n === 'meta' && a.name === 'description') r.descripcion ??= limpiar(a.content ?? '');
    if (n === 'meta' && /^(robots|googlebot|oai-searchbot|gptbot)$/i.test(a.name ?? '')) r.robots.push(`${a.name.toLowerCase()}: ${a.content}`);
    if (n === 'link' && a.rel === 'canonical') r.canonica.push(a.href);
    if (n === 'link' && a.rel === 'alternate' && a.hreflang) r.hreflang.push(`${a.hreflang} ${a.href}`);
    // Los enlaces de compra se guardan aunque estén en una zona oculta: el botón se muestra con JavaScript.
    if (n === 'a' && a.href) {
      const c = enlaceCompra(a.href);
      if (c) r.compra.push({ posicion: a['data-cta-position'] ?? '', url: c });
      else if (!a.href.startsWith('#')) {
        const p = rutaPropia(a.href);
        if (p && !/^\/(_|cdn-cgi)/.test(p)) r.enlaces.push(p);
        const curso = p?.match(/^\/[a-z]{2}\/curso-[^/?#]+\//)?.[0];
        if (curso) for (const e of pila) e.tarjeta?.enlaces.push(curso);
      }
    } else {
      for (const [k, v] of Object.entries(a)) {
        const c = /^https?:/.test(v) && enlaceCompra(v);
        if (c) r.compraOtros.push(`${k} ${c}`);
      }
    }
    if (n === 'br' || n === 'hr') cerrarBloque();
    if (VACIAS.has(n) || (m[3].trimEnd().endsWith('/') && pila.some((e) => e.n === 'svg'))) continue;
    if (BLOQUE.has(n)) cerrarBloque();
    const clase = a.class ?? '';
    const e = { n, mudo: MUDAS.has(n) || 'hidden' in a, tachado: n === 's' || n === 'del' || /(?:^|[\s-])(?:line-through|tachado)(?:\s|$)/.test(clase) || 'data-tachado' in a };
    if (e.mudo) mudo++;
    if (n === 'main') enMain++;
    if (e.tachado) tachado++;
    if (enMain && (n === 'li' || n === 'article')) e.tarjeta = { enlaces: [], precios: [] };
    pila.push(e);
    if (mudo) continue;
    if (/^h[1-6]$/.test(n) && !titular) titular = { e, t: '' };
    if (enMain && n === 'summary' && !resumen) resumen = { e, t: '' };
    if (!fijo && !tachado && ('data-amount-cifra' in a || 'data-precio-fijo' in a)) fijo = { e, t: '' };
  }
  texto(html.slice(ultimo));
  while (pila.length) cerrar(pila.pop());

  r.precioFicha = [...new Set(r.precioFicha)];
  r.hreflang.sort();
  r.enlaces = [...new Set(r.enlaces)].sort();
  r.compraOtros = [...new Set(r.compraOtros)].sort();
  r.compra.sort((x, y) => x.posicion.localeCompare(y.posicion) || x.url.localeCompare(y.url));
  r.ld = datosEstructurados(ld);
  return r;
}
