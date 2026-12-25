import assert from 'node:assert/strict';
import { test } from 'node:test';
import { medicionOpcional } from '../src/lib/medicion-opcional.ts';

const siguienteTurno = () => new Promise<void>(resolve => setImmediate(resolve));

test('un bloqueo del módulo no interrumpe el inicio ni los clics posteriores', async () => {
  const medir = medicionOpcional(Promise.reject(new Error('blocked')));
  medir('view_course');
  await siguienteTurno();
  assert.doesNotThrow(() => medir('coupon_toggle'));
});

test('conserva el orden inicial y mide el clic de pago antes de salir, solo una vez', async () => {
  const vistos: string[] = [];
  const medir = medicionOpcional(Promise.resolve({ trackEvent(evento: string) { vistos.push(evento); } }));
  medir('view_course');
  medir('view_purchase_button');
  await siguienteTurno();
  medir('click_cta_hotmart');
  assert.deepEqual(vistos, ['view_course', 'view_purchase_button', 'click_cta_hotmart']);
  await siguienteTurno();
  assert.equal(vistos.length, 3);
});

test('un fallo interno del proveedor no cancela el formulario', async () => {
  const medir = medicionOpcional(Promise.resolve({ trackEvent() { throw new Error('pixel'); } }));
  await siguienteTurno();
  assert.doesNotThrow(() => medir('lead_attempt'));
});
