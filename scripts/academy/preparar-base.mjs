#!/usr/bin/env node
/**
 * Crea la base de sably.academy a partir de la copia local ya limpia de sably.co (scripts/entorno-local.mjs).
 *
 *   node scripts/academy/preparar-base.mjs [--exigir-textos]
 *
 *   --textos <carpeta>     textos por curso (por defecto docs/equipo/2026-12-24/sably-academy/textos)
 *   --generales <archivo>  textos generales (por defecto …/sably-academy/textos-generales.json)
 *   --temarios <archivo>   cursos cuyo temario no lleva respaldo (por defecto …/sably-academy/datos/temarios-ocultos.json)
 *   --guias <carpeta>      guías del blog en markdown (por defecto …/prueba-academy/textos)
 *   --origen <carpeta>     copia limpia de sably.co (por defecto ~/.cache/sably-local)
 *   --salida <carpeta>     dónde queda la base (por defecto …/sably-academy/datos/base)
 *   --fecha <ISO>          fecha de publicación (por defecto, ahora)
 *   --exigir-textos        falla si algún curso publicado no tiene texto nuevo
 *
 * Solo lee la copia local y los textos: sin red y sin tocar producción. Se puede repetir: parte siempre de cero y
 * solo sustituye la salida anterior si todas las comprobaciones pasan.
 */
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { comprobar } from './comprobar-base.mjs';
import { CERTIFICADO, GARANTIA, HERMANOS, adaptarValor, camposDeCurso, idDe, leerGuias, leerTextos, markdownAPortableText, sinPais } from './contenido.mjs';

const AQUI = dirname(fileURLToPath(import.meta.url));
/** Carpeta de trabajo del día, fuera de este repositorio (…/sably.co/docs, a seis niveles del worktree). */
export const DOCS = process.env.SABLY_ACADEMY_DOCS || resolve(AQUI, '../../../../../../docs/equipo/2026-12-24');
const SITIO = 'https://sably.academy';
const JSONES = new Set(['json', 'repeater', 'portableText', 'blocks', 'image', 'multiSelect']);
const REFERENCIAS = { courses: { category_record: 'courses_categories', creator_record: 'courses_creators' }, course_locales: { course_record: 'variants_courses', country_record: 'variants_countries' } };
const COLECCIONES_FUERA = ['cities', 'homologaciones', 'testimonials', 'blog'];
/** Lo único que se conserva de `options`. Lo demás (medición, narración, publicidad, claves) empieza vacío. */
const OPCIONES = ['byline_fields_version', 'emdash:seed_complete', 'emdash:setup_complete', 'site:title', 'site:tagline', 'site:timezone', 'site:seo',
  'plugin:sably-operations:settings:temaPorDefecto', 'plugin:sably-operations:settings:fichaTema'];
/** Tablas de sably.db con contenido público que se conserva; cualquier otra se vacía. */
const PUBLICAS = new Set(['_sably_operations_migrations', 'd1_migrations', 'hotmart_cotizacion', 'hotmart_precio', 'hotmart_producto', 'hotmart_valoracion', 'promo_override',
  'promocion', 'sably_cms_catalog', 'sably_public_review', 'subject', 'widget_prueba_social', 'widget_video', 'widget_whatsapp', 'sqlite_sequence']);

const comillas = (n) => `"${n.replaceAll('"', '""')}"`;
const guardar = (v) => (v === undefined ? null : v !== null && typeof v === 'object' ? JSON.stringify(v) : typeof v === 'boolean' ? Number(v) : v);

function actualizar(db, tabla, id, campos) {
  const claves = Object.keys(campos);
  db.prepare(`UPDATE ${comillas(tabla)} SET ${claves.map((c) => `${comillas(c)}=?`).join(',')} WHERE id=?`).run(...claves.map((c) => guardar(campos[c])), id);
}
function insertar(db, tabla, campos) {
  const claves = Object.keys(campos);
  db.prepare(`INSERT INTO ${comillas(tabla)}(${claves.map(comillas).join(',')}) VALUES(${claves.map(() => '?').join(',')})`).run(...claves.map((c) => guardar(campos[c])));
}
const tablas = (db) => db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((t) => t.name);
const vaciar = (db, tabla) => db.exec(`DELETE FROM ${comillas(tabla)}`);

/** Variante nueva para un curso que hoy no tiene la de Colombia: mismos textos que ya enseña su ficha genérica. */
function varianteDeCurso(c) {
  const lista = (v) => JSON.parse(v ?? '[]');
  return { title: c.title, angulo: 'base', meta_title: c.meta_title || c.title, meta_description: c.short_description, h1: c.title, subtitulo: c.short_description,
    body: c.body, faq_items: c.faq_items, faqs: c.faqs, benefit_items: c.learning_items, beneficios: c.learnings, audience_items: c.audience_items, para_quien: c.audience,
    requirement_items: [], requisitos: [], descripcion: null, generation_metadata: null, ...(lista(c.faq_items).length ? {} : { faq_items: [], faqs: [] }) };
}

export function prepararEmdash(db, { textos, guias, generales, ocultos, fecha }) {
  const todos = (sql, ...p) => db.prepare(sql).all(...p);
  const uno = (sql, ...p) => db.prepare(sql).get(...p);
  const avisos = [], quitados = [];

  /* 1. Fuera lo que no es de este sitio. */
  for (const slug of COLECCIONES_FUERA) vaciar(db, `ec_${slug}`);
  for (const t of ['_emdash_redirects', '_emdash_redirect_artifacts', '_emdash_redirect_generation_artifacts', '_plugin_storage', '_plugin_state', '_emdash_cron_tasks', '_emdash_404_log', '_emdash_seo', 'revisions',
    '_emdash_media_usage', '_emdash_media_usage_sources', '_emdash_media_usage_work']) vaciar(db, t);
  db.exec("UPDATE _emdash_redirect_state SET revision=0, generation=NULL, generation_revision=-1, repair_expires_at=0; UPDATE _emdash_redirect_write_lock SET token='', expires_at=0");
  db.exec(`DELETE FROM options WHERE name NOT IN (${OPCIONES.map((o) => `'${o}'`).join(',')})`);
  for (const [name, value] of [['site:url', SITIO], ['emdash:site_url', SITIO], ['plugin:sably-integrations:settings:browserMode', 'off'],
    ['plugin:sably-operations:settings:cuentaActiva', false], ['plugin:sably-operations:settings:ventaPausada', 'curso-de-soldadura']]) insertar(db, 'options', { name, value: JSON.stringify(value) });
  db.exec('DELETE FROM ec_categories WHERE external_url IS NOT NULL');

  /* 2. Cursos: sin enlace de compra, sin publicar. Una variante por curso publicado. */
  const cursosTodos = todos('SELECT * FROM ec_courses WHERE deleted_at IS NULL');
  for (const c of cursosTodos) if (c.status === 'published' && /PENDIENTE/i.test(c.hotmart_url ?? '')) actualizar(db, 'ec_courses', c.id, { status: 'draft', published_at: null });
  const publicados = todos("SELECT * FROM ec_courses WHERE status='published' AND deleted_at IS NULL ORDER BY slug");
  const slugs = new Set(publicados.map((c) => c.slug));
  for (const slug of textos.keys()) if (!slugs.has(slug)) avisos.push(`Texto sin curso publicado: ${slug}`);
  const colombia = uno("SELECT translation_group g FROM ec_countries WHERE slug='co'").g;
  const relacion = Object.fromEntries(todos('SELECT id,slug FROM _emdash_relations').map((r) => [r.slug, r.id]));
  const conservadas = new Set(), conTexto = [], nombres = new Map();
  for (const c of publicados) {
    const actual = uno("SELECT * FROM ec_course_locales WHERE course_slug=? AND country='co' AND slug=?", c.slug, `${c.slug}--co`);
    const texto = textos.get(c.slug);
    const nuevos = texto ? camposDeCurso(texto) : null;
    if (texto) {
      if (nombres.has(nuevos.curso.title)) throw new Error(`Dos cursos se llaman «${nuevos.curso.title}»: ${nombres.get(nuevos.curso.title)} y ${c.slug}. Añade "nombre" a uno de los JSON.`);
      nombres.set(nuevos.curso.title, c.slug);
      actualizar(db, 'ec_courses', c.id, nuevos.curso);
      conTexto.push(c.slug);
    }
    const base = nuevos?.variante ?? (actual ? {} : varianteDeCurso(c));
    const campos = { ...base, status: 'published', certificado: sinPais(actual?.certificado, CERTIFICADO), garantia: sinPais(actual?.garantia, GARANTIA) };
    if (actual) { actualizar(db, 'ec_course_locales', actual.id, campos); conservadas.add(actual.id); continue; }
    const id = idDe(`variante:${c.slug}`);
    insertar(db, 'ec_course_locales', { id, slug: `${c.slug}--co`, locale: 'es', translation_group: id, course_slug: c.slug, country: 'co', ...campos });
    for (const [rel, destino] of [['variants_courses', c.translation_group], ['variants_countries', colombia]]) {
      insertar(db, '_emdash_content_references', { id: idDe(`ref:${rel}:${c.slug}`), relation_id: relacion[rel], parent_group: id, child_group: destino, sort_order: 0, created_at: fecha });
    }
    conservadas.add(id);
  }
  for (const { id } of todos('SELECT id FROM ec_course_locales')) if (!conservadas.has(id)) db.prepare('DELETE FROM ec_course_locales WHERE id=?').run(id);
  for (const c of publicados) if (c.pillar && !slugs.has(c.pillar)) actualizar(db, 'ec_courses', c.id, { pillar: null });

  /* Temarios sin respaldo del creador: fuera. `lessons_count` es obligatorio y positivo en el CMS; con la lista vacía la
     ficha no enseña ninguna cifra (emdash-content.ts: declara más lecciones de las que lista). */
  for (const slug of Object.keys(ocultos)) if (!cursosTodos.some((c) => c.slug === slug)) avisos.push(`temarios-ocultos.json nombra un curso que no existe: ${slug}`);
  for (const c of cursosTodos) if (ocultos[c.slug] !== undefined) actualizar(db, 'ec_courses', c.id, { curriculum: [], modules: [], lessons_count: 1 });

  /* 3. Guías del blog. */
  const guiasPublicadas = new Set(guias.filter((g) => !g.hueco).map((g) => g.slug));
  const categorias = new Map(todos("SELECT slug,name FROM ec_categories WHERE status='published'").map((c) => [c.slug, c.name]));
  const medio = (archivo, alt) => {
    const m = uno('SELECT * FROM media WHERE filename=?', archivo);
    if (!m) return null;
    const extra = { blurhash: m.blurhash, dominantColor: m.dominant_color };
    return { id: m.id, provider: 'local', filename: m.filename, mimeType: m.mime_type, width: m.width, height: m.height, ...extra, alt, meta: { storageKey: m.storage_key, caption: null, ...extra } };
  };
  for (const g of guias) {
    if (!categorias.has(g.categoria)) throw new Error(`Guía ${g.slug}: no existe la categoría ${g.categoria}`);
    if (!slugs.has(g.curso)) throw new Error(`Guía ${g.slug}: el curso ${g.curso} no está publicado`);
    const portada = g.foto ? medio(`${g.foto}.jpg`, g.alt) : null;
    if (g.foto && !portada) throw new Error(`Guía ${g.slug}: la foto ${g.foto} no está en la mediateca`);
    const id = idDe(`guia:${g.slug}`);
    insertar(db, 'ec_blog', { id, slug: g.slug, status: g.hueco ? 'draft' : 'published', locale: 'es', translation_group: id, title: g.h1, description: g.descripcion, category: categorias.get(g.categoria),
      original_published_at: fecha, template: 'sably-classic', body: g.cuerpo, faq_items: g.faqs, faq: g.faqs, keyword_items: g.palabras.map((text) => ({ text })), keywords: g.palabras,
      cover_image: portada, card_image: portada && medio(`${g.foto}-card.jpg`, g.alt), curso_relacionado: g.curso, cabecera: 'Heredar del panel', indice: 'Heredar del panel', publicidad: 'Heredar del panel' });
    if (g.hueco) avisos.push(`Guía en borrador por ${g.hueco}: ${g.slug}`);
  }

  /* 4. Páginas, áreas, menús y direcciones: dominio y rutas de este sitio. */
  const nosotros = generales?.nosotros;
  if (nosotros?.cuerpo_md) {
    const pagina = uno("SELECT * FROM ec_pages WHERE slug='nosotros'");
    const cuerpo = markdownAPortableText(nosotros.cuerpo_md, 'n');
    const cierre = JSON.parse(pagina.layout).find((b) => b._type === 'sably_cta');
    actualizar(db, 'ec_pages', pagina.id, { title: nosotros.title, description: nosotros.description, hero_heading: nosotros.h1 ?? nosotros.title, hero_text: nosotros.description, body: cuerpo,
      layout: [{ _type: 'sably_rich_text', _version: 1, _key: 'page-nosotros', content: cuerpo }, ...(cierre ? [{ _type: 'sably_cta', _version: 1, _key: 'about-catalog', title: 'Mira qué puedes aprender', text: '', button_label: 'Ver los cursos', button_url: '/cursos/' }] : [])] });
  } else avisos.push('Nosotros sigue con el texto de sably.co (falta textos-generales.json): queda con noindex');
  const areasNuevas = [];
  for (const c of todos('SELECT id,slug FROM ec_categories')) {
    const nuevo = generales?.categorias?.[c.slug];
    const texto = nuevo?.description ?? nuevo?.intro;
    if (texto) { actualizar(db, 'ec_categories', c.id, { description: texto.trim() }); areasNuevas.push(c.slug); }
  }
  if (areasNuevas.length < categorias.size) avisos.push(`Áreas con la descripción de sably.co: ${categorias.size - areasNuevas.length} de ${categorias.size}`);
  const paginas = new Set(todos("SELECT path FROM ec_pages WHERE status='published'").map((p) => p.path));
  const destinos = { cursos: slugs, categorias: new Set(categorias.keys()), guias: guiasPublicadas, paginas };
  for (const tabla of ['ec_courses', 'ec_course_locales', 'ec_blog', 'ec_pages', 'ec_categories', 'ec_countries', 'ec_creators', '_emdash_sections']) {
    const columnas = db.prepare(`PRAGMA table_info(${comillas(tabla)})`).all().map((c) => c.name).filter((c) => c !== 'id' && c !== 'hotmart_url');
    for (const fila of todos(`SELECT * FROM ${comillas(tabla)}`)) {
      const cambios = {};
      for (const col of columnas) {
        const v = fila[col];
        if (typeof v !== 'string' || !v) continue;
        if (col === 'photo_url') { if (/sably\.co\//.test(v)) cambios[col] = null; continue; } // la foto está en `photo`, en la mediateca
        const esJson = /^[[{]/.test(v);
        let nuevo = adaptarValor(esJson ? JSON.parse(v) : v, destinos, quitados);
        if (col === 'instructor' && nuevo?.photo?.original && HERMANOS.test(nuevo.photo.original)) delete nuevo.photo.original; // nota interna de procedencia
        if (tabla === 'ec_pages' && col === 'layout') {
          for (const b of nuevo) if (Array.isArray(b.cards)) b.cards = b.cards.filter((t) => !('button_url' in t && t.button_url === ''));
        }
        nuevo = guardar(nuevo);
        if (nuevo !== (esJson ? JSON.stringify(JSON.parse(v)) : v)) cambios[col] = nuevo;
      }
      if (Object.keys(cambios).length) actualizar(db, tabla, fila.id, cambios);
    }
  }
  for (const item of todos('SELECT * FROM _emdash_menu_items')) {
    const destino = item.custom_url && adaptarValor({ href: item.custom_url }, destinos).href;
    if (!destino) db.prepare('DELETE FROM _emdash_menu_items WHERE id=?').run(item.id);
    else if (destino !== item.custom_url) db.prepare('UPDATE _emdash_menu_items SET custom_url=? WHERE id=?').run(destino, item.id);
  }
  db.exec("DELETE FROM _emdash_menu_items WHERE menu_id IN (SELECT id FROM _emdash_menus WHERE name='ecosystem')");
  db.exec(`UPDATE _emdash_collections SET url_pattern='/{slug}/' WHERE slug='courses'; UPDATE _emdash_collections SET url_pattern='/creadores/{slug}/' WHERE slug='creators';
    UPDATE _emdash_collections SET url_pattern=NULL WHERE slug='homologaciones'`);

  /* 5. Relaciones, SEO, fechas y una sola revisión por entrada, hecha con lo que quedó publicado. */
  const colecciones = todos('SELECT id,slug,has_seo FROM _emdash_collections');
  db.exec(`DELETE FROM _emdash_content_references WHERE parent_group NOT IN (${colecciones.map((c) => `SELECT translation_group FROM ${comillas(`ec_${c.slug}`)}`).join(' UNION ')})
    OR child_group NOT IN (${colecciones.map((c) => `SELECT translation_group FROM ${comillas(`ec_${c.slug}`)}`).join(' UNION ')})`);
  const sinTexto = [...slugs].filter((s) => !textos.has(s));
  const tituloDeGuia = new Map(guias.map((g) => [g.slug, [...g.titulo].length <= 52 ? `${g.titulo} | Sably` : g.titulo]));
  for (const { id: idColeccion, slug: coleccion, has_seo: seo } of colecciones) {
    const tabla = `ec_${coleccion}`;
    const campos = todos('SELECT slug,type FROM _emdash_fields WHERE collection_id=? ORDER BY sort_order', idColeccion);
    for (const fila of todos(`SELECT * FROM ${comillas(tabla)}`)) {
      const datos = {};
      for (const { slug, type } of campos) {
        const v = fila[slug];
        if (v === null || v === undefined || type === 'reference') continue;
        datos[slug] = JSONES.has(type) && typeof v === 'string' && /^[[{]/.test(v) ? JSON.parse(v) : v;
      }
      if (REFERENCIAS[coleccion]) datos._references = Object.fromEntries(Object.entries(REFERENCIAS[coleccion]).map(([campo, rel]) => [campo,
        todos('SELECT child_group g FROM _emdash_content_references WHERE relation_id=? AND parent_group=? ORDER BY sort_order', relacion[rel], fila.translation_group).map((r) => r.g)]));
      const publicada = fila.status === 'published';
      const revision = idDe(`revision:${coleccion}:${fila.id}:${JSON.stringify(datos)}`);
      insertar(db, 'revisions', { id: revision, collection: coleccion, entry_id: fila.id, data: datos, author_id: null, created_at: fecha });
      actualizar(db, tabla, fila.id, { author_id: null, version: 1, created_at: fecha, updated_at: fecha, published_at: publicada ? fecha : null, scheduled_at: null,
        live_revision_id: publicada ? revision : null, draft_revision_id: publicada ? null : revision,
        ...(coleccion === 'courses' && publicada ? { original_published_at: fecha } : {}) });
      if (seo) insertar(db, '_emdash_seo', { collection: coleccion, content_id: fila.id, seo_title: coleccion === 'blog' ? tituloDeGuia.get(fila.slug) : null,
        seo_no_index: Number((coleccion === 'courses' && publicada && !textos.has(fila.slug)) || (coleccion === 'pages' && fila.slug === 'nosotros' && !nosotros?.cuerpo_md)), created_at: fecha, updated_at: fecha });
    }
  }
  /* La fecha original también va dentro de la revisión de los cursos. */
  db.prepare("UPDATE revisions SET data=json_set(data,'$.original_published_at',?) WHERE collection='courses' AND entry_id IN (SELECT id FROM ec_courses WHERE status='published')").run(fecha);

  /* 6. Mediateca: solo lo que el contenido usa. El resto de archivos no viaja. */
  const corpus = [];
  for (const t of tablas(db).filter((n) => n.startsWith('ec_') || ['_emdash_sections', '_emdash_seo', 'options', '_emdash_widgets'].includes(n))) {
    for (const fila of todos(`SELECT * FROM ${comillas(t)}`)) for (const v of Object.values(fila)) if (typeof v === 'string') corpus.push(v);
  }
  const texto = corpus.join('\n');
  const usados = new Set(texto.match(/\b01[0-9A-HJKMNP-TV-Z]{24}\b|migration\/[a-f0-9]{64}\.\w+/g));
  const medios = [];
  for (const m of todos('SELECT id,storage_key,size FROM media ORDER BY storage_key')) {
    if (usados.has(m.id) || usados.has(m.storage_key) || usados.has(m.storage_key.replace(/\.\w+$/, ''))) medios.push(m);
    else db.prepare('DELETE FROM media WHERE id=?').run(m.id);
  }
  db.exec('UPDATE media SET author_id=NULL');
  /* El índice de uso de medios lo rehace EmDash solo: los disparadores ya dejaron cada entrada en su cola. */
  db.exec(`DELETE FROM _emdash_media_usage_work WHERE ${colecciones.map((c) => `(collection_slug='${c.slug}' AND content_id NOT IN (SELECT id FROM ${comillas(`ec_${c.slug}`)}))`).join(' OR ')}`);
  return { avisos, quitados, slugs, conTexto, sinTexto, medios, guiasPublicadas, destinos };
}

export function prepararSably(db, cms, { slugs, guiasPublicadas, fecha }) {
  for (const t of tablas(db)) if (!PUBLICAS.has(t)) vaciar(db, t);
  const lista = JSON.stringify([...slugs]);
  for (const t of ['hotmart_cotizacion', 'hotmart_precio', 'hotmart_producto', 'hotmart_valoracion', 'sably_public_review']) db.prepare(`DELETE FROM ${t} WHERE slug NOT IN (SELECT value FROM json_each(?))`).run(lista);
  for (const t of ['promo_override', 'promocion', 'widget_prueba_social', 'widget_video', 'widget_whatsapp']) db.exec(`UPDATE ${t} SET por=''`);
  /* Avisos de compra: son ventas de sably.co y aquí no se enseñan. */
  db.exec('UPDATE widget_prueba_social SET activo=0');
  db.exec('DELETE FROM sably_cms_catalog; DELETE FROM subject');
  const segundo = Math.floor(Date.parse(fecha) / 1000);
  const alta = (kind, id, slug, url) => {
    insertar(db, 'sably_cms_catalog', { kind, content_id: id, slug, source_url: url });
    insertar(db, 'subject', { id: `${kind}:${slug}`, kind, slug, is_active: 1, seeded_at: segundo });
  };
  for (const c of cms.prepare("SELECT id,slug,hotmart_url FROM ec_courses WHERE status='published' ORDER BY slug").all()) alta('course', c.id, c.slug, c.hotmart_url);
  for (const b of cms.prepare("SELECT id,slug FROM ec_blog WHERE status='published' ORDER BY slug").all()) alta('blog', b.id, b.slug, '');
  return { guias: guiasPublicadas.size };
}

function abrirCopia(origen, destino) {
  for (const cola of ['', '-wal', '-shm', '-journal']) rmSync(destino + cola, { force: true });
  copyFileSync(origen, destino);
  chmodSync(destino, 0o600);
  const db = new DatabaseSync(destino, { enableForeignKeyConstraints: false });
  db.exec('PRAGMA journal_mode=DELETE; PRAGMA secure_delete=ON');
  return db;
}

export function preparar(opciones) {
  const { origen, salida, temarios, textos: carpetaTextos, guias: carpetaGuias, generales: archivoGenerales, exigirTextos = false } = opciones;
  const fecha = new Date(opciones.fecha ?? Date.now()).toISOString();
  const { textos, errores } = leerTextos(carpetaTextos);
  const lectura = leerGuias(carpetaGuias);
  const generales = existsSync(archivoGenerales) ? JSON.parse(readFileSync(archivoGenerales, 'utf8')) : null;
  errores.push(...lectura.errores);
  const ocultos = existsSync(temarios) ? JSON.parse(readFileSync(temarios, 'utf8')) : null;
  if (!ocultos || Array.isArray(ocultos) || typeof ocultos !== 'object') errores.push(`Falta la lista de temarios sin respaldo: ${temarios}`);
  if (errores.length) throw new Error(`Textos con problemas:\n  ${errores.join('\n  ')}`);
  mkdirSync(salida, { recursive: true, mode: 0o700 });
  const temporal = (b) => join(salida, `.${b}.nueva`);
  const cms = abrirCopia(join(origen, 'emdash.db'), temporal('emdash.db'));
  const datos = abrirCopia(join(origen, 'sably.db'), temporal('sably.db'));
  let resultado, informe;
  try {
    cms.exec('BEGIN'); datos.exec('BEGIN');
    resultado = prepararEmdash(cms, { textos, guias: lectura.guias, generales, ocultos, fecha });
    prepararSably(datos, cms, { ...resultado, fecha });
    cms.exec('COMMIT'); datos.exec('COMMIT');
    /* Sin VACUUM el contenido borrado seguiría dentro del archivo. */
    cms.exec('VACUUM'); datos.exec('VACUUM');
    const viejoCms = new DatabaseSync(join(origen, 'emdash.db'), { readOnly: true });
    try { informe = comprobar({ cms, datos, viejoCms, textos, guias: lectura.guias, ocultos, resultado, exigirTextos, archivos: [temporal('emdash.db'), temporal('sably.db')] }); }
    finally { viejoCms.close(); }
  } finally { cms.close(); datos.close(); }
  if (informe.fallos.length) throw new Error(`La base no cuadra (queda en ${temporal('emdash.db')} para mirarla):\n  ${informe.fallos.slice(0, 60).join('\n  ')}`);
  for (const b of ['emdash.db', 'sably.db']) { for (const cola of ['-wal', '-shm']) rmSync(join(salida, b + cola), { force: true }); renameSync(temporal(b), join(salida, b)); }
  writeFileSync(join(salida, 'medios-necesarios.txt'), `${resultado.medios.map((m) => m.storage_key).join('\n')}\n`);
  const resumen = { fecha, ...informe.cifras, medios: resultado.medios.length, mediosMB: Number((resultado.medios.reduce((n, m) => n + (m.size ?? 0), 0) / 1e6).toFixed(1)),
    enlacesQuitados: resultado.quitados.length, sinTexto: resultado.sinTexto, avisos: resultado.avisos };
  writeFileSync(join(salida, 'resumen.json'), `${JSON.stringify(resumen, null, 2)}\n`);
  return resumen;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const valor = (n, defecto) => { const i = args.indexOf(`--${n}`); return i < 0 ? defecto : args[i + 1]; };
  try {
    const salida = resolve(valor('salida', join(DOCS, 'sably-academy/datos/base')));
    const { sinTexto, avisos, ...cifras } = preparar({ salida, origen: resolve(valor('origen', join(homedir(), '.cache/sably-local'))), textos: resolve(valor('textos', join(DOCS, 'sably-academy/textos'))),
      temarios: resolve(valor('temarios', join(DOCS, 'sably-academy/datos/temarios-ocultos.json'))), guias: resolve(valor('guias', join(DOCS, 'prueba-academy/textos'))), generales: resolve(valor('generales', join(DOCS, 'sably-academy/textos-generales.json'))), fecha: valor('fecha'), exigirTextos: args.includes('--exigir-textos') });
    console.log(`Base lista en ${salida}`);
    for (const [k, v] of Object.entries(cifras)) console.log(`  ${k}: ${v}`);
    if (sinTexto.length) console.log(`  sin texto nuevo, con noindex (${sinTexto.length}): ${sinTexto.join(', ')}`);
    for (const a of avisos) console.log(`  AVISO ${a}`);
  } catch (e) { console.error(e.message); process.exit(1); }
}
