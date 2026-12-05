/** IndexNow al publicar (auditoría SEO 5-dic-2026): solo avisa, con la estructura de URL por país intacta. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { CLAVE_INDEXNOW, avisarIndexNow, esProduccion, urlsAlPublicar } from '../src/lib/indexnow';

const paises = ['co', 'mx', 'ar'];

test('un curso con producto avisa su ficha en cada país; uno PENDIENTE no avisa nada', () => {
  assert.deepEqual(urlsAlPublicar('courses', { slug: 'curso-de-barista', data: { hotmart_url: 'https://pay.hotmart.com/X1' } }, paises), [
    'https://sably.co/co/curso-de-barista/', 'https://sably.co/mx/curso-de-barista/', 'https://sably.co/ar/curso-de-barista/',
  ]);
  assert.deepEqual(urlsAlPublicar('courses', { slug: 'curso-de-tatuaje', data: { hotmart_url: 'PENDIENTE' } }, paises), []);
});

test('una entrada del blog avisa su URL; otras colecciones y slugs raros no avisan', () => {
  assert.deepEqual(urlsAlPublicar('blog', { slug: 'como-hacer-sushi-en-casa-paso-a-paso' }, paises), ['https://sably.co/blog/como-hacer-sushi-en-casa-paso-a-paso/']);
  assert.deepEqual(urlsAlPublicar('pages', { slug: 'nosotros' }, paises), []);
  assert.deepEqual(urlsAlPublicar('blog', { slug: '../x' }, paises), []);
});

test('solo producción avisa', () => {
  assert.equal(esProduccion('https://sably.co'), true);
  assert.equal(esProduccion('https://sably.co/'), true);
  assert.equal(esProduccion('https://dev.sably.co'), false);
});

test('la clave del código es la que sirve public/<clave>.txt', () => {
  const archivo = new URL(`../public/${CLAVE_INDEXNOW}.txt`, import.meta.url);
  assert.ok(existsSync(archivo));
  assert.equal(readFileSync(archivo, 'utf8').trim(), CLAVE_INDEXNOW);
});

test('envía un solo POST a IndexNow y un fallo no rompe la publicación', async () => {
  const log = { info: () => {}, warn: () => {} };
  let cuerpo: { host: string; key: string; urlList: string[] } | null = null;
  const ok = (async (_u: string, init: RequestInit) => { cuerpo = JSON.parse(String(init.body)); return new Response(null, { status: 202 }); }) as unknown as typeof fetch;
  assert.equal(await avisarIndexNow(['https://sably.co/blog/x/'], log, ok), 202);
  assert.equal(cuerpo!.host, 'sably.co');
  assert.equal(cuerpo!.key, CLAVE_INDEXNOW);
  const falla = (async () => { throw new Error('sin red'); }) as unknown as typeof fetch;
  assert.equal(await avisarIndexNow(['https://sably.co/blog/x/'], log, falla), null);
  assert.equal(await avisarIndexNow([], log, falla), null);
});
