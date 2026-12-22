/**
 * Ejecuta en las pruebas los módulos públicos reales (ficha, listados, cotización)
 * con el contenido del seed y una `sably.db` en memoria. Solo se sustituyen las
 * costuras del entorno: `virtual:sably-runtime`, `import.meta.env` y el lector de EmDash.
 */
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { SqliteD1Database } from '../../src/lib/node/d1-sqlite';
import type { CmsEntry, ContentReader } from '../../src/lib/emdash-content';

const g = globalThis as unknown as { __sablyEnv: { SABLY_DB: SqliteD1Database }; __sablyLector: ContentReader };

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'virtual:sably-runtime') return { url: 'data:text/javascript,export const env = globalThis.__sablyEnv;', shortCircuit: true, format: 'module' };
    return next(specifier, context);
  },
  load(url, context, next) {
    const r = next(url, context);
    if (!/\/src\/lib\/(site|emdash-content)\.ts/.test(url) || r.source == null) return r;
    const source = (typeof r.source === 'string' ? r.source : Buffer.from(r.source as Uint8Array).toString('utf8'))
      .replaceAll('import.meta.env', '({PUBLIC_SITE_URL:"https://sably.co",SITE:"https://sably.co"})')
      .replaceAll('createContentRepository(liveReader,LIVE_OPTIONS)', '(globalThis.__sablyCms ??= createContentRepository(globalThis.__sablyLector))');
    return { ...r, source };
  },
});

const migracion = (nombre: string) => readFileSync(new URL(`../../migrations/${nombre}`, import.meta.url), 'utf8');

export async function prepararEntorno() {
  const { buildSeed } = await import('../../scripts/emdash-content.mjs');
  const { seed } = await buildSeed('full');
  const entries: Record<string, CmsEntry[]> = {};
  for (const [nombre, filas] of Object.entries(seed.content) as [string, { id: string; slug: string; status: string; data: Record<string, unknown> }[]][]) {
    entries[nombre] = filas.filter((f) => f.status === 'published').map((f) => {
      const data: Record<string, unknown> = { ...structuredClone(f.data), id: f.id, slug: f.slug, updatedAt: '2026-10-03T00:00:00Z' };
      for (const [k, v] of Object.entries(data)) if (Array.isArray(v) && typeof v[0] === 'string' && v[0].startsWith('$ref:')) data[k] = v[0].slice(5);
      return { id: f.slug, data };
    });
  }
  g.__sablyLector = {
    async entry(nombre, slug) { return { entry: entries[nombre]?.find((e) => e.id === slug) ?? null }; },
    async collection(nombre, q) {
      const todas = (entries[nombre] ?? []).filter((e) => Object.entries(q.where ?? {}).every(([k, v]) => (e.data as Record<string, unknown>)[k] === v));
      const desde = Number(q.cursor ?? 0), pagina = todas.slice(desde, desde + q.limit), hasMore = desde + pagina.length < todas.length;
      return { entries: pagina, hasMore, nextCursor: hasMore ? String(desde + pagina.length) : undefined };
    },
  };
  const db = new SqliteD1Database(':memory:');
  g.__sablyEnv = { SABLY_DB: db };
  return { db, migracion };
}
