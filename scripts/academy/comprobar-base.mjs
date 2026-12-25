/** Comprobaciones de la base de sably.academy. Cada fallo es una frase; sin fallos, la base se puede subir. */
import { readFileSync } from 'node:fs';
import { TABLAS_VACIAS } from '../entorno-local.mjs';
import { HERMANOS, HUECO, enlaceDeEsteSitio, sinPais, textoDe } from './contenido.mjs';

/** Además de las de la copia limpia: contraseñas, votos de visitantes de sably.co, avisos de compra. */
const VACIAS = {
  'emdash.db': [...TABLAS_VACIAS['emdash.db'], '_emdash_redirects', '_plugin_storage', '_emdash_bylines', '_emdash_oauth_clients', '_emdash_authorization_codes', '_emdash_device_codes', 'allowed_domains', 'ec_cities', 'ec_homologaciones'],
  'sably.db': [...TABLAS_VACIAS['sably.db'], 'account_passwords', 'account_pending_passwords', 'visitor_rating', 'sably_public_dataset'],
};
const CLAVE = /\$emdash|emdash_enc_v\d|AIza[\w-]{20}|\bsk-[\w-]{16}|xkeysib-|gh[pousr]_\w{20}|-----BEGIN|eyJ[\w-]{20,}\.|\bGTM-[A-Z0-9]{5}|\bG-RZF4|\$argon2|\bAKIA[A-Z0-9]{12}/;
const CORREO = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;
/** Buzón real de atención: es un dato de contacto, no un enlace. No existe todavía contacto@sably.academy. */
const CORREOS_PERMITIDOS = new Set(['contacto@sably.co']);
/** Lo que se conserva de sably.co tal cual, curso a curso. */
const TEMARIO = ['curriculum', 'modules', 'lessons_count'];
const INTACTOS = ['hotmart_url', ...TEMARIO, 'instructor_name', 'instructor_title', 'instructor_bio', 'cover_image', 'card_image', 'category', 'subcategory', 'level',
  'duration_hours', 'price_usd', 'original_price_usd', 'proveedor', 'video_key', 'featured', 'creator_slug'];

const filas = (db, tabla) => db.prepare(`SELECT * FROM "${tabla}"`).all();
const nombres = (db) => db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((t) => t.name);

/** Todas las frases visibles de un valor del CMS: párrafos, preguntas, listas. */
export function frases(valor, salida = new Set()) {
  if (typeof valor === 'string') {
    if (/^[[{]/.test(valor)) { try { return frases(JSON.parse(valor), salida); } catch { /* texto normal */ } }
    for (const l of valor.split('\n')) if (l.trim().length >= 30) salida.add(l.trim().replace(/^#+\s+|^[-*]\s+/, ''));
  } else if (Array.isArray(valor)) {
    if (valor.some((b) => b?._type)) for (const l of textoDe(valor.filter((b) => b.children || b.rows)).split('\n')) frases(l, salida);
    else for (const v of valor) frases(v, salida);
  } else if (valor && typeof valor === 'object') for (const v of Object.values(valor)) frases(v, salida);
  return salida;
}

export function comprobar({ cms, datos, viejoCms, textos, guias, ocultos, resultado, exigirTextos, archivos = [] }) {
  const fallos = [];
  const exigir = (ok, frase) => { if (!ok) fallos.push(frase); };
  const n = (db, sql, ...p) => db.prepare(sql).get(...p).n;
  const bases = [['emdash.db', cms], ['sably.db', datos]];

  for (const [base, db] of bases) {
    exigir(db.prepare('PRAGMA integrity_check').get().integrity_check === 'ok', `${base}: integridad`);
    exigir(!db.prepare('PRAGMA foreign_key_check').all().length, `${base}: referencias rotas`);
    const hay = new Set(nombres(db));
    for (const t of VACIAS[base]) if (hay.has(t)) exigir(n(db, `SELECT COUNT(*) n FROM "${t}"`) === 0, `${base}.${t} tiene que estar vacía`);
  }

  /* Cursos y variantes. */
  const cursos = filas(cms, 'ec_courses'), variantes = filas(cms, 'ec_course_locales');
  const publicados = cursos.filter((c) => c.status === 'published');
  const viejos = new Map(filas(viejoCms, 'ec_courses').map((c) => [c.slug, c]));
  const esperados = [...viejos.values()].filter((c) => c.status === 'published' && !c.deleted_at && !/PENDIENTE/i.test(c.hotmart_url));
  exigir(publicados.length === esperados.length, `cursos publicados: ${publicados.length}, se esperaban ${esperados.length}`);
  exigir(cursos.length === viejos.size, `hay ${cursos.length} cursos y en el origen ${viejos.size}`);
  exigir(!publicados.some((c) => /PENDIENTE/i.test(c.hotmart_url)), 'hay cursos publicados sin enlace de compra');
  exigir(publicados.some((c) => c.slug === 'curso-de-soldadura'), 'falta soldadura (con la venta en pausa)');
  exigir(variantes.length === publicados.length, `variantes: ${variantes.length}, cursos: ${publicados.length}`);
  const areas = new Set(filas(cms, 'ec_categories').filter((c) => c.status === 'published' && !c.external_url).map((c) => c.slug));
  const sinIndice = new Set(cms.prepare("SELECT content_id id FROM _emdash_seo WHERE collection='courses' AND seo_no_index=1").all().map((r) => r.id));
  const relacionados = (rel, grupo) => cms.prepare('SELECT child_group g FROM _emdash_content_references r JOIN _emdash_relations t ON t.id=r.relation_id WHERE t.slug=? AND r.parent_group=?').all(rel, grupo).map((r) => r.g);
  const colombia = cms.prepare("SELECT translation_group g FROM ec_countries WHERE slug='co'").get()?.g;
  const viejasVariantes = Map.groupBy(filas(viejoCms, 'ec_course_locales'), (v) => v.course_slug);
  for (const c of cursos) {
    const viejo = viejos.get(c.slug);
    const oculto = ocultos[c.slug] !== undefined;
    for (const campo of INTACTOS) if (!oculto || !TEMARIO.includes(campo)) exigir(viejo && c[campo] === viejo[campo], `${c.slug}: cambió ${campo}`);
    if (oculto) {
      exigir(c.curriculum === '[]' && c.modules === '[]' && c.lessons_count === 1, `${c.slug}: su temario no tiene respaldo y no quedó vacío`);
      const rastro = cms.prepare('SELECT data FROM revisions WHERE entry_id=?').all(c.id).map((r) => JSON.parse(r.data));
      exigir(rastro.every((d) => !d.curriculum?.length && !d.modules?.length && d.lessons_count === 1), `${c.slug}: el temario sigue en su revisión`);
      const temas = JSON.parse(viejo.curriculum ?? '[]').flatMap((m) => [m.title, ...m.lessons_text.split('\n')]).filter((x) => x.trim().length >= 15);
      const palabras = `${c.keyword_items}${c.keywords}`.toLowerCase();
      if (textos.has(c.slug)) for (const x of temas) exigir(!palabras.includes(x.trim().toLowerCase()), `${c.slug}: «${x}», del temario sin respaldo, sigue en las palabras clave`);
    }
    const docente = (v) => { const d = JSON.parse(v ?? 'null'); if (d?.photo) delete d.photo.original; return JSON.stringify(d); };
    exigir(docente(c.instructor) === docente(viejo?.instructor), `${c.slug}: cambió el docente`);
    if (c.status !== 'published') continue;
    exigir(areas.has(c.category) && relacionados('courses_categories', c.translation_group).length === 1, `${c.slug}: sin área publicada`);
    const v = variantes.filter((x) => x.course_slug === c.slug);
    exigir(v.length === 1 && v[0].slug === `${c.slug}--co` && v[0].country === 'co' && v[0].status === 'published', `${c.slug}: tiene ${v.length} variantes o no es --co`);
    if (v.length !== 1) continue;
    exigir(relacionados('variants_courses', v[0].translation_group).join() === c.translation_group && relacionados('variants_countries', v[0].translation_group).join() === colombia, `${c.slug}: variante mal enlazada`);
    for (const campo of ['title', 'angulo', 'meta_title', 'meta_description', 'h1', 'subtitulo', 'certificado', 'garantia']) exigir(v[0][campo]?.trim?.(), `${c.slug}: variante sin ${campo}`);
    for (const campo of ['title', 'short_description', 'subcategory']) exigir(c[campo]?.trim?.(), `${c.slug}: curso sin ${campo}`);
    for (const campo of ['faq_items', 'benefit_items', 'audience_items', 'requirement_items', 'faqs', 'beneficios', 'para_quien', 'requisitos']) exigir(Array.isArray(JSON.parse(v[0][campo] ?? 'null')), `${c.slug}: variante con ${campo} inválido`);
    for (const campo of ['certificado', 'garantia']) exigir(sinPais(v[0][campo], '') !== '', `${c.slug}: ${campo} nombra un país`);
    exigir(sinIndice.has(c.id) !== textos.has(c.slug), `${c.slug}: el noindex no corresponde con tener texto nuevo`);
    exigir(!exigirTextos || textos.has(c.slug), `${c.slug}: falta su texto nuevo`);
    if (!textos.has(c.slug)) continue;
    /* Nada del texto de sably.co puede quedar, ni en el curso, ni en la variante, ni en sus revisiones. */
    const antes = frases([...viejasVariantes.get(c.slug) ?? [], viejo].flatMap((f) => ['title', 'meta_title', 'meta_description', 'h1', 'subtitulo', 'short_description', 'body', 'faq_items', 'faqs', 'learning_items', 'learnings',
      'benefit_items', 'beneficios', 'audience_items', 'audience', 'para_quien', 'requirement_items', 'requisitos', 'descripcion', 'source_body'].map((k) => f[k])));
    const revisiones = cms.prepare('SELECT data FROM revisions WHERE entry_id IN (?,?)').all(c.id, v[0].id).map((r) => JSON.parse(r.data));
    exigir(revisiones.length === 2, `${c.slug}: ${revisiones.length} revisiones, se esperaban 2`);
    const quitar = ({ curriculum, modules, instructor, instructor_bio, certificado, garantia, ...resto }) => resto;
    const ahora = frases([quitar(c), quitar(v[0]), ...revisiones.map(quitar)].flatMap((f) => Object.values(f)));
    /* Una frase larga igual es una copia; una corta («Conceptos del masaje…») puede ser coincidencia del texto nuevo: se avisa. */
    for (const f of [...ahora].filter((x) => antes.has(x))) {
      if (f.length >= 60) fallos.push(`${c.slug}: queda texto de sably.co: «${f.slice(0, 90)}»`);
      else resultado.avisos.push(`${c.slug}: frase corta igual a la de sably.co, cámbiala en su JSON: «${f}»`);
    }
    for (const campo of ['source_body', 'source_metadata', 'source_path']) exigir(c[campo] == null && v[0][campo] == null, `${c.slug}: ${campo} con datos`);
    exigir(v[0].descripcion == null, `${c.slug}: descripcion con texto viejo`);
  }

  /* Temarios corregidos en producción el 24-dic a las 07:39 UTC: una copia anterior no sirve de partida. */
  const grupos = (slug, campo) => JSON.parse(cursos.find((c) => c.slug === slug)?.[campo] ?? '[]').length;
  for (const [slug, total] of [['curso-de-peluqueria', 9], ['curso-de-dj', 1]]) for (const campo of ['curriculum', 'modules']) {
    exigir(grupos(slug, campo) === total, `${slug}: ${campo} con ${grupos(slug, campo)} módulos, se esperaban ${total} (regenera la copia con entorno-local.mjs --datos-nuevos)`);
  }

  /* Blog. */
  const blog = filas(cms, 'ec_blog');
  exigir(blog.length === guias.length, `guías: ${blog.length} de ${guias.length}`);
  for (const b of blog) {
    exigir((b.status === 'published') !== HUECO.test(b.body + b.faq_items), `guía ${b.slug}: estado «${b.status}» con el texto que trae`);
    const cuerpo = JSON.parse(b.body);
    exigir(!cuerpo.some((x) => x.style === 'h1'), `guía ${b.slug}: H1 dentro del cuerpo`);
    exigir(!cuerpo.some((x) => /^\s*\|/.test(textoDe([x])) && x._type === 'block'), `guía ${b.slug}: tabla sin convertir`);
    exigir(!JSON.parse(b.faq_items).length || !cuerpo.some((x) => /^h\d$/.test(x.style ?? '') && /preguntas frecuentes/i.test(textoDe([x]))), `guía ${b.slug}: preguntas dos veces`);
  }

  /* Revisiones, enlaces, dominios, personas y claves. */
  for (const { slug } of cms.prepare('SELECT slug FROM _emdash_collections').all()) {
    const malas = n(cms, `SELECT COUNT(*) n FROM "ec_${slug}" e LEFT JOIN revisions r ON r.id=COALESCE(e.live_revision_id,e.draft_revision_id) WHERE r.id IS NULL OR r.entry_id<>e.id OR (e.status='published')<>(e.live_revision_id IS NOT NULL) OR e.author_id IS NOT NULL`);
    exigir(!malas, `${slug}: ${malas} entradas con la revisión o el autor mal`);
  }
  const claves = new Set(filas(cms, 'media').flatMap((m) => [m.id, m.storage_key]));
  const internos = new Set();
  let enlacesSably = 0;
  for (const [base, db] of bases) for (const tabla of nombres(db)) for (const fila of filas(db, tabla)) for (const [col, v] of Object.entries(fila)) {
    if (typeof v !== 'string' || !v) continue;
    const donde = `${base}.${tabla}.${col} (${fila.slug ?? fila.id ?? fila.name ?? ''})`;
    const sitio = v.replaceAll('contacto@sably.co', '').match(/(?<![\w@-]|(?:cdn|media)\.)sably\.co(?![\w-])/gi);
    if (sitio) { enlacesSably += sitio.length; fallos.push(`${donde}: nombra sably.co`); }
    exigir(!HERMANOS.test(v), `${donde}: nombra otro sitio de la casa`);
    exigir(!CLAVE.test(v), `${donde}: parece una clave o un identificador de medición`);
    for (const correo of (col === 'blurhash' ? '' : v.replace(/"blurhash":"(?:[^"\\]|\\.)*"/g, '')).match(CORREO) ?? []) exigir(CORREOS_PERMITIDOS.has(correo), `${donde}: correo de una persona`);
    if (tabla === 'revisions' || !tabla.startsWith('ec_')) continue;
    for (const [, clave] of v.matchAll(/"storageKey":"([^"]+)"/g)) exigir(claves.has(clave), `${donde}: falta el medio ${clave}`);
    for (const [, clave] of v.matchAll(/\/_emdash\/api\/media\/file\/([\w./-]+)/g)) exigir(claves.has(clave), `${donde}: falta el medio ${clave}`);
    for (const [, href] of v.matchAll(/"(?:href|\w*url)":"(\/[^"]*)"/g)) if (!href.startsWith('/_emdash/')) internos.add(href);
  }
  for (const { custom_url: u } of filas(cms, '_emdash_menu_items')) if (u?.startsWith('/')) internos.add(u);
  for (const href of internos) exigir(enlaceDeEsteSitio(href, resultado.destinos) === href, `enlace interno que no existe aquí: ${href}`);
  for (const archivo of archivos) { // también en las páginas libres del archivo
    const bruto = readFileSync(archivo).toString('latin1');
    exigir(!HERMANOS.test(bruto) && !CLAVE.test(bruto), `${archivo}: quedan restos borrados dentro del archivo`);
  }

  const precios = new Set(datos.prepare('SELECT DISTINCT slug FROM hotmart_precio').all().map((r) => r.slug));
  const cifras = {
    'cursos publicados': publicados.length, 'cursos sin publicar': cursos.length - publicados.length, variantes: variantes.length,
    'con texto nuevo': publicados.filter((c) => textos.has(c.slug)).length, 'con noindex': sinIndice.size, 'con precio de Hotmart': publicados.filter((c) => precios.has(c.slug)).length,
    'guías publicadas': blog.filter((b) => b.status === 'published').length, 'guías en borrador': blog.filter((b) => b.status !== 'published').length,
    'temario por módulos': publicados.filter((c) => JSON.parse(c.curriculum).length > 1).length, 'temario en lista': publicados.filter((c) => JSON.parse(c.curriculum).length === 1).length, 'sin temario': publicados.filter((c) => !JSON.parse(c.curriculum).length).length,
    áreas: areas.size, países: n(cms, 'SELECT COUNT(*) n FROM ec_countries'), creadores: n(cms, 'SELECT COUNT(*) n FROM ec_creators'), páginas: n(cms, 'SELECT COUNT(*) n FROM ec_pages'),
    'valoraciones públicas': n(datos, 'SELECT COUNT(*) n FROM sably_public_review'), promociones: n(datos, 'SELECT COUNT(*) n FROM promocion'), 'enlaces a sably.co': enlacesSably,
  };
  return { fallos, cifras };
}
