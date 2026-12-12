/**
 * El reloj, los cupones y los formularios deben arrancar aunque el módulo
 * de analítica no llegue a descargarse. No se reintenta una carga bloqueada.
 */
type Medir = typeof import('./analytics').trackEvent;

export function medicionOpcional(carga: Promise<{ trackEvent: Medir }>): Medir {
  let medir: Medir | undefined;
  const lista = carga.then(modulo => { medir = modulo.trackEvent; }, () => {});
  function emitir(...args: Parameters<Medir>) {
    try { medir?.(...args); } catch { /* Un proveedor no debe interrumpir la interacción. */ }
  }
  return (...args) => {
    // Mantener síncronos los clics de salida una vez cargado el módulo.
    if (medir) emitir(...args);
    else void lista.then(() => emitir(...args));
  };
}

export const trackEvent: Medir = typeof window === 'undefined'
  ? () => {}
  : medicionOpcional(import('./analytics'));
