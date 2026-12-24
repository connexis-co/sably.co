import { MODO_GLOBAL, basePais, rutaPais } from '@/lib/modo-sitio';
import {courseSeo,indexableAtPath} from './cms-indexability';
import { normalizePagePath, pagePathAvailable } from './page-path';
import { getContentRepository, type CmsMeta } from './emdash-content';
import { SITE, CDN_URL } from './site';
import { courseWatch } from './course-watch';
import { cmsImageUrl } from './cms-media';
import { courseCover } from './categories';
import { blogCover } from './blog';

export interface UrlEntry {
  loc: string;
  /** ISO 8601. Señal de frescura para el re-crawl (IndexNow/Bing/Google). Es
      la fecha real del último cambio del contenido: ver fechaDe(). */
  lastmod: string;
  /** Foto principal de la ficha o la guía, absoluta (solo en el modo global). */
  imagen?: string;
  /** Extensión de vídeo. Solo en las páginas donde el vídeo se reproduce. */
  video?: VideoEntry;
}

export interface VideoEntry {
  titulo: string;
  descripcion: string;
  /** Absoluta. */
  miniatura: string;
  /** Absoluta, al MP4. */
  contenido: string;
  /** Segundos. Google la rechaza si pasa de 8 horas. */
  duracion: number;
  /** ISO 8601. */
  publicado: string;
}

/** El texto del curso va dentro del XML: sin escapar, un `&` rompe el sitemap. */
const xml = (s: string): string =>
  s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');


// Only real CMS timestamps are emitted. No build-time/git fallback can pretend
// a content update occurred when a Worker is redeployed.
const latest = (entries: Pick<CmsMeta,'updatedAt'>[]): string => entries.map(e=>e.updatedAt).sort().at(-1) ?? '';
const u = (path:string,lastmod:string):UrlEntry=>({loc:`${SITE.url}${path}`,lastmod});
const indexable = (entry:CmsMeta):boolean => !entry.seo?.noIndex;
const preferred = (entry:CmsMeta,path:string):boolean => indexableAtPath(entry.seo,path,SITE.url);
/** Una URL por página: en el modo global los ocho países comparten la misma ruta y basta con uno. */
const unaPorRuta = <T>(countries:T[]):T[] => MODO_GLOBAL?countries.slice(0,1):countries;
export async function sitemapNames():Promise<string[]> {
 if(MODO_GLOBAL)return ['pages','categorias','blog','cursos'];
 const countries=await (await getContentRepository()).getCountries();
 return ['pages','categorias','blog','videos',...countries.filter(indexable).map(c=>`cursos-${c.code}`)];
}
export async function pagesUrls():Promise<UrlEntry[]> {
 const cms=await getContentRepository();
 const [countries,courses,posts,pages,programs,creators]=await Promise.all([cms.getCountries(),cms.getCourses(),cms.getBlogPosts(),cms.getPages(),cms.getPrograms(),cms.getCreators()]);
 const urls:UrlEntry[]=[];
 for(const country of unaPorRuta(countries.filter(indexable))){
  const lastmod=latest([country,...courses]);
  for(const path of [`${basePais(country.code)}/`,`${basePais(country.code)}/cursos/`])if(preferred(country,path))urls.push(u(path,lastmod));
  for(const creator of creators.filter(c=>c.cursos.length>0&&preferred(c,`${basePais(country.code)}/creadores/${c.slug}/`))) urls.push(u(`${basePais(country.code)}/creadores/${creator.slug}/`,latest([creator,...courses.filter(c=>creator.cursos.includes(c.id))])));
 }
 for(const page of pages.filter(page=>pagePathAvailable(page.path,countries.map(country=>country.code)))) {
  const path=normalizePagePath(page.path)!;
  if(preferred(page,path))urls.push(u(path,page.updatedAt));
 }
 if(!MODO_GLOBAL)for(const program of programs.filter(p=>preferred(p,`/homologaciones/${p.slug}/`))) urls.push(u(`/homologaciones/${program.slug}/`,program.updatedAt));
 if(!MODO_GLOBAL&&programs.length) urls.push(u('/homologaciones/',latest(programs)));
 const watchCourses=courses.filter(course=>courseWatch(course,SITE.url,CDN_URL));
 if(watchCourses.length) urls.push(u('/videos/',latest(watchCourses)));
 if(!MODO_GLOBAL)urls.push(u('/sitemap/',latest([...countries,...courses,...posts,...pages,...programs])));
 return urls;
}
export async function categoriasUrls():Promise<UrlEntry[]> {
 const cms=await getContentRepository();const [countries,categories,courses]=await Promise.all([cms.getCountries(),cms.getCategories(),cms.getCourses()]);
 return categories.filter(c=>!c.externalUrl&&indexable(c)).flatMap(category=>unaPorRuta(countries.filter(indexable)).filter(country=>preferred(category,`${basePais(country.code)}/cursos/${category.slug}/`)).map(country=>u(`${basePais(country.code)}/cursos/${category.slug}/`,latest([category,...courses.filter(c=>c.data.category===category.slug)]))));
}
export async function cursosUrls(countryCode:string):Promise<UrlEntry[]> {
 const cms=await getContentRepository();const [country,courses,locales]=await Promise.all([cms.getCountry(countryCode),cms.getCourses(),cms.getCourseLocales()]);
 if(!country || !indexable(country)) return [];
 return courses.filter(c=>!/PENDIENTE/i.test(c.data.hotmartUrl)).flatMap(course=>{
  const variant=locales.find(l=>l.data.course===course.id&&(MODO_GLOBAL||l.data.country===countryCode));
  const path=rutaPais(countryCode,`/${course.id}/`);
  if(!indexableAtPath(courseSeo(course.seo,variant?.seo),path,SITE.url))return [];
  const entry=u(path,latest([course,...(variant?[variant]:[])]));
  if(MODO_GLOBAL)entry.imagen=absoluta(cmsImageUrl(course.coverImage)??courseCover(course.id,course.data.category));
  return [entry];
 });
}
export async function videosUrls():Promise<UrlEntry[]> {
 const courses=await (await getContentRepository()).getCourses();
 return courses.flatMap(course=>{
  const video=courseWatch(course,SITE.url,CDN_URL);
  return video?[{...u(video.path,course.updatedAt),video:{titulo:video.title,descripcion:video.description,miniatura:video.thumbnail,contenido:video.contentUrl,duracion:video.seconds,publicado:video.uploadedAt}}]:[];
 });
}
export async function blogUrls():Promise<UrlEntry[]> {
 const posts=(await (await getContentRepository()).getBlogPosts()).filter(post=>preferred(post,`/blog/${post.id}/`));
 return [...(posts.length?[u('/blog/',latest(posts))]:[]),...posts.map(post=>({...u(`/blog/${post.id}/`,post.updatedAt),...(MODO_GLOBAL?{imagen:absoluta(cmsImageUrl(post.coverImage)??blogCover(post.data.category,'hero'))}:{})}))];
}
// Legacy discovery endpoint, excluded from the canonical sitemap index.
// Previously advertised noindex city hubs; it now returns their consolidated targets.
export const SITEMAPS_TEMPORALES=['temporal-ciudades-noindex'];
export async function ciudadesNoindexUrls():Promise<UrlEntry[]> {
 const cms=await getContentRepository();const [countries,categories]=await Promise.all([cms.getCountries(),cms.getCategories()]);
 if(MODO_GLOBAL)return [];
 return countries.filter(indexable).flatMap(country=>[
  ...[`${basePais(country.code)}/`,`${basePais(country.code)}/cursos/`].filter(path=>preferred(country,path)).map(path=>u(path,country.updatedAt)),
  ...categories.filter(category=>!category.externalUrl&&preferred(category,`${basePais(country.code)}/cursos/${category.slug}/`)).map(category=>u(`${basePais(country.code)}/cursos/${category.slug}/`,latest([country,category]))),
 ]);
}

const absoluta=(url:string):string=>new URL(url,SITE.url).href;

export function renderUrlset(urls: UrlEntry[]): string {
  const body = urls
    .map((x) => {
      const v = x.video
        ? `<video:video>` +
          `<video:thumbnail_loc>${xml(x.video.miniatura)}</video:thumbnail_loc>` +
          `<video:title>${xml(x.video.titulo)}</video:title>` +
          `<video:description>${xml(x.video.descripcion)}</video:description>` +
          `<video:content_loc>${xml(x.video.contenido)}</video:content_loc>` +
          `<video:duration>${x.video.duracion}</video:duration>` +
          `<video:publication_date>${x.video.publicado}</video:publication_date>` +
          `<video:family_friendly>yes</video:family_friendly>` +
          `<video:requires_subscription>no</video:requires_subscription>` +
          `</video:video>`
        : '';
      return `<url><loc>${xml(x.loc)}</loc>${x.lastmod ? `<lastmod>${xml(x.lastmod)}</lastmod>` : ''}${x.imagen ? `<image:image><image:loc>${xml(x.imagen)}</image:loc></image:image>` : ''}${v}</url>`;
    })
    .join('');
  return (
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" ` +
    (urls.some((x) => x.imagen) ? `xmlns:image="http://www.google.com/schemas/sitemap-image/1.1" ` : '') +
    `xmlns:video="http://www.google.com/schemas/sitemap-video/1.1">${body}</urlset>`
  );
}
