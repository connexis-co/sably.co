import assert from 'node:assert/strict';
import test from 'node:test';
import { delTurno, juzgar, leerEnlacesDePago, marcarVigia, seguir } from './vigia-enlaces.mjs';

const boton = (href, pos) => `<a class="v2-btn" href="${href}" target="_blank" data-cta-hotmart="true" data-cta-position="${pos}">Comprar</a>`;
const ENLACE = 'https://hotm.io/masajes?src=sably&utm_source=sably.co&utm_content=co&countrycode=CO&offDiscount=031016';
const PAGO = 'https://pay.hotmart.com/K1A?ref=W1L&offDiscount=031016&countrycode=CO';
const pagina = (html = '<title>Curso</title>', estado = 200) => ({ final: PAGO, estado, html });

test('lee el enlace que pulsa el visitante, una vez aunque haya varios botones', () => {
  const html = boton(ENLACE.replaceAll('&', '&amp;'), 'cabeza') + boton(ENLACE.replaceAll('&', '&amp;'), 'panel') + '<a href="https://hotm.io/otro">x</a>';
  assert.deepEqual(leerEnlacesDePago(html), [ENLACE]);
  assert.equal(leerEnlacesDePago(html + boton('https://hotm.io/distinto', 'cierre')).length, 2);
  assert.deepEqual(leerEnlacesDePago('<main>Próximamente</main>'), []);
});

test('la visita del vigía no se mezcla con las ventas y conserva cupón y país', () => {
  const q = new URL(marcarVigia(ENLACE)).searchParams;
  assert.deepEqual([q.get('src'), q.get('utm_source'), q.get('utm_content'), q.get('offDiscount'), q.get('countrycode')], ['vigia_enlaces', 'vigia_enlaces', null, '031016', 'CO']);
});

test('Soldadura: el enlace da 404 aunque el producto siga vivo', async () => {
  const saltos = { 'hotm.io': [302, 'https://go.hotmart.com/N1B?ap=1'], 'go.hotmart.com': [404, null] };
  const fetcher = async (url) => { const [status, location] = saltos[new URL(url).hostname]; return new Response('no longer available', { status, headers: location ? { location } : {} }); };
  const visita = await seguir(ENLACE, { fetcher, pausa: 0 });
  assert.deepEqual(juzgar(ENLACE, visita, 'K1A'), { nivel: 'error', detalle: 'responde 404 en go.hotmart.com/N1B' });
});

test('no sigue redirecciones fuera de Hotmart', async () => {
  const visitadas = [];
  const fetcher = async (url) => { visitadas.push(url); return new Response(null, { status: 302, headers: { location: 'https://ejemplo.test/' } }); };
  const visita = await seguir(ENLACE, { fetcher, pausa: 0 });
  assert.equal(visitadas.length, 1);
  assert.equal(juzgar(ENLACE, visita).nivel, 'error');
});

test('válido es: página de pago, del producto cotizado, con comisión y cupón', () => {
  assert.equal(juzgar(ENLACE, pagina(), 'K1A').nivel, 'ok');
  assert.match(juzgar(ENLACE, pagina(), 'OTRO').detalle, /cobra K1A/);
  assert.match(juzgar(ENLACE, { ...pagina(), final: PAGO.replace('ref=W1L&', '') }).detalle, /comisión/);
  assert.match(juzgar(ENLACE, { ...pagina(), final: PAGO.replace('offDiscount=031016&', '') }).detalle, /cupón 031016/);
  assert.match(juzgar(ENLACE, { ...pagina(), final: 'https://go.hotmart.com/W1L' }).detalle, /no es la página de pago/);
  assert.match(juzgar(ENLACE, pagina('The product you are looking for is no longer available')).detalle, /ya no está disponible/);
});

test('un bloqueo o una caída no se cuenta como enlace roto', () => {
  for (const visita of [pagina('', 429), pagina('', 403), pagina('', 503), { final: ENLACE, estado: 0, sinRespuesta: true, fallo: 'sin respuesta' }]) assert.equal(juzgar(ENLACE, visita).nivel, 'sin-comprobar');
});

test('en siete turnos pasan todos los cursos, una vez cada uno', () => {
  const slugs = Array.from({ length: 112 }, (_, i) => `curso-${i}`);
  const turnos = [0, 1, 2, 3, 4, 5, 6].map((t) => delTurno(slugs, t));
  assert.deepEqual(turnos.map((t) => t.length), Array(7).fill(16));
  assert.deepEqual(turnos.flat().sort(), [...slugs].sort());
});
