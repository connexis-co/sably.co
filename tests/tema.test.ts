import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizarFicha, normalizarTema, resolverTema, temaPorDefecto } from '../src/lib/tema';
import { leerAjustesV2, rellenarPlantilla, temaDeLaFicha } from '../src/lib/ajustes-tema';
import { canCachePublicPage, invalidatedTags, sharedPublicRequest } from '../src/lib/public-delivery';

test('V2 nace apagado: sin ajuste ni variable, el tema es el clásico', () => {
  assert.equal(temaPorDefecto(undefined, undefined), 'clasico');
  assert.equal(temaPorDefecto('', ''), 'clasico');
  assert.equal(temaPorDefecto('otro', 'nada'), 'clasico');
});

test('el ajuste del panel gana a la variable de entorno', () => {
  assert.equal(temaPorDefecto('v2', 'clasico'), 'v2');
  assert.equal(temaPorDefecto('clasico', 'v2'), 'clasico');
  assert.equal(temaPorDefecto(undefined, 'v2'), 'v2');
  assert.equal(temaPorDefecto(null, 'V2'), 'v2');
});

test('?tema= fuerza el tema y lo marca como forzado', () => {
  assert.deepEqual(resolverTema(new URL('https://sably.co/co/curso-de-masajes/?tema=v2'), 'clasico'), { tema: 'v2', forzado: true });
  assert.deepEqual(resolverTema(new URL('https://sably.co/co/curso-de-masajes/?tema=clásico'), 'v2'), { tema: 'clasico', forzado: true });
  assert.deepEqual(resolverTema(new URL('https://sably.co/co/curso-de-masajes/'), 'v2'), { tema: 'v2', forzado: false });
  // Un valor desconocido no fuerza nada.
  assert.deepEqual(resolverTema(new URL('https://sably.co/co/curso-de-masajes/?tema=rojo'), 'clasico'), { tema: 'clasico', forzado: false });
  assert.equal(normalizarTema('Classic'), 'clasico');
});

test('una página con ?tema= nunca entra en la caché compartida', () => {
  const forzada = new Request('https://sably.co/co/curso-de-masajes/?tema=v2');
  assert.equal(canCachePublicPage(forzada, 'production'), false);
  assert.equal(sharedPublicRequest(forzada, 'production'), null);
  // La misma URL sin el parámetro sí es cacheable: la clave nunca se mezcla.
  assert.equal(canCachePublicPage(new Request('https://sably.co/co/curso-de-masajes/'), 'production'), true);
});

test('guardar los ajustes del plugin invalida las páginas', () => {
  const ok = new Response('{}', { status: 200 });
  for (const path of ['/_emdash/api/admin/plugins/sably-operations/settings', '/_emdash/api/plugins/sably-operations/save-promo']) {
    assert.deepEqual(invalidatedTags(new Request(`https://sably.co${path}`, { method: 'POST' }), ok), ['sably:public']);
  }
  assert.deepEqual(invalidatedTags(new Request('https://sably.co/_emdash/api/admin/plugins/otro/settings', { method: 'POST' }), ok), []);
});

test('ajustes del panel con sus valores por defecto', () => {
  const vacios = leerAjustesV2([]);
  assert.equal(vacios.temaPorDefecto, 'clasico');
  assert.equal(vacios.caja.variante, 'cuenta-clara');
  assert.equal(vacios.caja.contador, 'barra');
  assert.equal(vacios.mostrarCreador, true);
  assert.equal(vacios.mostrarDocente, true, 'el docente real se ve por defecto');
  assert.equal(vacios.mostrarCiudades, true, 'la lista de ciudades se ve por defecto');
  assert.equal(vacios.selectorCiudad, true, 'la ciudad en «País y moneda» está encendida por defecto');
  assert.equal(vacios.estiloCampo, 'outlined');
  assert.deepEqual(vacios.ventaPausada, ['curso-de-soldadura'], 'su enlace de pago da 404');
  const pausa = (valor: string) => leerAjustesV2([{ name: 'plugin:sably-operations:settings:ventaPausada', value: JSON.stringify(valor) }]).ventaPausada;
  assert.deepEqual(pausa(''), [], 'al borrar el slug vuelve a venderse');
  assert.deepEqual(pausa('curso-a, curso-b'), ['curso-a', 'curso-b']);
  const filas = [
    { name: 'plugin:sably-operations:settings:temaPorDefecto', value: '"v2"' },
    { name: 'plugin:sably-operations:settings:cajaVariante', value: '"cabecera-oscura"' },
    { name: 'plugin:sably-operations:settings:cajaContador', value: '"inventado"' },
    { name: 'plugin:sably-operations:settings:mostrarCreador', value: 'false' },
    { name: 'plugin:sably-operations:settings:mostrarDocente', value: 'false' },
    { name: 'plugin:sably-operations:settings:mostrarCiudades', value: 'false' },
    { name: 'plugin:sably-operations:settings:selectorCiudad', value: 'false' },
    { name: 'plugin:sably-operations:settings:cajaTitulo', value: '""' },
    { name: 'plugin:otro:settings:temaPorDefecto', value: '"clasico"' },
  ];
  const a = leerAjustesV2(filas, 'clasico');
  assert.equal(a.temaPorDefecto, 'v2');
  assert.equal(a.caja.variante, 'cabecera-oscura');
  assert.equal(a.caja.contador, 'barra', 'un valor fuera de la lista vuelve al de por defecto');
  assert.equal(a.mostrarCreador, false);
  assert.equal(a.mostrarDocente, false);
  assert.equal(a.mostrarCiudades, false);
  assert.equal(a.selectorCiudad, false);
  assert.equal(a.caja.titulo, '', 'el título vacío apaga el título de la caja');
});

test('plantillas de título y subtítulo', () => {
  assert.equal(rellenarPlantilla('Empieza {curso}', { curso: 'el Curso de masajes' }), 'Empieza el Curso de masajes');
  assert.equal(rellenarPlantilla('{lecciones} lecciones, {horas} horas.', { lecciones: 28, horas: 20 }), '28 lecciones, 20 horas.');
  assert.equal(rellenarPlantilla('Curso {desconocida}.', {}), 'Curso.');
});

test('la ficha de curso puede llevar un diseño distinto del sitio', () => {
  const fila = (valor: string) => [{ name: 'plugin:sably-operations:settings:fichaTema', value: JSON.stringify(valor) }];
  const peticion = (ruta: string, filas: { name: string; value: string }[], sitio: 'clasico' | 'v2' = 'v2') => {
    const ajustes = leerAjustesV2([{ name: 'plugin:sably-operations:settings:temaPorDefecto', value: JSON.stringify(sitio) }, ...filas]);
    return { ...resolverTema(new URL(`https://sably.co${ruta}`), ajustes.temaPorDefecto), ajustes };
  };
  assert.equal(leerAjustesV2([]).fichaTema, 'sitio', 'de fábrica la ficha sigue al sitio');
  assert.equal(leerAjustesV2(fila('oscuro')).fichaTema, 'sitio', 'un valor fuera de la lista vuelve a «sitio»');
  assert.equal(temaDeLaFicha(peticion('/co/curso-de-masajes/', [])), 'v2');
  assert.equal(temaDeLaFicha(peticion('/co/curso-de-masajes/', fila('sitio'), 'clasico')), 'clasico');
  assert.equal(temaDeLaFicha(peticion('/co/curso-de-masajes/', fila('clasico'))), 'clasico', 'ficha clásica con el sitio en V2');
  assert.equal(temaDeLaFicha(peticion('/co/curso-de-masajes/', fila('v2'), 'clasico')), 'v2', 'ficha V2 con el sitio en clásico');
  assert.equal(temaDeLaFicha(peticion('/co/curso-de-masajes/?tema=v2', fila('clasico'))), 'v2', 'la vista de revisión manda');
  assert.equal(temaDeLaFicha(peticion('/co/curso-de-masajes/?tema=clasico', fila('v2'))), 'clasico', 'la vista de revisión manda');
});

test('la V2 mejorada (v2b) es un diseño más de la ficha, no un tema del sitio', () => {
  const fila = (valor: string) => [{ name: 'plugin:sably-operations:settings:fichaTema', value: JSON.stringify(valor) }];
  const peticion = (ruta: string, filas: { name: string; value: string }[], sitio: 'clasico' | 'v2' = 'v2') => {
    const ajustes = leerAjustesV2([{ name: 'plugin:sably-operations:settings:temaPorDefecto', value: JSON.stringify(sitio) }, ...filas]);
    return { ...resolverTema(new URL(`https://sably.co${ruta}`), ajustes.temaPorDefecto), ajustes };
  };
  assert.equal(leerAjustesV2(fila('v2b')).fichaTema, 'v2b');
  assert.equal(temaDeLaFicha(peticion('/co/curso-de-masajes/', fila('v2b'))), 'v2b');
  assert.equal(temaDeLaFicha(peticion('/co/curso-de-masajes/', fila('v2b'), 'clasico')), 'v2b', 'ficha mejorada con el sitio en clásico');
  // Como tema del sitio no existe: no se puede guardar ni llega por la variable de entorno.
  assert.equal(normalizarTema('v2b'), null);
  assert.equal(temaPorDefecto('v2b', 'v2b'), 'clasico');
  assert.equal(leerAjustesV2([{ name: 'plugin:sably-operations:settings:temaPorDefecto', value: JSON.stringify('v2b') }]).temaPorDefecto, 'clasico');
  assert.equal(normalizarFicha('V2B'), 'v2b');
  assert.equal(normalizarFicha('v2-mejorada'), 'v2b');
  assert.equal(normalizarFicha('clásico'), 'clasico');
  // La vista de revisión: `?tema=v2b` pinta la ficha mejorada sobre el tema V2, sin caché ni indexación.
  assert.deepEqual(resolverTema(new URL('https://sably.co/co/curso-de-masajes/?tema=v2b'), 'clasico'), { tema: 'v2', forzado: true, ficha: 'v2b' });
  assert.equal(temaDeLaFicha(peticion('/co/curso-de-masajes/?tema=v2b', fila('clasico'))), 'v2b', 'la vista de revisión manda');
  assert.equal(temaDeLaFicha(peticion('/co/curso-de-masajes/?tema=v2', fila('v2b'))), 'v2', 'la vista de revisión manda');
  assert.equal(temaDeLaFicha(peticion('/co/curso-de-masajes/?tema=clasico', fila('v2b'))), 'clasico', 'la vista de revisión manda');
  assert.equal(canCachePublicPage(new Request('https://sably.co/co/curso-de-masajes/?tema=v2b'), 'production'), false);
});
