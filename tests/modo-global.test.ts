/** Modo global (sably.academy): rutas, país de la visita y copias por país. La constante de compilación se enciende aquí. */
import assert from 'node:assert/strict';
import test from 'node:test';

(globalThis as Record<string, unknown>).__SABLY_GLOBAL__ = true;
const sitio = await import('../src/lib/modo-sitio');
const visita = await import('../src/lib/pais-visita');
const { resolverRutaGlobal } = await import('../src/lib/rutas-globales');
const entrega = await import('../src/lib/public-delivery');
const { createNodeRequestHandler } = await import('../src/lib/node/request-handler');
const { default: proveedorDeCache } = await import('../src/lib/node/cache-provider');
const { buildHotmartUrl } = await import('../src/lib/hotmart');
const { enlaceDeCompra } = await import('../src/lib/enlace-compra');
const { urlsAlPublicar, esProduccion } = await import('../src/lib/indexnow');
const { marketMenuUrl, safeEditorialUrl } = await import('../src/lib/sably-theme');

const peticion = (ruta: string, cabeceras: Record<string, string> = {}) => new Request(`https://sably.academy${ruta}`, { headers: cabeceras });

test('las rutas del sitio global no llevan país', () => {
  assert.equal(sitio.MODO_GLOBAL, true);
  assert.equal(`${sitio.basePais('mx')}/cursos/`, '/cursos/');
  assert.equal(sitio.rutaPais('co'), '/');
  assert.equal(sitio.rutaPais('ar', '/curso-de-dj/'), '/curso-de-dj/');
  assert.equal(sitio.rutaVisible('/mx/cursos/oficios/'), '/cursos/oficios/');
  assert.equal(sitio.rutaVisible('/mx/'), '/');
  assert.equal(sitio.rutaVisible('/cocina/'), '/cocina/', 'solo quita un tramo que sea exactamente un país');
  assert.equal(sitio.urlVisible(new URL('https://sably.academy/es/curso-de-dj/?promo=x')).href, 'https://sably.academy/curso-de-dj/?promo=x');
});

test('los enlaces guardados en el CMS se llevan a la ruta de este sitio', () => {
  for (const [antes, despues] of [
    ['/co/cursos/', '/cursos/'], ['/co/', '/'], ['https://sably.co/mx/curso-de-dj/?a=1#compra', '/curso-de-dj/?a=1#compra'],
    ['/co/bogota/curso-de-dj/', '/curso-de-dj/'], ['/blog/una-guia/', '/blog/una-guia/'], ['#compra', '#compra'], ['mailto:a@b.co', 'mailto:a@b.co'],
    ['https://es.wikipedia.org/wiki/Pan', 'https://es.wikipedia.org/wiki/Pan'],
    ['/homologaciones/', null], ['https://sably.co/videos/curso-de-dj/', null], ['/mi-cuenta/', null],
    ['https://academiadebelleza.edu.co/x', null], ['https://cursodeglobosonline.com', null],
  ] as const) assert.equal(sitio.enlaceDelSitio(antes), despues, antes);
  assert.equal(marketMenuUrl('/co/cursos/', 'mx'), '/cursos/');
  assert.equal(marketMenuUrl('/homologaciones/', 'co'), null);
  assert.equal(safeEditorialUrl('javascript:alert(1)'), null);
});

test('cada ruta pública se resuelve por dentro con el país de la visita, y /co/… no existe', () => {
  for (const [ruta, destino] of [['/', '/mx/'], ['/cursos/', '/mx/cursos/'], ['/cursos/oficios/', '/mx/cursos/oficios/'], ['/curso-de-dj/', '/mx/curso-de-dj/'], ['/creadores/una-escuela/', '/mx/creadores/una-escuela/']] as const) {
    assert.deepEqual(resolverRutaGlobal(ruta, 'mx'), { tipo: 'pais', destino }, ruta);
  }
  for (const ruta of ['/blog/', '/blog/guia/', '/nosotros/', '/contacto/', '/legal/reembolsos/', '/sitemap/', '/sitemaps/sitemap-pages.xml', '/robots.txt', '/llms.txt', '/_astro/a.js', '/_emdash/admin/', '/api/v1/leads', '/creadores/foto.png', '/health/']) {
    assert.equal(resolverRutaGlobal(ruta, 'mx').tipo, 'propia', ruta);
  }
  for (const ruta of ['/co/', '/CO/', '/mx/curso-de-dj/', '/us', '/homologaciones/', '/homologaciones/x/', '/videos/', '/ingresar/', '/mi-cuenta/preferencias/', '/api/cuenta/yo', '/narraciones/a.mp3', '/ads.txt']) {
    assert.equal(resolverRutaGlobal(ruta, 'mx').tipo, 'fuera', ruta);
  }
});

test('país de la visita: selector, cookie, Cloudflare y, si no, dólares', () => {
  const ver = (ruta: string, h: Record<string, string> = {}) => { const v = visita.detectarVisita(peticion(ruta, h)); return `${v.pais}/${v.comprador}`; };
  assert.equal(ver('/', { 'cf-ipcountry': 'MX' }), 'mx/MX');
  assert.equal(ver('/', { 'cf-ipcountry': 'co' }), 'co/CO');
  assert.equal(ver('/?pais=ar', { 'cf-ipcountry': 'MX', cookie: 'sably_pais=pe' }), 'ar/AR', 'manda lo que se acaba de elegir');
  assert.equal(ver('/', { 'cf-ipcountry': 'MX', cookie: 'otra=1; sably_pais=pe' }), 'pe/PE', 'y luego lo que se eligió antes');
  for (const raro of ['zz', 'COL', '%3Cscript%3E', '', '../co']) assert.equal(ver(`/?pais=${raro}`, { 'cf-ipcountry': 'CL' }), 'cl/CL', raro);
  assert.equal(ver('/', { cookie: 'sably_pais=<x>', 'cf-ipcountry': 'ES' }), 'es/ES');
  assert.equal(ver('/'), 'us/US');
  // Fuera de los ocho: dólares, pero el checkout en el país de quien compra.
  assert.equal(ver('/', { 'cf-ipcountry': 'GT' }), 'us/GT');
  for (const sinPais of ['XX', 'T1', 'EU1', '??']) assert.equal(ver('/', { 'cf-ipcountry': sinPais }), 'us/US', sinPais);
});

test('el enlace de compra solo cambia de origen respecto a sably.co', () => {
  const url = enlaceDeCompra(buildHotmartUrl({ baseUrl: 'https://hotm.io/x', courseSlug: 'curso-de-dj', countryCode: 'mx' }), 'mx', '031016');
  assert.deepEqual(Object.fromEntries(url.searchParams), { src: 'sablyacademy', utm_source: 'sably.academy', utm_medium: 'web', utm_campaign: 'course_curso-de-dj', utm_content: 'mx', countrycode: 'MX', offDiscount: '031016' });
  assert.equal(visita.paisDelComprador({ sablyComprador: 'GT' }, 'us'), 'gt');
  assert.equal(visita.paisDelComprador({}, 'us'), 'us');
});

test('la copia en memoria se separa por país y el borde nunca guarda HTML', () => {
  const clave = (h: Record<string, string>) => {
    const original = peticion('/curso-de-dj/', h);
    return entrega.claveDeCopia(entrega.originCacheRequest(original, 'production'), original).url;
  };
  assert.notEqual(clave({ 'cf-ipcountry': 'MX' }), clave({ 'cf-ipcountry': 'CO' }));
  assert.notEqual(clave({ 'cf-ipcountry': 'GT' }), clave({ 'cf-ipcountry': 'US' }), 'el enlace de pago de GT no es el de US');
  assert.equal(clave({ 'cf-ipcountry': 'MX' }), clave({ 'cf-ipcountry': 'CO', cookie: 'sably_pais=mx' }), 'quien elige México comparte la copia de México');
  assert.equal(entrega.canCachePublicPage(entrega.originCacheRequest(peticion('/curso-de-dj/', { cookie: 'sably_pais=mx' }), 'production'), 'production'), true);
  assert.equal(entrega.canCachePublicPage(entrega.originCacheRequest(peticion('/curso-de-dj/?pais=mx'), 'production'), 'production'), false, 'la petición que cambia la moneda se pinta siempre');
});

test('la frontera reescribe por dentro, recuerda la moneda y no deja HTML en el borde', async () => {
  const handle = createNodeRequestHandler({ env: { SABLY_ENVIRONMENT: 'production' }, redirects: '', invalidate: () => {} });
  const pedidas: (string | undefined)[] = [];
  const next = async (ruta?: string) => { pedidas.push(ruta); return new Response('ok', { headers: { 'content-type': 'text/html' } }); };
  const locals: App.Locals = {} as App.Locals;
  const portada = await handle(peticion('/', { 'cf-ipcountry': 'PE' }), next, locals);
  assert.equal(portada.status, 200);
  assert.equal(pedidas.pop(), '/pe/');
  assert.equal(locals.sablyPais, 'pe');
  assert.equal(portada.headers.get('set-cookie'), null, 'sin elegir nada no hay cookie');
  assert.equal(portada.headers.get('cloudflare-cdn-cache-control'), 'no-store');
  const elegida = await handle(peticion('/curso-de-dj/?pais=es'), next, {});
  assert.equal(pedidas.pop(), '/es/curso-de-dj/?pais=es');
  assert.match(elegida.headers.get('set-cookie') ?? '', /^sably_pais=es; Path=\/; Max-Age=31536000; SameSite=Lax; Secure$/);
  assert.equal(elegida.headers.get('cloudflare-cdn-cache-control'), 'no-store');
  await handle(peticion('/blog/'), next, {});
  assert.equal(pedidas.pop(), undefined, 'una ruta propia no se reescribe');
  const fuera = await handle(peticion('/co/curso-de-dj/'), async (ruta) => { pedidas.push(ruta); return new Response('Plantilla', { status: 200, headers: { 'content-type': 'text/html' } }); }, {});
  assert.equal(fuera.status, 404);
  assert.equal(pedidas.pop(), '/404');
  const www = await handle(new Request('https://www.sably.academy/cursos/'), next, {});
  assert.equal(www.headers.get('location'), 'https://sably.academy/cursos/');
  const robots = await handle(peticion('/robots.txt'), async () => new Response('User-agent: *', { headers: { 'content-type': 'text/plain' } }), {});
  assert.match(robots.headers.get('cloudflare-cdn-cache-control') ?? '', /^public, max-age=/, 'robots y sitemaps sí se guardan en el borde');
});

test('IndexNow avisa de las direcciones de este sitio y de una sola por curso', () => {
  assert.deepEqual(urlsAlPublicar('courses', { slug: 'curso-de-dj', data: { hotmart_url: 'https://hotm.io/x' } }, ['co', 'mx']), ['https://sably.academy/curso-de-dj/']);
  assert.equal(esProduccion('https://sably.co'), false);
});

test('con el proveedor real de caché, un país nunca recibe la página de otro', async () => {
  const previo = process.env.SABLY_ENVIRONMENT;
  process.env.SABLY_ENVIRONMENT = 'production';
  try {
    const cache = proveedorDeCache(undefined);
    let pintadas = 0;
    const pedir = async (pais: string, h: Record<string, string> = {}) => {
      const request = peticion('/curso-de-dj/', { 'cf-ipcountry': pais, ...h });
      const contexto = { request, url: new URL(request.url), logger: { info() {}, warn() {}, error() {} } };
      const r = await cache.onRequest!(contexto as never, async () => {
        pintadas++;
        return new Response(visita.detectarPais(request), { headers: { 'content-type': 'text/html', 'CDN-Cache-Control': 'max-age=300', 'Cache-Control': 'max-age=0' } });
      });
      assert.equal(r.headers.get('cloudflare-cdn-cache-control'), 'no-store');
      return r.text();
    };
    assert.deepEqual([await pedir('CO'), await pedir('MX'), await pedir('CO'), await pedir('MX')], ['co', 'mx', 'co', 'mx']);
    assert.equal(pintadas, 2, 'la segunda visita de cada país sale de memoria');
    assert.equal(await pedir('CO', { cookie: 'sably_pais=mx' }), 'mx');
    assert.equal(pintadas, 2);
  } finally {
    if (previo === undefined) delete process.env.SABLY_ENVIRONMENT; else process.env.SABLY_ENVIRONMENT = previo;
  }
});

test('el nombre del sitio y la firma del título son «Sably Academy» solo en el modo global', async () => {
  const { NOMBRE_SITIO, tituloFirmado } = await import('../src/lib/modo-sitio');
  assert.equal(NOMBRE_SITIO, 'Sably Academy');
  assert.equal(tituloFirmado('Contacto | Sably'), 'Contacto | Sably Academy');
  assert.equal(tituloFirmado('Guías | Blog de Sably'), 'Guías | Blog de Sably Academy');
  assert.equal(tituloFirmado('Guía | Sably Academy'), 'Guía | Sably Academy');
  assert.equal(tituloFirmado('Curso de uñas online'), 'Curso de uñas online');
});
