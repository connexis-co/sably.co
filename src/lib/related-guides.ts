import { MODO_GLOBAL } from './modo-sitio';
import type {BlogPost,RichBlock} from './emdash-content';
import {indexableAtPath} from './cms-indexability';

const MAX_GUIDES=3;

/** Mantiene el precio y las tarjetas en el mercado que el editor enlazó.
 * Una guía general o con varios mercados conserva el país predeterminado.
 * La decisión depende del contenido publicado, sin geolocalizar la caché. */
export function mercadoDeGuia(
 post: Pick<BlogPost, 'richBody'>, siteUrl: string,
 countries: readonly {code: string}[], fallback: string,
): string {
 if (MODO_GLOBAL) return fallback; // manda el país de la visita
 const markets = new Set<string>();
 const origin = new URL(siteUrl).origin;
 for (const block of post.richBody ?? []) {
  if (!Array.isArray(block.markDefs)) continue;
  for (const mark of block.markDefs) {
   if (mark?._type !== 'link' || typeof mark.href !== 'string') continue;
   try {
    const url = new URL(mark.href, siteUrl);
    if (url.origin !== origin && url.origin !== 'https://sably.co') continue;
    const code = /^\/([a-z]{2})\/curso-de-[a-z0-9-]+\/?$/.exec(url.pathname)?.[1];
    if (code && countries.some(c => c.code === code)) markets.add(code);
   } catch { /* El enlace inválido no aporta un país. */ }
  }
 }
 return markets.size === 1 ? [...markets][0]! : fallback;
}

/** Course slugs a post links to through explicit `link` marks on this site. */
function linkedCourses(blocks:RichBlock[]|null,siteUrl:string):Set<string> {
 const origins=[new URL(siteUrl).origin,'https://sably.co'];
 const slugs=new Set<string>();
 for(const block of blocks??[]){
  const marks=Array.isArray(block.markDefs)?block.markDefs:[];
  for(const mark of marks as Record<string,unknown>[]){
   if(mark._type!=='link'||typeof mark.href!=='string')continue;
   try{const link=new URL(mark.href,siteUrl);const parts=link.pathname.split('/').filter(Boolean);if(!origins.includes(link.origin))continue;if(parts.length===2&&/^[a-z]{2}$/.test(parts[0]??''))slugs.add(parts[1]!);
    // Modo global: la ficha es `/{curso}/`.
    else if(MODO_GLOBAL&&parts.length===1)slugs.add(parts[0]!);}catch{/* not a URL */}
  }
 }
 return slugs;
}

/** Los cursos que enlaza la guía y, en el modo global, el que el editor eligió en «Curso relacionado». */
function cursosDeGuia(post:BlogPost,siteUrl:string):Set<string> {
 const slugs=linkedCourses(post.richBody,siteUrl);
 if(MODO_GLOBAL&&post.presentacion?.cursoRelacionado)slugs.add(post.presentacion.cursoRelacionado);
 return slugs;
}

/**
 * Reverse the editor's explicit course links; no guessed keyword/category associations.
 *
 * Posts that link to this course come first. When they are fewer than three,
 * posts that link to its cluster (`cluster`: pillar and specialisations, which
 * the editor set explicitly with `pillar`) fill the rest. The cluster is an
 * editorial relation, not a guess: «Qué es el microblading» links to the
 * microblading course and therefore belongs on its pillar «Cejas y pestañas».
 */
export function relatedGuides(posts:BlogPost[],courseSlug:string,siteUrl:string,cluster:readonly string[]=[]):BlogPost[] {
 const candidates=posts
  .filter(post=>indexableAtPath(post.seo,`/blog/${post.id}/`,siteUrl))
  .map(post=>({post,links:cursosDeGuia(post,siteUrl)}))
  .sort((a,b)=>b.post.data.publishedAt.getTime()-a.post.data.publishedAt.getTime());
 const direct=candidates.filter(c=>c.links.has(courseSlug));
 const related=candidates.filter(c=>!c.links.has(courseSlug)&&cluster.some(slug=>slug!==courseSlug&&c.links.has(slug)));
 return [...direct,...related].slice(0,MAX_GUIDES).map(c=>c.post);
}

/**
 * Courses in the same editorial cluster: its pillar (or itself, if it is the
 * pillar) and every course whose `pillar` points there. Excludes the course.
 */
export function clusterDeCurso(course:{id:string;data:{pillar?:string|null}},courses:readonly {id:string;data:{pillar?:string|null}}[]):string[] {
 const root=course.data.pillar||course.id;
 return courses.filter(c=>c.id!==course.id&&(c.id===root||c.data.pillar===root)).map(c=>c.id);
}

/** Courses a post links to, in reading order (the first one is the post's related course). */
export function cursosEnlazados(post:BlogPost,siteUrl:string):string[] {
 return [...cursosDeGuia(post,siteUrl)];
}

// En las guías generales, dar prioridad a prácticas concretas. Solo se muestran entradas
// publicadas que pasen los mismos controles de canónica e indexación que las demás.
const lecturasPorTema: Record<string, string[]> = {
 'mejores-oficios-para-aprender-online': ['que-es-el-microblading-guia-completa','tipos-de-soldadura-mig-tig-smaw','empezar-a-coser-en-casa'],
 'cuanto-cuesta-aprender-un-oficio-online': ['materiales-para-decorar-con-globos','como-hacer-velas-aromaticas-en-casa','como-sublimar-tazas-paso-a-paso'],
 'como-emprender-con-un-oficio-en-2026': ['como-hacer-velas-aromaticas-en-casa','materiales-para-decorar-con-globos','como-hacer-unas-acrilicas-paso-a-paso'],
};

/**
 * «Sigue leyendo» of a post: first guides that link to the same course, then the same category, then the newest.
 * Only indexable guides; never the post itself.
 */
export function guiasSugeridas(posts:BlogPost[],post:BlogPost,courseSlug:string|null,siteUrl:string,max:number):BlogPost[] {
 const candidates=posts
  .filter(p=>p.id!==post.id&&indexableAtPath(p.seo,`/blog/${p.id}/`,siteUrl))
  .sort((a,b)=>b.data.publishedAt.getTime()-a.data.publishedAt.getTime());
 const prioridades=lecturasPorTema[post.id]??[];
 const score=(p:BlogPost)=>prioridades.includes(p.id)?10-prioridades.indexOf(p.id):(courseSlug&&cursosDeGuia(p,siteUrl).has(courseSlug)?2:0)+(p.data.category===post.data.category?1:0);
 return candidates.map((p,i)=>({p,i,s:score(p)})).sort((a,b)=>b.s-a.s||a.i-b.i).slice(0,max).map(x=>x.p);
}

/** Every indexable guide, newest first: what a country home links to. */
export function guiasDePortada(posts:BlogPost[],siteUrl:string):BlogPost[] {
 return posts
  .filter(post=>indexableAtPath(post.seo,`/blog/${post.id}/`,siteUrl))
  .sort((a,b)=>b.data.publishedAt.getTime()-a.data.publishedAt.getTime());
}
