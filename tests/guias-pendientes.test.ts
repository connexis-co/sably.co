import assert from 'node:assert/strict';
import test from 'node:test';
import { sinEnlacesAGuiasPendientes } from '../src/lib/guias-pendientes';

const cuerpo = [{ _type: 'block', markDefs: [{ _key: 'a', _type: 'link', href: '/blog/lista/' }, { _key: 'b', _type: 'link', href: '/blog/pendiente/' }, { _key: 'c', _type: 'link', href: '/curso-de-unas/' }],
  children: [{ text: 'uno', marks: ['a'] }, { text: 'dos', marks: ['strong', 'b'] }, { text: 'tres', marks: ['c'] }] },
{ _type: 'table', rows: [{ cells: [{ content: [{ text: 'celda', marks: ['d'] }], markDefs: [{ _key: 'd', _type: 'link', href: '/blog/pendiente/' }] }] }] }];

test('el enlace a una guía sin publicar se queda en texto y los demás no cambian', () => {
  const r = sinEnlacesAGuiasPendientes(cuerpo, new Set(['lista']));
  assert.deepEqual(r[0]!.markDefs!.map((m) => m._key), ['a', 'c']);
  assert.deepEqual(r[0]!.children!.map((c) => c.marks), [['a'], ['strong'], ['c']]);
  assert.deepEqual(r[1]!.rows![0]!.cells[0]!.markDefs, []);
  assert.deepEqual(r[1]!.rows![0]!.cells[0]!.content[0]!.marks, []);
  assert.equal(cuerpo[0]!.markDefs!.length, 3);
});
test('con todas publicadas no cambia nada', () => assert.deepEqual(sinEnlacesAGuiasPendientes(cuerpo, new Set(['lista', 'pendiente'])), cuerpo));
