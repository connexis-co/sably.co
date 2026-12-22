/**
 * Los enlaces de WhatsApp de la ficha y del marco (cabecera, menú, buscador y pie) llevan un origen propio: el guion
 * del plugin `sably-whatsapp` cuenta cada clic con él. Sin la marca, el clic no se contaba (22-dic-2026: 8 de 10).
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const V2 = new URL('../src/themes/sably-v2/components/', import.meta.url);
const enlaces = (archivo: string) =>
  [...readFileSync(new URL(archivo, V2), 'utf8').matchAll(/<(?:a|Boton)\b[^>]*href=\{(?:nav\.)?whatsapp\}[^>]*>/g)].map(m => m[0]);
const origen = (etiqueta: string) => etiqueta.match(/data-whatsapp-origen="([^"]+)"/)?.[1] ?? null;

const ESPERADOS: Record<string, string[]> = {
  'Cabecera.astro': ['menu_cursos', 'cabecera', 'menu_movil'],
  'Buscador.astro': ['buscador'],
  'Pie.astro': ['pie'],
  'BarraFija.astro': ['ficha_barra'],
  'CajaCompra.astro': ['ficha_caja', 'ficha_caja'],
  'CourseLanding.astro': ['ficha_sin_venta', 'ficha_preguntas'],
  'CajaPausada.astro': ['ficha_pausada'],
};

for (const [archivo, origenes] of Object.entries(ESPERADOS)) {
  test(`every WhatsApp link in ${archivo} says where it was clicked`, () => {
    assert.deepEqual(enlaces(archivo).map(origen), origenes);
  });
}

test('no origin repeats the ones already in use, and none clashes between files', () => {
  const todos = Object.values(ESPERADOS).flatMap(o => [...new Set(o)]);
  assert.equal(new Set(todos).size, todos.length);
  for (const usado of ['flotante', 'ficha_precio']) assert.ok(!todos.includes(usado));
});
