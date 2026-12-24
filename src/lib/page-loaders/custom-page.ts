import { getContentRepository } from '@/lib/emdash-content';
import { pagePathAvailable } from '@/lib/page-path';
import type { PublicPageContext } from './types';
import { rutaVisible } from '@/lib/modo-sitio';
import { paisDeLaPagina } from '@/lib/pais-visita';
export async function loadCustomPage(Astro:PublicPageContext) {
 const cms=await getContentRepository();const countries=await cms.getCountries();
 if(!pagePathAvailable(rutaVisible(Astro.url.pathname),countries.map(country=>country.code)))return null;
 const page=await cms.getPageByPath(rutaVisible(Astro.url.pathname));if(!page)return null;
 const country=countries.find(country=>country.code===paisDeLaPagina(Astro.locals))??countries[0];if(!country)return null;
 Astro.locals.sablyContent=page.contentRef;Astro.locals.sablySeo=page.seo;
 return {page,country};
}
export const pageNotFound=()=>new Response('Página no encontrada',{status:404,headers:{'X-Robots-Tag':'noindex, nofollow','Cache-Control':'no-store'}});
