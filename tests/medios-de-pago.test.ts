import assert from 'node:assert/strict';
import test from 'node:test';
import { cuotasObligatorias, diasDeGarantia, faqPagoPais, listaDeMedios, mediosDeCurso, type CensoMedios } from '../src/lib/medios-de-pago.ts';

/** Recorte real del censo del 22-dic-2026 (página de pago de Hotmart). */
const censo: CensoMedios = {
  leido: '2026-12-22',
  cursos: {
    'curso-de-masajes': { garantia: 7, medios: {
      co: ['ADDI', 'BANCOLOMBIA', 'CASH_PAYMENT:EFECTY', 'CREDIT_CARD', 'DIRECT_DEBIT:PSE', 'NEQUI', 'PAYPAL'],
      ec: ['CREDIT_CARD', 'PAYPAL'],
    } },
    'curso-de-peluqueria': { garantia: 7, cuotasObligatorias: { co: 9 }, medios: {
      co: ['ADDI', 'CASH_PAYMENT:EFECTY', 'CREDIT_CARD', 'HYBRID', 'PAYPAL'],
      ec: ['CREDIT_CARD', 'PAYPAL'],
    } },
  },
};

test('each course lists the methods its own checkout offers, local ones first', () => {
  assert.deepEqual(mediosDeCurso('curso-de-masajes', 'co', censo), ['Nequi', 'PSE', 'Bancolombia', 'tarjeta', 'Efecty', 'PayPal', 'Addi']);
  assert.deepEqual(mediosDeCurso('curso-de-peluqueria', 'co', censo), ['tarjeta', 'Efecty', 'PayPal', 'Addi']);
  assert.deepEqual(mediosDeCurso('curso-de-masajes', 'ec', censo), ['tarjeta', 'PayPal']);
});

test('a course nobody read only promises what every course of the country has', () => {
  assert.deepEqual(mediosDeCurso('curso-nuevo', 'co', censo), ['tarjeta', 'Efecty', 'PayPal', 'Addi']);
  assert.deepEqual(mediosDeCurso('curso-nuevo', 'xx', censo), ['tarjeta', 'PayPal']);
});

test('the list reads as a sentence and keeps «Tarjeta o PayPal» where nothing else is offered', () => {
  assert.equal(listaDeMedios(['Nequi', 'PSE', 'Bancolombia', 'tarjeta', 'Efecty', 'PayPal', 'Addi'], 5), 'Nequi, PSE, Bancolombia, tarjeta o Efecty');
  assert.equal(listaDeMedios(['tarjeta', 'PayPal']), 'Tarjeta o PayPal');
});

test('guarantee and mandatory instalments come from the checkout, never by default', () => {
  assert.equal(diasDeGarantia('curso-de-masajes', censo), 7);
  assert.equal(diasDeGarantia('curso-nuevo', censo), null);
  assert.equal(cuotasObligatorias('curso-de-peluqueria', 'co', censo), 9);
  assert.equal(cuotasObligatorias('curso-de-peluqueria', 'ec', censo), null);
  assert.equal(cuotasObligatorias('curso-de-masajes', 'co', censo), null);
});

test('the payment answer names the methods of the course when they are known', () => {
  const co = { code: 'co', name: 'Colombia' };
  const pelu = faqPagoPais(co, mediosDeCurso('curso-de-peluqueria', 'co', censo)).a;
  assert.match(pelu, /Desde Colombia puedes pagar este curso también con Efecty o Addi\./);
  assert.doesNotMatch(pelu, /Nequi|PSE|Bancolombia/);
  assert.doesNotMatch(faqPagoPais({ code: 'ec', name: 'Ecuador' }, ['tarjeta', 'PayPal']).a, /también/);
});

test('the published census covers the eight countries with a guarantee for every course', () => {
  for (const pais of ['co', 'mx', 'pe', 'ec', 'cl', 'ar', 'es', 'us']) {
    assert.ok(mediosDeCurso('curso-de-masajes', pais).includes('tarjeta'), pais);
    assert.equal(cuotasObligatorias('curso-de-peluqueria', pais), 9, pais);
  }
  assert.equal(diasDeGarantia('curso-de-masajes'), 7);
});
