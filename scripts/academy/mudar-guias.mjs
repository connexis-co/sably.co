#!/usr/bin/env node
/**
 * Prepara las guías de sably.co que se mudan a sably.academy: enlaces y áreas de este sitio, calendario e indexación.
 * No toca ninguna base: escribe un JSON que después aplica scripts/academy/aplicar-guias.py.
 *
 *   node scripts/academy/mudar-guias.mjs --origen blog-sablyco.json --plan plan-guias.json --sitio sitio.json --salida guias-listas.json
 *
 * plan: { "ahora": [slug…], "diarias": [slug…], "primera": ISO, "indexar": [slug…], "categorias": {slug: slugDeArea} }
 * sitio: { "cursos": [slug…], "categorias": {slug: nombre}, "paginas": [ruta…], "guias": [slug…] } (lo que ya está publicado)
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { HERMANOS, HUECO, adaptarValor, idDe, textoDe } from './contenido.mjs';

const DIA = 86_400_000;
const JSONES = ['body', 'faq_items', 'keyword_items', 'cover_image', 'card_image', 'keywords', 'faq'];

export function mudar({ origen, plan, sitio, ahora }) {
  const porSlug = new Map(origen.blog.map((g) => [g.slug, g]));
  const orden = [...plan.ahora, ...plan.diarias];
  const errores = [], quitados = [], guias = [];
  if (new Set(orden).size !== orden.length) errores.push('Hay guías repetidas en el plan');
  for (const s of plan.indexar) if (!orden.includes(s)) errores.push(`${s}: se quiere indexar y no está en el plan`);
  const areaDe = new Map(Object.entries(sitio.categorias).map(([slug, nombre]) => [nombre.toLowerCase(), slug]));
  const destinos = { cursos: new Set(sitio.cursos), categorias: new Set(Object.keys(sitio.categorias)), paginas: new Set(sitio.paginas), guias: new Set([...sitio.guias, ...orden]) };
  orden.forEach((slug, i) => {
    const g = porSlug.get(slug);
    if (!g) { errores.push(`${slug}: no está en sably.co`); return; }
    if (sitio.guias.includes(slug)) { errores.push(`${slug}: ya existe en sably.academy`); return; }
    const ya = i < plan.ahora.length;
    const fecha = ya ? ahora : new Date(Date.parse(plan.primera) + (i - plan.ahora.length) * DIA).toISOString();
    const datos = Object.fromEntries(origen.campos.filter((c) => !c.startsWith('source_') && g[c] !== null).map((c) => [c, JSONES.includes(c) ? JSON.parse(g[c]) : g[c]]));
    const area = plan.categorias[slug] ?? areaDe.get(String(g.category).toLowerCase());
    if (!sitio.categorias[area]) errores.push(`${slug}: sin área para «${g.category}»`);
    const primero = datos.body.flatMap((b) => b.markDefs ?? []).map((m) => /\/(curso-de-[a-z0-9-]+)\/?$/.exec(m.href ?? '')?.[1]).find((c) => destinos.cursos.has(c));
    const listo = adaptarValor({ ...datos, category: sitio.categorias[area], original_published_at: fecha, curso_relacionado: destinos.cursos.has(g.curso_relacionado) ? g.curso_relacionado : primero ?? null,
      cabecera: 'Heredar del panel', indice: 'Heredar del panel', publicidad: 'Heredar del panel' }, destinos, quitados);
    const visible = `${listo.title}\n${listo.description}\n${textoDe(listo.body)}\n${JSON.stringify(listo.faq_items ?? [])}`;
    if (HUECO.test(visible)) errores.push(`${slug}: texto sin terminar`);
    if (HERMANOS.test(JSON.stringify(listo)) || /sably\.co(?![\w-])/i.test(JSON.stringify(listo))) errores.push(`${slug}: nombra otro sitio de la casa`);
    const id = idDe(`guia:${slug}`);
    guias.push({ id, slug, status: ya ? 'published' : 'scheduled', fecha, revision: idDe(`revision:blog:${id}:${JSON.stringify(listo)}`), datos: listo,
      seo: { seo_title: g._seo?.seo_title ?? null, seo_description: g._seo?.seo_description ?? null, seo_no_index: plan.indexar.includes(slug) ? 0 : 1 } });
  });
  const corpus = JSON.stringify(guias.map((g) => g.datos));
  const medios = origen.media.filter((m) => corpus.includes(m.id) || corpus.includes(m.storage_key));
  return { errores, quitados, guias, medios };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const valor = (n) => args[args.indexOf(`--${n}`) + 1];
  const leer = (n) => JSON.parse(readFileSync(valor(n), 'utf8'));
  const r = mudar({ origen: leer('origen'), plan: leer('plan'), sitio: leer('sitio'), ahora: new Date().toISOString() });
  if (r.errores.length) { console.error(r.errores.join('\n')); process.exit(1); }
  writeFileSync(valor('salida'), JSON.stringify({ guias: r.guias, medios: r.medios }));
  console.log(`${r.guias.length} guías: ${r.guias.filter((g) => g.status === 'published').length} ahora, ${r.guias.filter((g) => g.status === 'scheduled').length} programadas (última ${r.guias.at(-1).fecha.slice(0, 10)}), ${r.guias.filter((g) => !g.seo.seo_no_index).length} para indexar, ${r.medios.length} fotos.`);
  console.log(`Enlaces que aquí no existen, quitados (queda el texto): ${JSON.stringify([...new Set(r.quitados)])}`);
}
