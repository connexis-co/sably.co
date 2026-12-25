/** node --test scripts/academy/  ·  las pruebas con base usan la copia limpia de ~/.cache/sably-local, si está. */
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { CERTIFICADO, adaptarValor, enlaceDeEsteSitio, idDe, leerGuia, leerTextos, markdownAPortableText, nombreDeCurso, problemasDeTexto, sinPais, textoDe } from './contenido.mjs';
import { preparar } from './preparar-base.mjs';

const destinos = { cursos: new Set(['curso-de-fondant']), categorias: new Set(['oficios']), guias: new Set(['tazas-a-gramos']), paginas: new Set(['/contacto/', '/legal/terminos/']) };
const relleno = (n) => Array.from({ length: n }, (_, i) => `frase inventada número ${i} para la muestra`).join('. ');
const muestra = (slug = 'curso-de-fondant') => ({
  slug, title: 'Curso de fondant: cubre y decora tortas en casa', meta_description: `Texto de muestra que solo existe en las pruebas de este guion. ${relleno(2)}`.slice(0, 150),
  h1: 'Muestra: aprende a trabajar el fondant', subtitulo: `Subtítulo de muestra para las pruebas del guion. ${relleno(2)}`.slice(0, 150),
  descripcion_corta: 'Descripción corta de muestra que no aparece en ninguna ficha de verdad.', aprenderas: ['Amasar muestra uno', 'Estirar muestra dos', 'Cubrir muestra tres'],
  para_quien: ['Quien prueba guiones', 'No es para quien busca un texto real'], requisitos: ['Un rodillo de muestra'],
  cuerpo_md: `Primer párrafo con **negrita**.\n\n## Apartado de muestra\n\n- uno\n- dos\n\n${relleno(60)}`,
  faqs: [1, 2, 3].map((i) => ({ q: `¿Pregunta de muestra ${i}?`, a: `Respuesta de muestra ${i}.` })), principal: 'curso de fondant', secundarias: ['fondant para tortas'], fuentes: [], pendientes: [],
});

test('el markdown conserva tablas, listas, cursivas, párrafos partidos y enlaces con paréntesis', () => {
  const b = markdownAPortableText('# T\n\nUna línea\nque sigue, *cursiva* y **negra**.\n\n| De \\ a | **15 cm** |\n|---|---|\n| [Libra](https://es.wikipedia.org/wiki/Libra_(unidad)) | 1,00 |\n\n1. a\n2. b\n   sigue\n\n<!-- nota -->');
  assert.deepEqual(b.map((x) => x._type + (x.style ?? '') + (x.listItem ?? '')), ['blockh1', 'blocknormal', 'table', 'blocknormalnumber', 'blocknormalnumber']);
  assert.equal(textoDe([b[1]]), 'Una línea que sigue, cursiva y negra.');
  assert.deepEqual(b[1].children.map((s) => s.marks.join()), ['', 'em', '', 'strong', '']);
  const [cabecera, fila] = b[2].rows;
  assert.ok(b[2].hasHeaderRow && cabecera.cells.every((c) => c.isHeader));
  assert.equal(cabecera.cells[0].content[0].text, 'De \\ a');
  assert.equal(fila.cells[0].markDefs[0].href, 'https://es.wikipedia.org/wiki/Libra_(unidad)');
  assert.deepEqual(fila.cells[0].content[0].marks, [fila.cells[0].markDefs[0]._key]);
  assert.equal(textoDe([b[4]]), 'b sigue');
  assert.throws(() => markdownAPortableText('| a | b |\n|---|---|\n| 1 |'), /distinto ancho/);
});

test('los enlaces pierden dominio y país, y se quitan si aquí no existen', () => {
  const e = (h) => enlaceDeEsteSitio(h, destinos);
  assert.equal(e('/co/curso-de-fondant/'), '/curso-de-fondant/');
  assert.equal(e('https://sably.co/mx/cursos/oficios/?a=1'), '/cursos/oficios/?a=1');
  assert.equal(e('/blog/tazas-a-gramos/'), '/blog/tazas-a-gramos/');
  assert.equal(e('https://wilton.com/x/'), 'https://wilton.com/x/');
  for (const fuera of ['/co/bogota/curso-de-fondant/', '/homologaciones/', '/co/curso-de-resina-epoxica/', '/blog/otra/', 'https://academiadebelleza.edu.co']) assert.equal(e(fuera), null, fuera);
  const [bloque] = adaptarValor(markdownAPortableText('Ve a [Bogotá](/co/bogota/) y [fondant](/co/curso-de-fondant/) en sably.co o contacto@sably.co'), destinos);
  assert.equal(textoDe([bloque]), 'Ve a Bogotá y fondant en sably.academy o contacto@sably.co');
  assert.equal(bloque.markDefs.length, 1);
  assert.deepEqual(bloque.children.flatMap((s) => s.marks), [bloque.markDefs[0]._key]);
  assert.equal(adaptarValor('https://cdn.sably.co/a.jpg', destinos), 'https://cdn.sably.co/a.jpg');
});

test('una guía saca el H1 y las preguntas del cuerpo, y un hueco la deja en borrador', () => {
  const cuerpo = '# Título visible\n\nHola.\n\n## Preguntas frecuentes\n\n**¿Una?** Sí, [mira](/blog/x/).\n\n**¿Dos?** No.\n\n## Fuentes\n- [F](https://f.org/)';
  const g = leerGuia(`---\nurl: /blog/mi-guia/\ntitulo: "Pestaña"\ndescripcion: "D"\nconsulta: a · b\nfaqs:\n  - q: "¿Una?"\n    a: "Sí, mira."\n---\n${cuerpo}`);
  assert.deepEqual([g.slug, g.h1, g.titulo, g.palabras, g.faqs.length, g.hueco], ['mi-guia', 'Título visible', 'Pestaña', ['a', 'b'], 1, undefined]);
  assert.equal(textoDe(g.cuerpo), 'Hola.\nFuentes\nF');
  const sinCabecera = leerGuia(`---\nurl: /blog/mi-guia/\ntitulo: T\ndescripcion: D\n---\n${cuerpo}`);
  assert.deepEqual(sinCabecera.faqs, [{ q: '¿Una?', a: 'Sí, mira.' }, { q: '¿Dos?', a: 'No.' }]);
  assert.match(leerGuia(`---\nurl: /blog/g/\ntitulo: T\ndescripcion: D\n---\n# T\n[PENDIENTE: fuente].`).hueco, /PENDIENTE/);
});

test('los textos de curso se validan y el nombre sale del slug con sus tildes', () => {
  assert.deepEqual(problemasDeTexto(muestra(), 'curso-de-fondant'), []);
  assert.match(problemasDeTexto({ ...muestra(), cuerpo_md: 'corto' }, 'curso-de-fondant').join(), /muy corto/);
  assert.match(problemasDeTexto({ ...muestra(), h1: 'Lo mismo que en sably.co' }, 'curso-de-fondant').join(), /otro sitio/);
  assert.equal(nombreDeCurso({ ...muestra('curso-de-unas-acrilicas'), principal: 'uñas acrílicas' }), 'Curso de uñas acrílicas');
  assert.equal(nombreDeCurso({ ...muestra('curso-de-excel') }), 'Curso de Excel');
  assert.equal(sinPais('Pagas 125 soles con Yape', CERTIFICADO), CERTIFICADO);
  assert.equal(sinPais('Tienes 7 días.', 'x'), 'Tienes 7 días.');
  assert.match(idDe('a'), /^01[0-9A-HJKMNP-TV-Z]{24}$/);
});

const origen = process.env.SABLY_LOCAL_CACHE || join(homedir(), '.cache/sably-local');
test('la base sale limpia, con una variante por curso, y repetirla da lo mismo', { skip: !existsSync(join(origen, 'emdash.db')) && 'sin copia local' }, (t) => {
  const raiz = mkdtempSync(join(tmpdir(), 'academy-'));
  t.after(() => rmSync(raiz, { recursive: true, force: true }));
  const [textos, guias] = ['textos', 'guias'].map((n) => { mkdirSync(join(raiz, n)); return join(raiz, n); });
  writeFileSync(join(textos, 'curso-de-fondant.json'), JSON.stringify(muestra()));
  writeFileSync(join(guias, 'a.md'), '---\nurl: /blog/muestra/\ntitulo: T\ndescripcion: D\n---\n# Guía\n\nVe el [curso](/curso-de-fondant/).\n');
  writeFileSync(join(guias, 'b.md'), '---\nurl: /blog/pendiente/\ntitulo: T2\ndescripcion: D\n---\n# Guía 2\n\n[PENDIENTE: algo]\n');
  writeFileSync(join(raiz, 'temarios.json'), JSON.stringify({ 'curso-de-fondant': 'sin respaldo' }));
  const opciones = { origen, textos, guias, temarios: join(raiz, 'temarios.json'), generales: join(raiz, 'no-hay.json'), salida: join(raiz, 'base'), fecha: '2026-12-24T12:00:00Z' };
  const resumen = preparar(opciones);
  assert.equal(resumen.variantes, resumen['cursos publicados']);
  assert.equal(resumen['con texto nuevo'], 1);
  assert.equal(resumen['con noindex'], resumen['cursos publicados'] - 1);
  assert.equal(resumen['sin temario'], 1);
  assert.deepEqual([resumen['guías publicadas'], resumen['guías en borrador']], [1, 1]);
  const volcar = () => {
    const db = new DatabaseSync(join(raiz, 'base/emdash.db'), { readOnly: true });
    const v = ['ec_courses', 'ec_course_locales', 'ec_blog', 'ec_pages', 'revisions', '_emdash_seo'].map((n) => JSON.stringify(db.prepare(`SELECT * FROM ${n} ORDER BY 1,2`).all()));
    const curso = db.prepare("SELECT c.title, v.h1, v.descripcion, c.status FROM ec_courses c JOIN ec_course_locales v ON v.course_slug=c.slug WHERE c.slug='curso-de-fondant'").all();
    db.close();
    return { v, curso: curso.map((x) => ({ ...x })) };
  };
  const primera = volcar();
  assert.deepEqual(primera.curso, [{ title: 'Curso de fondant', h1: muestra().h1, descripcion: null, status: 'published' }]);
  preparar(opciones);
  assert.deepEqual(volcar().v, primera.v);
  assert.ok(readFileSync(join(raiz, 'base/medios-necesarios.txt'), 'utf8').trim().split('\n').length > 100);
  assert.throws(() => preparar({ ...opciones, temarios: join(raiz, 'no-hay.json') }), /temarios sin respaldo/);
  assert.throws(() => preparar({ ...opciones, exigirTextos: true }), /falta su texto nuevo/);
  assert.deepEqual(volcar().v, primera.v, 'un fallo no pisa la base buena');
  writeFileSync(join(textos, 'curso-de-excel.json'), '{');
  assert.throws(() => preparar(opciones), /curso-de-excel\.json/);
  assert.equal(leerTextos(textos).textos.size, 1);
});
