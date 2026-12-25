import { LUGAR_GLOBAL, MODO_GLOBAL, basePais } from '@/lib/modo-sitio';
import { temporadaCatalogo } from '../catalogo-temporada';
import { getContentRepository } from '@/lib/emdash-content';
import { countryAlternates, breadcrumbSchema, conMarca, faqSchema, itemListSchema } from '@/lib/seo';
import { SITE } from '@/lib/site';
import { textosGlobales } from '@/lib/textos-globales';
import type { PublicPageContext } from './types';

export async function load(Astro:PublicPageContext) {


const cms = await getContentRepository();

const country = await cms.getCountry(Astro.params.country!);

if (!country) return new Response('Not found', {status:404});

Astro.locals.sablyContent = country.contentRef;

// Una ficha de país de la base no manda en el título de una página para todos los países.
Astro.locals.sablySeo = MODO_GLOBAL ? undefined : country.seo;

const CATEGORIES = await cms.getCategories();

const INTERNAL_CATEGORIES = CATEGORIES.filter(c => !c.externalUrl);

const base = basePais(country.code);

const courses = await cms.getCourses();
const creators = (await cms.getCreators()).filter(creator => creator.cursos.length > 0);


const byCategory = INTERNAL_CATEGORIES.map((cat) => ({
  cat,
  courses: courses.filter((c) => c.data.category === cat.slug),
})).filter((g) => g.courses.length > 0);


/* Sin cifra y sin «catálogo»: el título decía «Catálogo de 120+ cursos» cuando
   se pueden comprar 112, y Sably no se presenta como catálogo. La marca entra
   en los 8 países (≤60, ver conMarca). */
const title = MODO_GLOBAL ? textosGlobales?.cursos?.title ?? conMarca('Todos los cursos online en español') : conMarca(`Todos los cursos online en ${country.name}`);

const temporada = MODO_GLOBAL ? null : temporadaCatalogo(country.code, country.name);
const description = MODO_GLOBAL
  ? textosGlobales?.cursos?.description ?? `Todos los cursos online de Sably en español: oficios, gastronomía, moda, belleza y emprendimiento. Con certificado de finalización, para ${LUGAR_GLOBAL}.`
  : temporada?.descripcion ?? `Explora todos los cursos online de Sably disponibles en ${country.name}: oficios, gastronomía, moda, emprendimiento y más. Con certificado de finalización.`;


const schemas = [
  breadcrumbSchema([
    { name: 'Inicio', url: `${SITE.url}${base}/` },
    { name: 'Cursos', url: `${SITE.url}${base}/cursos/` },
  ]),
  // Marca la página como listado: habilita los enlaces de sitio bajo el
  // resultado en vez de un único enlace azul.
  ...(textosGlobales?.cursos?.faqs?.length ? [faqSchema(textosGlobales.cursos.faqs)] : []),
  itemListSchema(
    byCategory.map((g) => ({ name: g.cat.name, url: `${SITE.url}${base}/cursos/${g.cat.slug}/` })),
  ),
];
return {temporada,cms,country,CATEGORIES,INTERNAL_CATEGORIES,base,courses,creators,byCategory,title,description,schemas};
}
