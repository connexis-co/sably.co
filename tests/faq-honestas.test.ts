import assert from 'node:assert/strict';
import test from 'node:test';
import { faqsHonestas, motivoFaqFalsa, respuestaPrecio, type Faq } from '../src/lib/faq-honestas.ts';
import { fechaColombia, fechaFinPromo } from '../src/lib/fecha-promo.ts';
import { faqPagoPais } from '../src/lib/medios-de-pago.ts';

const contexto = {
  precioTexto: 'US$49,99',
  faqPago: { q: '¿Cómo se realiza el pago?', a: 'Con tarjetas y métodos de pago locales.' },
};
const PREGUNTA_PRECIO = '¿Cuánto cuesta el curso?';
const certificado: Faq = { q: '¿Recibo certificado?', a: 'Sí, un certificado digital al terminar.' };
const acceso: Faq = { q: '¿El acceso vence?', a: 'No. Una vez completado el pago, el acceso es de por vida.' };

// Casos tomados de fichas publicadas el 27-oct-2026.
test('a price the FAQ invented is replaced by the one the page shows', () => {
  const falsa = { q: '¿El precio de $32 USD ya tiene el descuento aplicado?', a: 'Sí, el precio final de $32 USD ya es el precio final.' };
  assert.equal(motivoFaqFalsa(falsa), 'precio');
  const [primera] = faqsHonestas([falsa, certificado], contexto);
  assert.equal(primera.q, '¿Cuánto cuesta el curso?');
  assert.match(primera.a, /US\$49,99/);
  assert.doesNotMatch(JSON.stringify(faqsHonestas([falsa, certificado], contexto)), /32 USD/);
});

test('the price word may sit in the question and the amount in the answer', () => {
  const faq = { q: '¿En qué moneda se procesa el cobro?', a: 'La plataforma convierte automáticamente los 27 USD a pesos mexicanos.' };
  assert.equal(motivoFaqFalsa(faq), 'precio');
});

test('launch discounts and payment methods nobody verified are dropped', () => {
  assert.equal(motivoFaqFalsa({ q: '¿El precio incluye el descuento?', a: 'Sí, ya verás aplicado el 40% de descuento de lanzamiento.' }), 'descuento');
  assert.equal(motivoFaqFalsa({ q: '¿Cómo pago desde Colombia?', a: 'Con PSE, Nequi o Daviplata.' }), 'medio-de-pago');
  assert.equal(motivoFaqFalsa({ q: '¿Puedo pagar desde España?', a: 'Con tarjeta o Bizum.' }), 'medio-de-pago');
});

test('what a student charges their own clients is not the course price', () => {
  const negocio = { q: '¿De verdad la gente paga por tortas para perros?', a: 'Sí. Una torta pet se vende entre 10 y 30 USD.' };
  assert.equal(motivoFaqFalsa(negocio), null);
  assert.deepEqual(faqsHonestas([negocio, certificado], contexto).filter(f => f.q !== PREGUNTA_PRECIO), [negocio, certificado]);
});

// 22-dic-2026: 224 fichas no respondían cuánto cuesta el curso, porque la pregunta solo entraba
// en el sitio de una falsa.
test('every course answers how much it costs, with the price the page shows', () => {
  const faqs = [certificado, acceso];
  const salida = faqsHonestas(faqs, contexto);
  assert.deepEqual(salida.filter((f) => f.q !== PREGUNTA_PRECIO), faqs, 'the existing answers stay as they were, in order');
  assert.deepEqual(salida.filter((f) => f.q === PREGUNTA_PRECIO).map((f) => f.a), [respuestaPrecio('US$49,99')]);
});

test('the price goes right before the payment question, and never twice', () => {
  const pagar = { q: '¿Cómo puedo pagar desde Argentina?', a: 'En el checkout de Hotmart.' };
  assert.deepEqual(faqsHonestas([certificado, pagar, acceso], contexto).map((f) => f.q), [certificado.q, PREGUNTA_PRECIO, pagar.q, acceso.q]);
  for (const q of [PREGUNTA_PRECIO, '¿Qué precio tiene el curso de uñas?', '¿Cuánto vale el curso online?']) {
    const propia = { q, a: 'Lo ves en la caja de compra.' };
    assert.deepEqual(faqsHonestas([propia, certificado], contexto), [propia, certificado], q);
  }
  // El precio del oficio no es el del curso: aquí sí falta.
  const oficio = { q: '¿Cuánto cuesta montar un taller?', a: 'Depende de la ciudad.' };
  assert.ok(faqsHonestas([oficio], contexto).some((f) => f.q === PREGUNTA_PRECIO));
});

// Peluquería: la ficha decía «pago único, sin mensualidades» y Hotmart solo ofrece 9 cuotas con tarjeta.
test('a course Hotmart charges in instalments never promises a single payment', () => {
  const falsa = { q: '¿El curso de peluquería es gratis o tiene mensualidades?', a: 'Es de pago único en Hotmart, sin mensualidades ni cobros posteriores. Al confirmarse el pago recibes el acceso por correo y el curso queda en tu cuenta sin fecha de vencimiento. Si en los primeros 7 días ves que no es lo que buscabas, pides allí el reembolso completo.' };
  const [corregida] = faqsHonestas([falsa, certificado], { ...contexto, cuotas: 9 });
  assert.equal(corregida.q, falsa.q, 'the question stays');
  assert.match(corregida.a, /9 cuotas mensuales/);
  assert.doesNotMatch(corregida.a, /pago único|sin mensualidades/);
  assert.match(corregida.a, /Al confirmarse el pago recibes el acceso por correo.*reembolso completo\.$/, 'what is true stays');
  // Sin cuotas obligatorias la respuesta es cierta y no se toca.
  assert.deepEqual(faqsHonestas([falsa], contexto)[0], falsa);
  assert.match(respuestaPrecio('$ 1.210.214 COP', null, 9), /9 cuotas/);
});

test('a course on hold gives no price and does not send anyone to a broken checkout', () => {
  const falsa = { q: '¿El precio de $32 USD ya tiene el descuento?', a: 'Sí, $32 USD es el precio final.' };
  assert.deepEqual(faqsHonestas([certificado, acceso], { ...contexto, ventaPausada: true }), [certificado, acceso]);
  const [precio] = faqsHonestas([falsa, certificado], { ...contexto, ventaPausada: true });
  assert.equal(precio.q, PREGUNTA_PRECIO);
  assert.match(precio.a, /inscripciones .* en pausa/);
  assert.doesNotMatch(precio.a, /49,99|32 USD/);
});

test('several false answers leave a single price question', () => {
  const salida = faqsHonestas(
    [
      certificado,
      { q: '¿El precio de 29 USD es un pago único?', a: 'Sí, 29 USD una sola vez.' },
      { q: '¿Tengo que ingresar un código?', a: 'No, el 40% de descuento ya está aplicado.' },
      acceso,
    ],
    contexto,
  );
  assert.deepEqual(salida.map((f) => f.q), [certificado.q, '¿Cuánto cuesta el curso?', contexto.faqPago.q, acceso.q]);
});

test('the generic payment answer is added only when no payment question is left', () => {
  const metodos = { q: '¿Cómo puedo pagar desde Argentina?', a: 'Podés abonar con Mercado Pago.' };
  const conPago = faqsHonestas([metodos, acceso], contexto);
  assert.ok(conPago.some((f) => f.q === contexto.faqPago.q), 'a payment answer elsewhere is not a payment question');

  const otraPregunta = { q: '¿Puedo pagar en cuotas?', a: 'Depende de tu tarjeta.' };
  const sinGenerica = faqsHonestas([metodos, otraPregunta], contexto);
  assert.ok(!sinGenerica.some((f) => f.q === contexto.faqPago.q));
});

test('each country lists only the payment methods Hotmart documents for it', () => {
  const colombia = faqPagoPais({ code: 'co', name: 'Colombia' });
  assert.match(colombia.a, /PSE, Nequi, Bancolombia o Efecty/);
  assert.doesNotMatch(colombia.a, /Daviplata/);
  assert.doesNotMatch(faqPagoPais({ code: 'es', name: 'España' }).a, /Bizum/);
  assert.doesNotMatch(faqPagoPais({ code: 'ec', name: 'Ecuador' }).a, /admite además/);
});

test('the verified payment answer survives the filter that removes invented ones', () => {
  const peru = faqPagoPais({ code: 'pe', name: 'Perú' });
  const inventada = { q: '¿Puedo pagar con Plin?', a: 'Sí, con Plin o Yape.' };
  const salida = faqsHonestas([certificado, inventada, peru], { ...contexto, faqPago: peru });
  assert.deepEqual(salida.map((f) => f.q), [certificado.q, '¿Cuánto cuesta el curso?', peru.q]);
});

// 24-nov-2026: la respuesta decía «El precio de lista es $ 93.067 COP» (el
// precio con cupón) mientras la caja tachaba $ 186.134 COP como precio de lista.
test('the list price is never the discounted one', () => {
  const fin = Date.UTC(2026, 10, 26, 0, 0); // 25-nov 19:00 en Bogotá
  const a = respuestaPrecio('$ 191.012 COP', { precio: '$ 95.506 COP', cupon: '031016', hasta: fin });
  assert.match(a, /^El precio de lista es \$ 191\.012 COP\./);
  assert.match(a, /Con el cupón 031016.* queda en \$ 95\.506 COP hasta el 25 de noviembre de 2026 a las 7:00 p\. m\. \(hora de Colombia\)/);
  assert.doesNotMatch(a, /precio de lista es \$ 95/);

  // Promoción sin fecha de fin: no se inventa una.
  assert.doesNotMatch(respuestaPrecio('$ 191.012 COP', { precio: '$ 95.506 COP', cupon: '031016', hasta: null }), /hasta el/);
  // Sin promoción: la respuesta de siempre, con el precio de lista.
  assert.equal(respuestaPrecio('US$49,99'), respuestaPrecio('US$49,99', null));
  assert.match(respuestaPrecio('US$49,99'), /^El precio de lista es US\$49,99\. Si hay una promoción vigente/);

  const falsa = { q: '¿El precio de $32 USD ya tiene el descuento?', a: 'Sí, $32 USD es el precio final.' };
  const [precio] = faqsHonestas([falsa], { ...contexto, precioTexto: '$ 191.012 COP', oferta: { precio: '$ 95.506 COP', cupon: '031016', hasta: fin } });
  assert.equal(precio.a, a);
});

test('the promotion end is told in Colombian time, the one the purchase box shows', () => {
  const fin = Date.UTC(2026, 10, 26, 0, 0);
  assert.equal(fechaFinPromo(fin), '25 de noviembre de 2026 a las 7:00 p. m.');
  assert.equal(fechaColombia(fin), '2026-11-25');
  assert.equal(fechaColombia(Date.UTC(2026, 11, 1, 5, 0)), '2026-12-01');
});
