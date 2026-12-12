/** El precio pertenece a la ficha. La atribución puede haberse añadido después del HTML. */
export function sincronizarCupon(enlace: HTMLAnchorElement, destino: string): void {
  const url = new URL(enlace.href);
  const previsto = new URL(destino);
  // Si la ficha cambió de producto, nunca transferir identificadores a otro destino.
  if (url.origin !== previsto.origin || url.pathname !== previsto.pathname) {
    enlace.href = destino;
    return;
  }
  const cupon = previsto.searchParams.get('offDiscount');
  if (cupon === url.searchParams.get('offDiscount')) return;
  if (cupon === null) url.searchParams.delete('offDiscount');
  else url.searchParams.set('offDiscount', cupon);
  enlace.href = url.href;
}

/** Un temporizador del navegador admite unos 24,8 días. Rearmarlo en promociones largas. */
export function alVencer(fin: number, actualizar: () => void): void {
  if (!(fin > 0)) return;
  const comprobar = () => {
    const restante = fin - Date.now();
    if (restante > 0) setTimeout(comprobar, Math.min(restante, 2_147_000_000));
    else actualizar();
  };
  comprobar();
}
