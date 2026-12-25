import { MODO_GLOBAL, basePais } from '@/lib/modo-sitio';
import {courseSeo} from '../cms-indexability';
import { getContentRepository } from '@/lib/emdash-content';
import { cityRedirect, slugDeCiudad } from './city-redirect';
import type { PublicPageContext } from './types';

export async function load(Astro:PublicPageContext) {

const cms = await getContentRepository();

const country = await cms.getCountry(Astro.params.country ?? '');

if (!country) return new Response('Not found', {status:404});

// Hub de ciudad: consolidado en la portada del país (ver city-redirect).
if (!MODO_GLOBAL && country.cities.some(c => c.slug === slugDeCiudad(country.code, Astro.params.item))) return cityRedirect(Astro, `${basePais(country.code)}/`, slugDeCiudad(country.code, Astro.params.item));

const content = await cms.resolveCourseContent(Astro.params.item ?? '', country.code);

if (!content) {
  /* `/{país}/{categoría}/` no existe: la categoría vive en `/{país}/cursos/{categoría}/`. El blog
     enlazó la forma corta hasta el 5-dic-2026 y Google la tiene rastreada (404): 301 a la buena. */
  // Dominio nuevo (modo global): no hay formas antiguas que redirigir.
  if (MODO_GLOBAL) return new Response('Not found', {status:404});
  const category = await cms.getCategory(Astro.params.item ?? '');
  if (category && !category.externalUrl) return cityRedirect(Astro, `${basePais(country.code)}/cursos/${category.slug}/`);
  return new Response('Not found', {status:404});
}

Astro.locals.sablyContent = content.course.contentRef;

Astro.locals.sablySeo = courseSeo(content.course.seo,content.locale?.seo);

Astro.response.headers.set('X-Sably-Content-Source', 'emdash');
return {cms,country,content};
}
