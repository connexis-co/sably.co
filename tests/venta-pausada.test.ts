/** Venta en pausa: la ficha pierde el botón de pago, nunca su indexación ni su contenido. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const leer = (r: string) => readFileSync(new URL(`../src/${r}`, import.meta.url), 'utf8');

for (const plantilla of ['themes/sably-v2/components/CourseLanding.astro', 'components/CourseLanding.astro']) {
  test(`${plantilla}: a course on hold stays indexable`, () => {
    const codigo = leer(plantilla);
    assert.match(codigo, /noindex=\{sinProducto\}/);
    assert.match(codigo, /const sinCompra = sinProducto \|\| ventaPausada;/);
  });
}

test('only the missing product, not the pause, drops hreflang, creator and the certificate mark-up', () => {
  const ficha = leer('lib/ficha.ts');
  assert.match(ficha, /const alternates = city \|\| sinProducto \? \[\]/);
  assert.match(ficha, /const creadoresVisibles = sinProducto \? \[\]/);
  assert.match(ficha, /comprable: !sinProducto,/);
});

test('sitemap, IndexNow and the AI catalogue do not look at the pause', () => {
  for (const archivo of ['lib/sitemap.ts', 'lib/indexnow.ts', 'lib/ai-catalog.ts']) assert.doesNotMatch(leer(archivo), /ventaPausada/);
});
