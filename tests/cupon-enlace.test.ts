import assert from 'node:assert/strict';
import test from 'node:test';
import { alVencer, sincronizarCupon } from '../src/lib/cupon-enlace.ts';

for (const host of ['pay.hotmart.com', 'go.hotmart.com', 'hotm.io']) {
  test(host + ' mantiene la atribución al quitar, volver a aplicar y vencer el cupón', () => {
    const base = 'https://' + host + '/curso?ref=origen&src=sably&utm_content=co';
    const descuento = base + '&offDiscount=031016';
    const enlace = { href: descuento + '&sck=cid~abc%7Cobr~otro&hsrc=campana#pago' } as HTMLAnchorElement;
    const inicial = enlace.href;
    sincronizarCupon(enlace, descuento);
    assert.equal(enlace.href, inicial);
    for (const destino of [base, descuento, base]) {
      sincronizarCupon(enlace, destino);
      const url = new URL(enlace.href);
      assert.equal(url.hash, '#pago');
      assert.equal(url.searchParams.get('offDiscount'), destino === base ? null : '031016');
      assert.equal(url.searchParams.get('sck'), 'cid~abc|obr~otro');
      assert.equal(url.searchParams.get('hsrc'), 'campana');
      for (const [k, v] of new URL(base).searchParams) assert.equal(url.searchParams.get(k), v);
    }
  });
}
test('no pasa atribución a otro producto', () => {
  const enlace = { href: 'https://hotm.io/a?sck=xx' } as HTMLAnchorElement;
  sincronizarCupon(enlace, 'https://hotm.io/b');
  assert.equal(enlace.href, 'https://hotm.io/b');
});
test('el precio solo se retira al vencer, incluso si dura más de 25 días', t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1000 });
  let cambios = 0;
  alVencer(0, () => cambios++);
  alVencer(100, () => cambios++);
  assert.equal(cambios, 1);
  alVencer(3_000_001_000, () => cambios++);
  t.mock.timers.tick(2_147_000_000);
  assert.equal(cambios, 1);
  t.mock.timers.tick(853_000_000);
  assert.equal(cambios, 2);
});
