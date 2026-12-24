import assert from 'node:assert/strict';
import test from 'node:test';
import { colombiaSuelta, enlacesDeCompra, enlacesMalos, ficha, sinOrigen } from './verificar-academy.mjs';

test('dos enlaces de compra son el mismo si solo cambia el origen', () => {
  const aqui = sinOrigen('https://hotm.io/x?src=sablyacademy&utm_source=sably.academy&utm_medium=web&countrycode=MX');
  const alla = sinOrigen('https://hotm.io/x?src=sably&utm_source=sably.co&utm_medium=web&countrycode=MX');
  assert.equal(aqui.resto, alla.resto);
  assert.equal(aqui.origen, 'sablyacademy|sably.academy');
  assert.notEqual(aqui.resto, sinOrigen('https://hotm.io/x?src=sably&utm_source=sably.co&utm_medium=web&countrycode=CO').resto);
});

test('encuentra los enlaces de compra de botones y de atributos del guion', () => {
  const html = '<a href="https://hotm.io/x?src=a&amp;countrycode=MX">Ir</a><div data-sin="https://go.hotmart.com/y?src=a"></div><a href="https://hotmart.com/es/ayuda">Ayuda</a>';
  assert.deepEqual(enlacesDeCompra(html), ['https://go.hotmart.com/y?src=a', 'https://hotm.io/x?src=a&countrycode=MX']);
});

test('señala enlaces con país y a otras webs propias, no los archivos del CDN', () => {
  const html = '<a href="/co/cursos/">a</a><a href="https://sably.co/blog/">b</a><a href="https://sably.academy/mx/">c</a><img src="https://cdn.sably.co/a.jpg"><a href="/cocina/">d</a><a href="/videos/">e</a><meta content="Colombia / México">';
  assert.deepEqual(enlacesMalos(html), ['href=/co/cursos/', 'href=https://sably.co/blog/', 'href=https://sably.academy/mx/', 'href=/videos/']);
});

test('«Colombia» en el título es un fallo; en una lista de países o en el cuerpo, no', () => {
  const pagina = (titulo, cuerpo) => `<title>${titulo}</title><h1>Curso de sushi</h1><p>${cuerpo}</p>`;
  assert.deepEqual(colombiaSuelta(pagina('Curso de sushi en Colombia', 'Hola.'), '/curso-de-sushi/').fijos, ['title: Curso de sushi en Colombia']);
  assert.deepEqual(colombiaSuelta(pagina('Curso de sushi', 'Estudia desde México, Colombia o Perú.'), '/curso-de-sushi/'), { fijos: [], frases: [] });
  assert.deepEqual(colombiaSuelta(pagina('Curso de sushi', 'Con doce años en Colombia.'), '/curso-de-sushi/'), { fijos: [], frases: ['Con doce años en Colombia.'] });
  assert.deepEqual(ficha(pagina('A &amp; B', '')).titulo, 'A & B');
});
