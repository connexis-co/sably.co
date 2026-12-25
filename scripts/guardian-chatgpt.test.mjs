import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aNumero, enlaceCompra, extraer, rutaPropia } from './guardian/extraer.mjs';
import { aplicarEsperados, comparar, estable } from './guardian/comparar.mjs';
import { agrupar, elegir, registrar, sinMarca, turnos } from './guardian-chatgpt.mjs';
import { destinoLocal, enProduccion, separarVolcado, TABLAS_VACIAS } from './entorno-local.mjs';

const PAGAR = 'https://go.hotmart.com/W1F?ap=fb9a&amp;src=sably&amp;offDiscount=031016';
const ficha = (cambios = {}) => {
  const v = { title: 'Curso de Masajes en Colombia', h1: 'Curso de Masajes', canonica: 'https://sably.co/co/curso-de-masajes/', robots: 'index, follow',
    pagar: PAGAR, visible: '90.839', datos: 90839, parrafo: 'Aprende <b>técnicas</b> básicas.', pregunta: '¿Da certificado?', reloj: 'Quedan 9 d 10 h 9 d 10:14: 58 9 d 10 h', extra: '', ...cambios };
  return `<!doctype html><html><head><title>${v.title}</title><meta name="description" content="Curso &quot;online&quot;"><meta name="robots" content="${v.robots}">
<link rel="canonical" href="${v.canonica}"><link rel="alternate" hreflang="es-CO" href="${v.canonica}">
<script type="application/ld+json">{"@type":["Product","Course"],"url":"https://sably.co/co/curso-de-masajes/","offers":{"@type":"Offer","price":${v.datos},"priceCurrency":"COP"}}</script>
<script type="application/ld+json">{"@type":"FAQPage","mainEntity":[{"@type":"Question","name":"${v.pregunta}"}]}</script></head>
<body><header><a href="/co/">Inicio</a></header><main><h1>${v.h1}</h1><p>${v.parrafo}</p><p>${v.reloj}</p><p hidden>Oculto</p><style>p{}</style>
<p><span data-precio-fijo>$ ${v.visible}</span> <span class="v2-resumen-tachado">$ 181.679</span></p>${v.pagar ? `<a href="${v.pagar}" data-cta-position="panel">Inscribirme</a>` : ''}
<details><summary>${v.pregunta}</summary><p>Sí.</p></details>
<ul><li><a href="/co/curso-de-yoga/">Yoga</a><span>$ 50.000</span><s>$ 100.000</s></li></ul>${v.extra}</main><footer><p>Pie</p></footer></body></html>`;
};
const reg = (cambios) => ({ codigo: 200, xrobots: null, pagina: extraer(ficha(cambios)) });
const campos = (h, nivel = 'BLOQUEO') => h.filter((x) => x.nivel === nivel).map((x) => x.campo);

test('extrae identidad, texto visible, preguntas, precios y compra', () => {
  const p = extraer(ficha());
  assert.equal(p.title, 'Curso de Masajes en Colombia');
  assert.equal(p.descripcion, 'Curso "online"');
  assert.deepEqual(p.h1, ['Curso de Masajes']);
  assert.ok(p.bloques.includes('Aprende técnicas básicas.'));
  assert.ok(!p.bloques.some((b) => /Oculto|Pie|Inicio|p\{\}/.test(b)));
  assert.deepEqual(p.preguntas, ['¿Da certificado?']);
  assert.deepEqual(p.precioFicha, [90839]);
  assert.deepEqual(p.precioTarjeta, { '/co/curso-de-yoga/': [50000] });
  assert.deepEqual(p.compra, [{ posicion: 'panel', url: 'go.hotmart.com/W1F?ap=fb9a&offDiscount=031016&src=sably' }]);
});

test('lee importes de los ocho mercados', () => {
  assert.deepEqual(['$ 90.839', 'US$ 25,50', '1.234,5 €', 'S/ 89.90', '$ 1,250.00'].map(aNumero), [90839, 25.5, 1234.5, 89.9, 1250]);
});

test('una página igual no da hallazgos y el reloj no cuenta', () => {
  assert.deepEqual(comparar(reg(), reg()), []);
  assert.deepEqual(comparar(reg(), reg({ reloj: 'Quedan 8 d 3 h 8 d 03:59: 01 8 d 3 h' })), []);
  assert.equal(estable('09 días 10 horas 21 min 06 seg'), estable('08 días 01 horas 02 min 59 seg'));
  assert.equal(estable('Termina en 09 días 10 horas 21 min 05 seg'), estable('Termina en 05 horas 21 min 05 seg'));
  assert.notEqual(estable('Duración: 2 h 30 min'), estable('Duración: 3 h 10 min'));
  assert.notEqual(estable('Garantía de 7 días'), estable('Garantía de 15 días'));
});

for (const [caso, cambios, campo] of [
  ['title', { title: 'Otro' }, 'title'], ['H1', { h1: 'Otro' }, 'h1'], ['robots', { robots: 'noindex' }, 'robots'],
  ['cupón del enlace', { pagar: PAGAR.replace('031016', '010775') }, 'compra'], ['ap perdido', { pagar: PAGAR.replace('ap=fb9a&amp;', '') }, 'compra'],
  ['botón retirado', { pagar: '' }, 'compra'], ['texto borrado', { parrafo: '' }, 'texto'],
  ['precio de datos distinto del visible', { datos: 163800 }, 'precio-datos'], ['pregunta cambiada', { pregunta: '¿Cuánto dura?' }, 'pregunta'],
]) test(`bloquea: ${caso}`, () => assert.ok(campos(comparar(reg(), reg(cambios))).includes(campo)));

test('bloquea canónica y hreflang a la vez', () => {
  const c = campos(comparar(reg(), reg({ canonica: 'https://sably.co/co/curso-de-masaje/' })));
  assert.ok(c.includes('canonica') && c.includes('hreflang'));
});

test('bloquea código, destino de una 301 y noindex por cabecera', () => {
  assert.deepEqual(campos(comparar(reg(), { codigo: 404 })), ['codigo']);
  assert.deepEqual(campos(comparar({ codigo: 301, destino: '/co/a/' }, { codigo: 301, destino: '/co/b/' })), ['redireccion']);
  assert.deepEqual(campos(comparar(reg(), { ...reg(), xrobots: 'noindex, follow' })), ['robots']);
});

test('lo añadido y lo reordenado avisa sin bloquear', () => {
  const h = comparar(reg(), reg({ extra: '<section><h2>Medios de pago</h2><p>Nequi y PSE</p></section>' }));
  assert.deepEqual(campos(h), []);
  assert.ok(campos(h, 'AVISO').includes('texto-nuevo'));
  assert.deepEqual(campos(comparar(reg(), reg({ parrafo: 'Aprende técnicas básicas. Y avanzadas.' }))), []);
});

test('un precio que cambia en los dos sitios avisa; el que ya estaba mal no bloquea', () => {
  const h = comparar(reg(), reg({ visible: '136.259', datos: 136259 }));
  assert.deepEqual(campos(h), []);
  assert.ok(campos(h, 'AVISO').includes('precio'));
  assert.deepEqual(campos(comparar(reg({ datos: 1 }), reg({ datos: 1 }))), []);
  assert.deepEqual(campos(comparar(reg({ datos: 1 }), reg({ datos: 1 })), 'PREVIO'), ['precio-datos']);
});

test('el redondeo del precio visible no es una diferencia', () => {
  assert.deepEqual(comparar(reg({ visible: '31.517', datos: 31517 }), reg({ visible: '31.517', datos: 31516.56 })), []);
  assert.ok(campos(comparar(reg({ visible: '31.517', datos: 31517 }), reg({ visible: '31.517', datos: 31520 }))).includes('precio-datos'));
});

test('los cambios esperados dejan de bloquear solo donde se dijo, y se avisa del que no salió', () => {
  const r = [{ ruta: '/co/curso-de-soldadura/', hallazgos: comparar(reg(), reg({ pagar: '' })) }, { ruta: '/co/curso-de-masajes/', hallazgos: comparar(reg(), reg({ pagar: '' })) }];
  const usos = aplicarEsperados(r, [
    { urls: 'curso-de-soldadura', campo: 'compra', motivo: 'Soldadura sin botón' }, { urls: 'curso-de-soldadura', campo: 'texto', detalle: 'Inscribirme', motivo: 'Soldadura sin rótulo' },
    { urls: 'peluqueria', campo: 'texto', motivo: 'Cuotas' }]);
  assert.deepEqual(campos(r[0].hallazgos), []);
  assert.ok(campos(r[1].hallazgos).includes('compra'));
  assert.deepEqual(usos.map((u) => u.veces > 0), [true, true, false]);
  assert.throws(() => aplicarEsperados(r, [{ urls: 'x', campo: 'texto' }]), /motivo/);
});

test('enlaces: solo cuentan los de pago y las rutas propias se comparan sin dominio', () => {
  assert.equal(enlaceCompra('https://help.hotmart.com/es/article/1'), null);
  assert.equal(enlaceCompra('https://hotm.io/abc'), 'hotm.io/abc');
  assert.equal(rutaPropia('http://localhost:4400/co/x/#ciudad=bogota'), '/co/x/#ciudad=bogota');
  assert.equal(rutaPropia('https://hotmart.com/x'), null);
});

test('registra 301 y archivos literales', () => {
  const cab = (o) => new Headers(o);
  assert.equal(registrar({ codigo: 301, cabeceras: cab({ location: 'https://sably.co/co/' }), cuerpo: '' }).destino, '/co/');
  assert.equal(registrar({ codigo: 200, cabeceras: cab({ 'content-type': 'text/plain' }), cuerpo: 'User-agent: *\n' }).literal, 'User-agent: *');
});

test('--sin-cache: la marca propia no cuenta como cambio', () => {
  assert.equal(registrar({ codigo: 301, cabeceras: new Headers({ location: 'https://sably.co/co/curso-de-unas/?guardian=mx1#ciudad=cali' }), cuerpo: '' }).destino, '/co/curso-de-unas/#ciudad=cali');
  assert.equal(sinMarca('/mx/a/?guardian=mx1#compra'), '/mx/a/#compra');
  assert.equal(sinMarca('/a/?guardian=mx1&amp;b=2'), '/a/?b=2');
  assert.equal(sinMarca('/a/?b=2&guardian=mx1'), '/a/?b=2');
});

test('respeta el ritmo y elige la muestra por orden', async () => {
  const esperas = [];
  const turno = turnos(500, () => 0, async (ms) => { esperas.push(ms); });
  for (let i = 0; i < 3; i++) await turno();
  assert.deepEqual(esperas, [500, 1000]);
  const foto = { orden: ['/b/', '/a/'], urls: { '/a/': 1, '/b/': 1, '/c/': 1 } };
  assert.deepEqual(elegir(foto, { muestra: 1 }), ['/b/']);
  assert.deepEqual(elegir(foto, { completo: true }), ['/b/', '/a/', '/c/']);
  assert.deepEqual(elegir(foto, { filtro: '/c' }), ['/c/']);
  assert.deepEqual(elegir(foto, { filtro: '.*' }), []); // es texto, no una expresión regular
  assert.equal(agrupar([{ ruta: '/a/', hallazgos: [{ nivel: 'BLOQUEO', campo: 't', detalle: 'x' }] }, { ruta: '/b/', hallazgos: [{ nivel: 'BLOQUEO', campo: 't', detalle: 'x' }] }], 'BLOQUEO')[0].rutas.length, 2);
});

test('entorno local: lo que falta se pide siempre a sably.co', () => {
  assert.equal(enProduccion('/narraciones/a.mp3?v=1'), 'https://sably.co/narraciones/a.mp3?v=1');
  for (const r of ['//otro.com/a', '@otro.com/a', '.otro.com/a']) assert.equal(new URL(enProduccion(r)).host, 'sably.co');
});

test('entorno local: volcado completo, tablas de personas vacías y redirecciones a local', () => {
  assert.throws(() => separarVolcado('-- base: emdash.db\nBEGIN;'), /incompleto/);
  for (const t of ['lead', 'accounts', 'hotmart_eventos', 'comment']) assert.ok(TABLAS_VACIAS['sably.db'].includes(t));
  assert.equal(destinoLocal('https://sably.co/co/', 4400), 'http://localhost:4400/co/');
  assert.equal(destinoLocal('https://go.hotmart.com/x', 4400), 'https://go.hotmart.com/x');
});
