type Tramo = { marks?: unknown };
type Marca = { _type?: unknown; _key?: unknown; href?: unknown };

/** Quita los enlaces a `/blog/{guía}/` que aún no está publicada y deja su texto. Recorre también tablas. Devuelve una copia. */
export function sinEnlacesAGuiasPendientes<T>(valor: T, publicadas: ReadonlySet<string>): T {
  if (Array.isArray(valor)) return valor.map((v) => sinEnlacesAGuiasPendientes(v, publicadas)) as T;
  if (!valor || typeof valor !== 'object') return valor;
  const salida = Object.fromEntries(Object.entries(valor).map(([k, v]) => [k, sinEnlacesAGuiasPendientes(v, publicadas)])) as Record<string, unknown>;
  if (!Array.isArray(salida.markDefs)) return salida as T;
  const fuera = new Set<unknown>();
  salida.markDefs = (salida.markDefs as Marca[]).filter((m) => {
    const guia = typeof m.href === 'string' ? /^\/blog\/([a-z0-9-]+)\/?(?:[?#].*)?$/.exec(m.href)?.[1] : undefined;
    if (!guia || publicadas.has(guia)) return true;
    fuera.add(m._key);
    return false;
  });
  if (fuera.size) {
    for (const campo of ['children', 'content']) {
      if (Array.isArray(salida[campo])) salida[campo] = (salida[campo] as Tramo[]).map((t) => (Array.isArray(t?.marks) ? { ...t, marks: t.marks.filter((m) => !fuera.has(m)) } : t));
    }
  }
  return salida as T;
}
