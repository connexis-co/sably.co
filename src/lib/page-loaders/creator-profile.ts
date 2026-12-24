import { MODO_GLOBAL, basePais } from '@/lib/modo-sitio';
import { getContentRepository } from '@/lib/emdash-content';
import { readOperationalRatings } from '@/plugins/sably-operations/public';
import { env } from 'virtual:sably-runtime';
import { countryAlternates, breadcrumbSchema, itemListSchema } from '@/lib/seo';
import { SITE } from '@/lib/site';
import { creadorSchema, urlCreador } from '@/lib/creadores';
import type { PublicPageContext } from './types';

export async function load(Astro:PublicPageContext) {


const cms = await getContentRepository();
const ratings = await readOperationalRatings((env as unknown as {SABLY_DB:D1Database}).SABLY_DB, Astro.locals).catch(() => ({} as Awaited<ReturnType<typeof readOperationalRatings>>));
const valoracionReal = (slug:string) => ratings[slug] ?? null;

const [country, autor] = await Promise.all([cms.getCountry(Astro.params.country ?? ''), cms.getCreator(Astro.params.autor ?? '')]);

if (!country || !autor) return new Response('Not found', {status:404});

const cursos = (await cms.getCourses()).filter(c => autor.cursos.includes(c.id));

Astro.locals.sablyContent = autor.contentRef;

Astro.locals.sablySeo = autor.seo;

const base = basePais(country.code);


/* Media real de las valoraciones de SUS cursos, no una cifra de catálogo. */
const valoraciones = cursos
  .map((c) => valoracionReal(c.id))
  .filter((v): v is NonNullable<typeof v> => v !== null);

const media = valoraciones.length
  ? Math.round((valoraciones.reduce((s, v) => s + v.rating, 0) / valoraciones.length) * 10) / 10
  : null;

const totalValoraciones = valoraciones.reduce((s, v) => s + v.total, 0);


const title = `Cursos de ${autor.nombre} | Sably${MODO_GLOBAL ? '' : ` ${country.name}`}`;

const description = `${autor.nombre}: ${cursos.length} ${cursos.length === 1 ? 'curso online' : 'cursos online'} en ${MODO_GLOBAL ? 'español' : country.name}. ${autor.bio}`.slice(0, 158);

const url = urlCreador(SITE.url, country.code, autor.slug);


const schemas = [
  breadcrumbSchema([
    { name: 'Inicio', url: `${SITE.url}${base}/` },
    // No hay página «Creadores»: en el modo global la miga no se declara (en sably.co sigue como estaba).
    ...(MODO_GLOBAL ? [] : [{ name: 'Creadores', url: `${SITE.url}${base}/` }]),
    { name: autor.nombre, url },
  ]),
  // ProfilePage: datos REALES capturados de Hotmart (nombre, bio, foto). Da
  // atribución de autor a los LLMs y refuerza E-E-A-T. La entidad es `Person` u
  // `Organization` según lo que el creador declara (MasterClasses.La® es una
  // empresa) y lleva el mismo @id que el `creator` de cada Course. Sin
  // aggregateRating aquí (Google no lo usa); las notas reales viven en cada Course.
  {
    '@context': 'https://schema.org',
    '@type': 'ProfilePage',
    dateModified: autor.updatedAt,
    mainEntity: {
      ...creadorSchema(autor, url),
      ...(autor.bio ? { description: autor.bio } : {}),
      ...(autor.foto ? { image: new URL(autor.foto,SITE.url).href } : {}),
    },
  },
  // Sus cursos como ItemList: asocia al creador con su catálogo real.
  itemListSchema(cursos.map((c) => ({ name: c.data.title, url: `${SITE.url}${base}/${c.id}/` }))),
];
return {cms,country,autor,cursos,base,valoraciones,media,totalValoraciones,title,description,schemas};
}
