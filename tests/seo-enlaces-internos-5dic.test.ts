/**
 * Auditoría SEO del 5-dic-2026 (hallazgos 3 y 4).
 * - Las 16 entradas del blog enlazaban «Ver los cursos de …» a `/co/<categoría>/`, que da 404;
 *   la categoría vive en `/{país}/cursos/<categoría>/`.
 * - Los cursos «Próximamente» (`hotmartUrl` PENDIENTE) llevan `noindex`, y las fichas y el blog
 *   los recomendaban: 64 URL noindex recibían ~440 enlaces desde páginas indexables.
 * La prueba de la página servida es un rastreo; esta vigila que el cableado no se pierda.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const fuente = (ruta: string) => readFileSync(new URL(`../${ruta}`, import.meta.url), 'utf8');

test('el enlace del blog a la categoría lleva el segmento /cursos/', () => {
  const blog = fuente('src/themes/sably-v2/pages/blog-article.astro');
  assert.match(blog, /href=\{`\$\{basePais\(country\.code\)\}\/cursos\/\$\{categoriaCurso\.slug\}\/`\}/);
  assert.doesNotMatch(blog, /href=\{`\$\{basePais\(country\.code\)\}\/\$\{categoriaCurso\.slug\}\/`\}/);
});

test('ni la ficha ni el blog recomiendan cursos sin producto en Hotmart', () => {
  const ficha = fuente('src/lib/ficha.ts');
  assert.match(ficha, /const recomendable = .*PENDIENTE/);
  assert.match(ficha, /c\.data\.pillar === course\.id && recomendable\(c\)/, 'especializaciones');
  assert.match(ficha, /c\.id !== pillar\?\.id &&\s*recomendable\(c\) &&/, 'relacionados');

  const blog = fuente('src/themes/sably-v2/pages/blog-article.astro');
  assert.match(blog, /const recomendable = .*PENDIENTE/);
  assert.match(blog, /Boolean\(c\) && recomendable\(c!\)/, 'cursos que el texto enlaza');
  assert.match(blog, /pedido && recomendable\(pedido\)/, 'curso relacionado elegido en el editor');
  assert.match(blog, /recomendable\(c\) && !enLlamada\.includes\(c\)/, 'cursos sugeridos');
});
