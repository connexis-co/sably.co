import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mercadoDeGuia } from '../src/lib/related-guides';
import { marketMenuUrl } from '../src/lib/sably-theme';
import type { BlogPost } from '../src/lib/emdash-content';

const countries = ['co','mx','cl','es'].map(code => ({code}));
function market(...urls:string[]) {
  const richBody = [{_type: 'block', markDefs: urls.map(href => ({ _type:'link', href }))}] as BlogPost['richBody'];
  return mercadoDeGuia({richBody}, 'https://sably.co', countries, 'co');
}
test('las guías de un único mercado conservan el país de sus enlaces a cursos', () => {
  assert.equal(market('/mx/curso-de-unas-acrilicas/', 'https://sably.co/mx/curso-de-unas/?utm_source=blog#compra'), 'mx');
  assert.equal(market('/es/curso-de-maquillaje', '/co/cursos/', '/blog/temas/'), 'es');
  assert.equal(market('https://externo.invalid/co/curso-de-unas/', '/cl/curso-de-unas/'), 'cl');
});
test('guías generales, comparativas y enlaces externos mantienen el mercado por defecto', () => {
  assert.equal(market('/cl/curso-de-unas/', '/mx/curso-de-maquillaje/'), 'co');
  assert.equal(market('https://sably.co.example.org/mx/curso-de-unas/', '/zz/curso-de-unas/', '/mx/curso-de-unas/otra/', 'https://[', '/es/'), 'co');
  assert.equal(market(), 'co');
});
test('en el pie solo cambian los destinos internos del mercado', () => {
  assert.equal(marketMenuUrl('/co/curso-de-decoracion-con-globos/', 'mx'), '/mx/curso-de-decoracion-con-globos/');
  assert.equal(marketMenuUrl('https://academiadebelleza.edu.co','es'), 'https://academiadebelleza.edu.co');
});
