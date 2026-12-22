/**
 * Se carga antes del servidor local (`node --import`). El sitio corre como si fuera producción,
 * así que se corta toda salida a internet: ni IndexNow, ni conversiones, ni Hotmart, ni correos.
 */
import http from 'node:http';
import https from 'node:https';

const LOCAL = /^(localhost|127\.0\.0\.1|\[?::1\]?)$/;
const cortar = (destino) => {
  const error = new Error(`Entorno local: salida a internet bloqueada (${destino})`);
  error.code = 'ENTORNO_LOCAL_SIN_RED';
  return error;
};
const fetchOriginal = globalThis.fetch;
globalThis.fetch = async (entrada, opciones) => {
  const url = new URL(typeof entrada === 'string' || entrada instanceof URL ? entrada : entrada.url);
  if (/^https?:$/.test(url.protocol) && !LOCAL.test(url.hostname)) throw cortar(url.hostname);
  return fetchOriginal(entrada, opciones);
};
for (const modulo of [http, https]) {
  for (const metodo of ['request', 'get']) {
    const original = modulo[metodo];
    modulo[metodo] = function (...args) {
      const [a] = args;
      const host = typeof a === 'string' || a instanceof URL ? new URL(a).hostname : a?.hostname ?? a?.host ?? 'localhost';
      if (!LOCAL.test(String(host).replace(/:\d+$/, ''))) throw cortar(host);
      return original.apply(this, args);
    };
  }
}
