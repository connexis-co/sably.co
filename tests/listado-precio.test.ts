/**
 * El JSON-LD de los listados publica el mismo precio que la ficha.
 *
 * 22-dic-2026: 636 de 848 importes de las categorías no coincidían con su ficha
 * (163.800 COP frente a 90.839; USD donde se cobra en MXN, EUR o PEN) y ChatGPT
 * repetía ese precio. Aquí se ejecutan `cargarFicha` y `cursosParaListado` de
 * verdad para todos los cursos del seed en los ocho países.
 */
import assert from 'node:assert/strict';
import { after, before, mock, test } from 'node:test';
import { prepararEntorno } from './fixtures/entorno-publico';
import type { SqliteD1Database } from '../src/lib/node/d1-sqlite';
import type { Country } from '../src/lib/countries';
import type { Course } from '../src/lib/emdash-content';

type Seo = typeof import('../src/lib/seo');
interface Oferta { price: number; priceCurrency: string; priceValidUntil?: string; url: string; availability: string }
interface Nodo { '@type': string | string[]; url: string; offers?: Oferta }

const bogota = (iso: string) => Date.parse(`${iso}-05:00`);
const MONEDA: Record<string, string> = { co: 'COP', mx: 'MXN', pe: 'PEN', ec: 'USD', cl: 'CLP', ar: 'ARS', es: 'EUR', us: 'USD' };

let db: SqliteD1Database;
let seo: Seo;
let cargarFicha: typeof import('../src/lib/ficha').cargarFicha;
let respuestaDeCategoria: typeof import('../src/lib/respuesta-categoria').respuestaDeCategoria;
let quotable: typeof import('../src/lib/checkout-price').quotable;
let cms: Awaited<ReturnType<typeof import('../src/lib/emdash-content').getContentRepository>>;
let cursos: Course[];
let paises: Country[];
const fetchReal = globalThis.fetch;

function promo(id: string, desde: string, hasta: string | null, extra: { pct?: number; cupon?: string } = {}) {
  db.database.prepare('INSERT INTO promocion (id,nombre,activa,pct,cupon,titular,proveedores,incluir,excluir,paises,desde,hasta,prioridad,url_key,tema,etiqueta,actualizado,por) VALUES (?,?,1,?,?,?,?,?,?,?,?,?,?,?,?,?,1,?)')
    .run(id, id, extra.pct ?? 50, extra.cupon ?? '031016', id, '["masterclasses"]', '[]', '[]', '[]', bogota(desde) / 1000, hasta && bogota(hasta) / 1000, 70, '', 'navidad', id, 'prueba');
}
/** El calendario real del panel desde el 22-dic-2026: la navideña empalma con la de año nuevo, mismo 50 %. */
function calendarioReal() {
  db.database.exec('DELETE FROM promocion');
  promo('promo-navidena-2026', '2026-11-30T23:59:59', '2026-12-31T23:59:59');
  promo('ano-nuevo-2027', '2026-12-31T23:59:59', '2027-01-31T23:59:59');
}
const reloj = (iso: string) => { mock.timers.reset(); mock.timers.enable({ apis: ['Date'], now: bogota(iso) }); };
const ctx = () => ({ url: new URL('https://sably.co/'), locals: {} as App.Locals });

async function ofertaDeFicha(curso: Course, pais: Country): Promise<Oferta | null> {
  const content = await cms.resolveCourseContent(curso.id, pais.code);
  const { schemas } = await cargarFicha({ content: content!, country: pais }, { ...ctx(), headers: new Headers() });
  const nodo = (schemas as unknown as Nodo[]).find((s) => [s['@type']].flat().includes('Course'))!;
  return nodo.offers ?? null;
}
async function listado(pais: Country, lista = cursos) {
  const r = await seo.cursosParaListado(lista, pais, ctx());
  const schema = JSON.parse(JSON.stringify(seo.courseListSchema(r.entradas))) as { '@type': string; numberOfItems: number; itemListElement: { position: number; item: Nodo & { name: string; description: string } }[] };
  return { ...r, schema };
}
const pais = (codigo: string) => paises.find((p) => p.code === codigo)!;
const curso = (id: string) => cursos.find((c) => c.id === id)!;

before(async () => {
  globalThis.fetch = (async () => { throw new TypeError('sin red en las pruebas'); }) as typeof fetch;
  mock.method(console, 'warn', () => {});
  const entorno = await prepararEntorno();
  db = entorno.db;
  db.database.exec(entorno.migracion('0005_hotmart_live.sql'));
  db.database.exec(`CREATE TABLE promocion (id TEXT PRIMARY KEY,nombre TEXT,activa INTEGER,pct INTEGER,cupon TEXT,titular TEXT,proveedores TEXT,incluir TEXT,excluir TEXT,paises TEXT,desde INTEGER,hasta INTEGER,prioridad INTEGER,url_key TEXT,tema TEXT,etiqueta TEXT,actualizado INTEGER,por TEXT)`);
  const { SQL_TABLA_COTIZACION } = await import('../src/lib/cotizaciones-guardadas');
  db.database.exec(SQL_TABLA_COTIZACION);
  calendarioReal();

  seo = await import('../src/lib/seo');
  ({ cargarFicha } = await import('../src/lib/ficha'));
  ({ respuestaDeCategoria } = await import('../src/lib/respuesta-categoria'));
  cms = await (await import('../src/lib/emdash-content')).getContentRepository();
  cursos = await cms.getCourses();
  paises = await cms.getCountries();
  const { aceptaCupon } = await import('../src/lib/proveedores');
  ({ quotable } = await import('../src/lib/checkout-price'));

  /* Captura vieja (la que publicaban los listados) y cotización guardada, distinta por curso y país. */
  const captura = db.database.prepare('INSERT INTO hotmart_precio (slug,moneda,monto) VALUES (?,?,?)');
  const cotizacion = db.database.prepare('INSERT INTO hotmart_cotizacion VALUES (?,?,?,?,?,?,?)');
  // Leída hace minutos: así las tarjetas no ponen en cola cientos de relecturas de fondo.
  const leida = bogota('2026-12-22T09:00:00');
  cursos.forEach((c, i) => {
    captura.run(c.id, 'COP', 163800);
    captura.run(c.id, 'USD', 49.99);
    paises.forEach((p, j) => {
      if (!quotable(c.id, c.data.hotmartUrl, p.code)) return;
      const base = 1000 + i * 10 + j + (MONEDA[p.code] === 'COP' ? 0 : 0.32);
      cotizacion.run(c.id, p.code.toUpperCase(), '', MONEDA[p.code]!, base, null, leida);
      if (aceptaCupon(c.data.proveedor)) cotizacion.run(c.id, p.code.toUpperCase(), '031016', MONEDA[p.code]!, base, Math.floor(base * 50) / 100, leida);
    });
  });
});
after(() => { mock.timers.reset(); globalThis.fetch = fetchReal; });

test('todos los cursos en los ocho países: el listado declara el precio y la moneda de la ficha', async () => {
  reloj('2026-12-22T09:05:00');
  assert.equal(paises.length, 8);
  let comparados = 0, rebajados = 0, sinOferta = 0;
  for (const p of paises) {
    const { schema } = await listado(p);
    for (const [i, c] of cursos.entries()) {
      const ficha = await ofertaDeFicha(c, p), item = schema.itemListElement[i]!.item;
      const donde = `${p.code}/${c.id}`;
      assert.equal(item.url, `https://sably.co/${p.code}/${c.id}/`);
      assert.deepEqual(item.offers && [item.offers.price, item.offers.priceCurrency, item.offers.url, item.offers.availability],
        ficha ? [ficha.price, ficha.priceCurrency, ficha.url, ficha.availability] : undefined, donde);
      if (!ficha) { sinOferta++; continue; }
      comparados++;
      if (quotable(c.id, c.data.hotmartUrl, p.code)) assert.notEqual(item.offers!.price, 163800, donde);
      if (item.offers!.priceValidUntil) rebajados++;
    }
  }
  assert.ok(comparados >= 700, `solo ${comparados} comparados`);
  assert.ok(rebajados >= 600, `solo ${rebajados} con cupón`);
  assert.equal(comparados + sinOferta, cursos.length * 8);
});

test('la fecha del precio es el final del tramo empalmado, no el de la campaña de hoy', async () => {
  const c = curso('curso-de-unas-acrilicas');
  const fecha = async () => (await listado(pais('co'), [c])).schema.itemListElement[0]!.item.offers!.priceValidUntil;
  reloj('2026-12-22T09:05:00');
  assert.equal(await fecha(), '2027-01-31');
  // Otro porcentaje después: el precio de hoy acaba con la campaña de hoy.
  db.database.exec("UPDATE promocion SET pct=25, cupon='010775' WHERE id='ano-nuevo-2027'");
  assert.equal(await fecha(), '2026-12-31');
  // Con un hueco de un minuto entre las dos, también.
  calendarioReal();
  db.database.exec("UPDATE promocion SET desde=desde+60 WHERE id='ano-nuevo-2027'");
  assert.equal(await fecha(), '2026-12-31');
  // Tramo sin cierre: no se inventa una fecha.
  calendarioReal();
  db.database.exec("UPDATE promocion SET hasta=NULL WHERE id='ano-nuevo-2027'");
  assert.equal(await fecha(), undefined);
  calendarioReal();
});

test('1 de enero: ficha y listado emiten el mismo precio con cupón hasta el 31-ene; en febrero, el de lista sin fecha', async () => {
  const c = curso('curso-de-unas-acrilicas'), co = pais('co');
  for (const cuando of ['2026-12-31T23:59:59', '2027-01-01T00:00:00', '2027-01-01T09:00:00']) {
    reloj(cuando);
    const ficha = (await ofertaDeFicha(c, co))!, item = (await listado(co, [c])).schema.itemListElement[0]!.item.offers!;
    assert.equal(ficha.priceValidUntil, '2027-01-31', cuando);
    assert.deepEqual([item.price, item.priceValidUntil], [ficha.price, '2027-01-31'], cuando);
  }
  const conCupon = (await ofertaDeFicha(c, co))!.price;
  reloj('2027-02-01T09:00:00');
  const ficha = (await ofertaDeFicha(c, co))!, item = (await listado(co, [c])).schema.itemListElement[0]!.item.offers!;
  assert.equal(ficha.priceValidUntil, undefined);
  assert.equal('priceValidUntil' in item, false);
  assert.equal(item.price, ficha.price);
  assert.ok(item.price > conCupon);
});

test('sin checkout o sin cotización no se declara oferta ni se cae a la captura vieja', async () => {
  reloj('2026-12-22T09:05:00');
  const c = curso('curso-de-unas-acrilicas'), co = pais('co');
  const pendiente = { ...c, data: { ...c.data, hotmartUrl: 'PENDIENTE' } } as Course;
  const cerrado = await listado(co, [pendiente]);
  assert.equal(cerrado.schema.itemListElement[0]!.item.offers, undefined);
  assert.equal(cerrado.enVenta.size, 0);
  const filas = db.database.prepare("SELECT * FROM hotmart_cotizacion WHERE slug='curso-de-barberia-infantil' AND mercado='CO'").all();
  db.database.exec("DELETE FROM hotmart_cotizacion WHERE slug='curso-de-barberia-infantil' AND mercado='CO'");
  reloj('2026-12-22T09:10:00');
  const r = await listado(co, [curso('curso-de-barberia-infantil')]);
  assert.equal(filas.length, 2);
  assert.equal(r.schema.itemListElement[0]!.item.offers, undefined);
  assert.ok(r.freshUntil! <= Date.now() + 120_000, 'la página vuelve pronto con la cotización');
});

test('respuesta y tabla: mismos importes que el JSON-LD y entre países solo cambian nombre, precio y moneda', async () => {
  reloj('2026-12-22T09:15:00');
  const area = (await cms.getCategory('belleza-online'))!;
  const delArea = cursos.filter((c) => c.data.category === area.slug && c.id !== 'curso-de-barberia-infantil');
  const plantillas = new Set<string>();
  for (const p of paises) {
    const { precios, enVenta, schema } = await listado(p, delArea);
    const r = respuestaDeCategoria({ area: 'Belleza', pais: p, cursos: delArea.filter((c) => enVenta.has(c.id)), subcategorias: area.subcategories, precios })!;
    for (const fila of r.filas) {
      const item = schema.itemListElement.find((x) => x.item.url === `https://sably.co${fila.href}`)!.item;
      assert.equal(fila.precio?.hoy, item.offers?.price, `${p.code}/${fila.id}`);
      assert.equal(fila.descripcion, item.description);
    }
    assert.equal(r.filas.length, delArea.filter((c) => !/PENDIENTE/i.test(c.data.hotmartUrl)).length);
    const minimo = Math.min(...r.filas.flatMap((f) => (f.precio ? [f.precio.hoy] : [])));
    const { importe } = await import('../src/lib/presentacion-v2');
    assert.ok(r.respuesta.includes(`desde ${importe(minimo, MONEDA[p.code]!, p.hreflang).texto} con el cupón 031016`), r.respuesta);
    plantillas.add(r.respuesta.replaceAll(p.name, '{país}').replace(/(desde|cuesta) [^a-z{]*?[\d.,]+[^a-z{]*? ?[A-Z]{3}\b/g, '$1 {precio}'));
  }
  assert.equal(plantillas.size, 1, [...plantillas].join('\n'));
});

test('respuesta sin campaña, con un solo curso y sin cursos abiertos', async () => {
  const c = curso('curso-de-unas-acrilicas'), p = pais('co');
  const base = { area: 'Idiomas', pais: p, subcategorias: [] };
  const normal = { hoy: 181679, normal: null, moneda: 'COP', cupon: null, ahorro: null };
  const uno = respuestaDeCategoria({ ...base, cursos: [c], precios: new Map([[c.id, normal]]) })!;
  assert.equal(uno.respuesta.replaceAll('\u00a0', ' '), `En Sably hay un curso de idiomas online que puedes tomar desde Colombia: ${c.data.title}. Hoy cuesta $ 181.679 COP. Las clases son en video, las ves a tu ritmo y el acceso es de por vida. Al terminar, Hotmart emite un certificado digital de finalización.`);
  assert.deepEqual(uno.cupones, []);
  const compuesta = respuestaDeCategoria({ ...base, area: 'Moda y Confección', cursos: [c], precios: new Map() })!;
  assert.equal(compuesta.pregunta, '¿Dónde hacer cursos de moda y confección online en Colombia?');
  const sinPrecio = respuestaDeCategoria({ ...base, cursos: [c], precios: new Map() })!;
  assert.doesNotMatch(sinPrecio.respuesta, /cuesta|precio|COP/);
  assert.equal(respuestaDeCategoria({ ...base, cursos: [], precios: new Map() }), null);
});
