import { MODO_GLOBAL, basePais } from '@/lib/modo-sitio';
import { cmsImageUrl } from '@/lib/cms-media';
import { getContentRepository } from '@/lib/emdash-content';
import { categoryCover } from '@/lib/categories';
import { countryAlternates, breadcrumbSchema, faqSchema, courseListSchema, cursosParaListado } from '@/lib/seo';
import { respuestaDeCategoria } from '@/lib/respuesta-categoria';
import { SITE } from '@/lib/site';
import { faqsDeAreaGlobal, textosDeArea } from '@/lib/textos-globales';
import type { PublicPageContext } from './types';
import { conciseTitle } from '../seo-title';
import { monedasCobradas } from '@/lib/moneda-catalogo';

export async function load(Astro:PublicPageContext) {


const cms = await getContentRepository();

const country = await cms.getCountry(Astro.params.country!);

if (!country) return new Response('Not found', {status:404});

Astro.locals.sablyContent = country.contentRef;

// Una ficha de país de la base no manda en el título de una página para todos los países.
Astro.locals.sablySeo = MODO_GLOBAL ? undefined : country.seo;

const CATEGORIES = await cms.getCategories();

const INTERNAL_CATEGORIES = CATEGORIES.filter(c => !c.externalUrl);

const category = await cms.getCategory(Astro.params.category!);

if (!category || category.externalUrl) return new Response('Not found', {status:404});

Astro.locals.sablyContent = category.contentRef;

Astro.locals.sablySeo = category.seo;

const base = basePais(country.code);


/* El template añade "Online" al nombre; la categoría 'belleza-online' ya lo
   lleva en su `name`, así que sin esto el título salía «Belleza Online Online».
   Se limpia una vez y se usa en title, H1 y las FAQ (que van al FAQPage). El
   slug y el name «Belleza Online» de los chips del home no se tocan. */
const catName = category.name.replace(/\s+Online$/i, '');


const courses = (await cms.getCourses()).filter((c) => c.data.category === category.slug);

const bySubcategory = category.subcategories
  .map((sub) => ({
    sub,
    courses: courses.filter((c) => c.data.subcategory === sub.slug),
  }))
  .filter((g) => g.courses.length > 0);

const uncategorized = courses.filter(
  (c) => !category.subcategories.some((s) => s.slug === c.data.subcategory),
);


/* Precio de cada curso, el mismo de su ficha: alimenta el JSON-LD, la respuesta directa y la tabla. */
const listado = await cursosParaListado(courses, country, { url: Astro.url, locals: Astro.locals });

const respuesta = respuestaDeCategoria({ area: catName, pais: country, cursos: courses.filter((c) => listado.enVenta.has(c.id)), subcategorias: category.subcategories, precios: listado.precios });


const propio = textosDeArea(category.slug);

const faqs = MODO_GLOBAL ? propio?.faqs ?? faqsDeAreaGlobal(catName.toLowerCase()) : [
  {
    q: `¿Puedo aprender ${catName.toLowerCase()} online desde ${country.name}?`,
    a: `Sí. Los cursos de ${catName.toLowerCase()} de Sably son 100% online, con clases en video paso a paso que puedes ver a tu ritmo desde cualquier ciudad de ${country.name}.`,
  },
  {
    q: '¿Los cursos incluyen certificado?',
    a: 'Sí. Al completar cada curso, Hotmart emite un certificado digital de finalización.',
  },
  {
    q: '¿Cuánto cuestan los cursos?',
    a: `Los precios se muestran en ${await monedasCobradas(courses.map(c => c.id), country, Astro.locals)}. Cuando hay una campaña activa, el descuento se aplica automáticamente al inscribirte desde Sably.`,
  },
  {
    q: '¿Por cuánto tiempo tengo acceso?',
    a: 'El acceso es de por vida: pagas una sola vez y puedes repasar las clases cuando quieras.',
  },
];


const title = MODO_GLOBAL ? propio?.title ?? conciseTitle(`Cursos de ${catName} online en español`, [`Cursos de ${catName} online`]) : conciseTitle(`Cursos de ${catName} Online en ${country.name}`, [
  `Cursos de ${catName} en ${country.name}`,
]);

const description = MODO_GLOBAL ? propio?.description ?? `${category.description} Cursos online en español con certificado de finalización y acceso de por vida.` : `${category.description} Cursos online con certificado de finalización para ${country.name}, con acceso de por vida.`;


const schemas = [
  breadcrumbSchema([
    { name: 'Inicio', url: `${SITE.url}${base}/` },
    { name: 'Cursos', url: `${SITE.url}${base}/cursos/` },
    { name: category.name, url: `${SITE.url}${base}/cursos/${category.slug}/` },
  ]),
  faqSchema(faqs),
  // Carrusel de cursos: cada elemento lleva la ficha mínima (precio, duración,
  // proveedor) que Google pide para mostrar el listado como resultado rico.
  // Precio de la ficha y sin oferta en los cursos sin checkout.
  courseListSchema(listado.entradas),
];
return {cms,country,CATEGORIES,INTERNAL_CATEGORIES,category,base,catName,courses,bySubcategory,uncategorized,propio,faqs,title,description,schemas,respuesta,freshUntil:listado.freshUntil};
}
