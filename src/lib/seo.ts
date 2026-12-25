import { HOST_SITIO, MODO_GLOBAL, basePais } from '@/lib/modo-sitio';
import { getLiveSiteSettings } from './live-site-settings';
import { env } from 'virtual:sably-runtime';
import { DEFAULT_COUNTRY, type Country } from './countries';
import { readUpcomingPromos } from '@/plugins/sably-operations/public';
import { SITE } from './site';
import { creatorDelCurso } from './creadores';
import { getCountries, type Course } from './emdash-content';
import { ofertaParaMarcado } from './oferta-marcado';
import { cotizarCurso, plazoMasCorto, type ContextoPrecio } from './precio-hoy';
import type { PrecioTarjeta } from './precio-tarjeta';
import {verifiedReviewMarkup,type VerifiedReviews} from './verified-course-reviews';
import { fechaColombia } from './fecha-promo';
import { duracionCurso } from './duracion';

export interface HreflangAlternate {
  hreflang: string;
  href: string;
}

/**
 * Genera alternates hreflang para páginas que existen en todos los países
 * (home país, categoría, curso). `pathAfterCountry` NO incluye el código de país.
 * Las city landings no llevan hreflang (no mapean 1:1 entre países).
 */
export async function countryAlternates(pathAfterCountry: string): Promise<HreflangAlternate[]> {
  if (MODO_GLOBAL) return []; // una sola URL por página: no hay versiones por país
  const COUNTRIES = await getCountries();
  const clean = pathAfterCountry.startsWith('/') ? pathAfterCountry : `/${pathAfterCountry}`;
  const alternates: HreflangAlternate[] = COUNTRIES.map((c) => ({
    hreflang: c.hreflang,
    href: `${SITE.url}${basePais(c.code)}${clean}`,
  }));
  if (COUNTRIES.some(c => c.code === DEFAULT_COUNTRY)) alternates.push({
    hreflang: 'x-default',
    href: `${SITE.url}/${DEFAULT_COUNTRY}${clean}`,
  });
  return alternates;
}

interface BreadcrumbItem {
  name: string;
  url: string;
}

export function breadcrumbSchema(items: BreadcrumbItem[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: item.name,
      item: item.url,
    })),
  };
}

/** Largo a partir del cual Google corta el título en el resultado (~600 px). */
export const LIMITE_TITULO = 60;

/**
 * Añade « | Sably» al <title> cuando cabe.
 *
 * La marca en el título es una de las fuentes que Google usa para el nombre del
 * sitio y la que citan los LLM tal cual, pero solo 13 de 968 fichas de país la
 * llevaban. Se añade únicamente si el título no la nombra ya y el resultado
 * queda en ≤60 caracteres: pasado ese largo Google la corta igual, y recortar
 * el título para hacerle sitio le quitaría keywords.
 */
export function conMarca(titulo: string): string {
  const t = titulo.trim();
  if (/sably/i.test(t)) return t;
  const conSufijo = `${t} | ${SITE.name}`;
  return conSufijo.length <= LIMITE_TITULO ? conSufijo : t;
}

/** `creator` y `provider` del Course con el mismo nodo: quien hizo el curso es quien lo imparte. */
function creadorComoProveedor(creador: { creator?: { '@id'?: string } | { '@id'?: string }[] }) {
  if (!creador.creator) return {};
  const ref = (n: { '@id'?: string }) => (n['@id'] ? { '@id': n['@id'] } : n);
  const provider = Array.isArray(creador.creator) ? creador.creator.map(ref) : ref(creador.creator);
  return { provider, ...creador };
}

export async function organizationSchema() {
  const [COUNTRIES, settings] = await Promise.all([getCountries(), getLiveSiteSettings()]);
  return {
    '@context': 'https://schema.org',
    // EducationalOrganization es más específico que Organization y es lo que
    // Google espera como `provider` de un Course.
    '@type': ['Organization', 'EducationalOrganization'],
    '@id': `${SITE.url}/#organization`,
    name: settings.title || SITE.name,
    alternateName: MODO_GLOBAL ? 'Sably' : 'Sably Cursos Online',
    // La raíz del dominio, no /co/: Google solo admite nombres de sitio a nivel de
    // dominio y la URL debe ser la misma en todas las homes. Que la raíz redirija a
    // /co/ está previsto en su guía: el nombre de sitio sigue al destino.
    url: `${SITE.url}/`,
    description: SITE.description,
    slogan: settings.tagline || SITE.tagline,
    // Fecha publicada en /nosotros/.
    ...(MODO_GLOBAL ? { foundingDate: '2021' } : {}),
    logo: {
      '@type': 'ImageObject',
      // PNG 512px: Google exige ≥112x112 y prefiere raster sobre el SVG del favicon.
      url: settings.logo?.url ? new URL(settings.logo.url, SITE.url).href : `${SITE.url}/icon-512.png`,
      caption: settings.logo?.alt || settings.title || SITE.name,
    },
    // Solo perfiles que existen: un sameAs a un 404 es peor que no declararlo.
    sameAs: Object.values(settings.social ?? SITE.social).filter(Boolean),
    // El área servida sale de los países que el sitio realmente publica, no de
    // una lista aspiracional.
    areaServed: COUNTRIES.map((c) => ({ '@type': 'Country', name: c.name })),
  };
}

interface FaqEntry {
  q: string;
  a: string;
}

export function faqSchema(faqs: FaqEntry[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faqs.map((f) => ({
      '@type': 'Question',
      name: f.q,
      acceptedAnswer: { '@type': 'Answer', text: f.a },
    })),
  };
}

interface CourseSchemaInput {
  /** Quien da las clases, solo con fuente (`docenteReal`). Dos personas en un mismo nombre no se declaran. */
  docente?: { nombre: string; titulo: string } | null;
  title: string;
  description: string;
  /**
   * URL CANÓNICA de la ficha: la del país también en la variante de ciudad.
   * De ella salen `@id`, `offers.url` y la `location` del CourseInstance, así
   * que el nodo sale idéntico en la ficha de país y en sus 37 de ciudad, que es
   * lo que pide Google para páginas duplicadas que canonizan a otra.
   */
  url: string;
  image?: string;
  /** `null` cuando la ficha no pudo leer el precio en Hotmart: sin `Offer` (nunca un importe de relleno). */
  price: number | null;
  priceCurrency: string;
  /**
   * Fin (ms) del precio con cupón cuando `price` es ese importe. Sale como
   * `priceValidUntil`. Si la campaña siguiente empalma con el mismo cupón y el
   * mismo porcentaje, el final de la última (`finDelTramo`). Sin promoción o sin
   * fecha no se emite: el precio de lista no tiene un final conocido.
   */
  priceValidUntil?: number | null;
  /**
   * `false` cuando el curso todavía no tiene checkout.
   *
   * Sin producto no hay nada que ofertar: emitir un `Offer` con precio y
   * `InStock` para algo que no se puede comprar es marcado que no describe la
   * página, y puede pintar un resultado enriquecido con un precio que no lleva
   * a ninguna parte.
   */
  comprable?: boolean;
  /**
   * Creadores reales del curso (relación del CMS o autor publicado en Hotmart),
   * cada uno con la URL de su página en el país de la ficha. Vacío o ausente
   * cuando no consta ninguno: no se emite `creator` antes que inventarlo.
   */
  creators?: { slug: string; nombre: string; bio?: string; url: string }[];
  category: string;
  /** Duración real de vídeo en ISO 8601 (src/lib/duracion.ts). `null`: no se declara. */
  workload: string | null;
  /** `learnings` del curso → `teaches`, que Google muestra en Course Info. */
  teaches?: string[];
  level?: string;
  /** Títulos de los módulos → temario. */
  syllabus?: string[];
  datePublished?: string;
  /** First-party reviews, also rendered visibly; never Hotmart/catalog scores. */
  verifiedReviews?: VerifiedReviews;
}

/** Traduce el nivel del catálogo al vocabulario que entiende Google. */
const NIVEL: Record<string, string> = {
  Principiante: 'Beginner',
  Intermedio: 'Intermediate',
  Avanzado: 'Advanced',
  'Todos los niveles': 'Beginner',
};

/**
 * Ficha del curso como Product + Course.
 *
 * Course solo ya no pinta precio en el resultado de Google en español; el
 * fragmento de producto sí, y lo admite para páginas donde el producto no se
 * compra en el propio sitio (aquí el pago va a Hotmart). No se aspira a
 * merchant listing: por eso no hay `seller`, `shippingDetails` ni política de
 * devoluciones, y tampoco `brand`, porque la marca del curso es su productor y
 * no Sably. Todo lo de Course (temario, credencial, CourseInstance) se conserva
 * para Bing y los asistentes.
 *
 * Un curso sin checkout («Próximamente») se queda en Course a secas: Google
 * exige en Product uno de offers, review o aggregateRating, y aquí no hay
 * ninguno, así que un Product vacío sería un elemento no válido en GSC.
 */
export function courseSchema(c: CourseSchemaInput) {
  /* Sin precio leído no hay Offer, y un Product sin offers, review ni aggregateRating no es válido. */
  const conOferta = c.comprable !== false && c.price !== null;
  return {
    '@context': 'https://schema.org',
    '@type': conOferta ? ['Product', 'Course'] : 'Course',
    '@id': `${c.url}#curso`,
    name: c.title,
    description: c.description,
    url: c.url,
    ...(c.image ? { image: [c.image] } : {}),
    // Quién hizo el curso, con el mismo @id que el ProfilePage de su página.
    // `provider` es quien publica e imparte el curso: el creador, no Sably, que
    // solo lo recomienda y se financia con una comisión. Sin creador conocido no
    // se declara antes que atribuírselo a Sably.
    ...creadorComoProveedor(creatorDelCurso(c.creators)),
    // Sin `instructor`: no hay un dato verificado de quién dicta cada curso
    // (el del contenido era de relleno). El creador real va en `creator`.
    about: c.category,
    ...(c.teaches?.length ? { teaches: c.teaches } : {}),
    ...(c.level && NIVEL[c.level] ? { educationalLevel: NIVEL[c.level] } : {}),
    ...(c.syllabus?.length
      ? {
          syllabusSections: c.syllabus.map((title, i) => ({
            '@type': 'Syllabus',
            name: title,
            position: i + 1,
          })),
        }
      : {}),
    // La credencial es del producto de Hotmart: sin checkout no hay curso que
    // terminar ni documento que emitir, así que no se declara.
    ...(c.comprable === false
      ? {}
      : {
          educationalCredentialAwarded: {
            '@type': 'EducationalOccupationalCredential',
            name: 'Certificado digital de finalización',
            credentialCategory: 'Certificate',
          },
        }),
    ...(c.workload ? { timeRequired: c.workload } : {}),
    // Solo se declara «sin requisitos» donde es cierto: un curso marcado como
    // Intermedio o Avanzado sí parte de una base.
    ...(c.level === 'Principiante' || c.level === 'Todos los niveles'
      ? { coursePrerequisites: 'Sin requisitos previos' }
      : {}),
    isAccessibleForFree: false,
    ...(c.datePublished ? { datePublished: c.datePublished } : {}),
    ...(c.verifiedReviews ? verifiedReviewMarkup(c.verifiedReviews) : {}),
    ...(!conOferta
      ? {}
      : {
          offers: {
            '@type': 'Offer',
            price: c.price,
            priceCurrency: c.priceCurrency,
            ...(c.priceValidUntil ? { priceValidUntil: fechaColombia(c.priceValidUntil) } : {}),
            availability: 'https://schema.org/InStock',
            category: 'Paid',
            url: c.url,
          },
        }),
    hasCourseInstance: {
      '@type': 'CourseInstance',
      courseMode: 'Online',
      ...(c.workload ? { courseWorkload: c.workload } : {}),
      location: { '@type': 'VirtualLocation', url: c.url },
      ...(c.docente ? { instructor: { '@type': 'Person', name: c.docente.nombre, ...(c.docente.titulo ? { jobTitle: c.docente.titulo } : {}) } } : {}),
    },
    inLanguage: 'es',
    availableLanguage: ['es'],
  };
}

interface CourseListEntry {
  name: string;
  url: string;
  description: string;
  /** `null` cuando no hay nada que ofertar (curso sin checkout o sin precio leído): sin `offers`. */
  price: number | null;
  priceCurrency: string;
  /** Fin (ms) del precio con cupón, igual que en la ficha; `null` sin cupón o sin cierre. */
  priceValidUntil: number | null;
  /** Duración real de vídeo en ISO 8601; `null` sin medición. */
  workload: string | null;
}

/**
 * Entradas del listado a partir de los cursos, con las mismas reglas que la ficha.
 *
 * - Precio y moneda: la cotización de la ficha (`cotizarCurso`), en modo tarjeta,
 *   que es también lo que pinta cada tarjeta. Antes se leía la captura de octubre
 *   (`hotmart_precio`) y el 22-dic-2026 636 de 848 importes no coincidían con su
 *   ficha: 163.800 COP donde se cobraban 90.839, o USD donde se cobra en MXN.
 * - Cursos con `hotmartUrl` PENDIENTE: sin precio, porque no hay checkout y un
 *   Offer InStock describiría algo que no se puede comprar.
 * - URL canónica del país.
 *
 * Devuelve también el precio de cada curso (para pintarlo en la página: lo
 * visible y el marcado salen de la misma lectura), cuáles están en venta y hasta
 * cuándo vale el precio más corto, para que la página no viva en caché más que
 * sus cifras.
 */
export async function cursosParaListado(cursos: readonly Course[], country: Country, ctx: ContextoPrecio) {
  const proximas = await readUpcomingPromos((env as unknown as { SABLY_DB: D1Database }).SABLY_DB).catch(() => []);
  const precios = new Map<string, PrecioTarjeta | null>();
  const enVenta = new Set<string>();
  let freshUntil: number | null = null;
  const entradas = await Promise.all(cursos.map(async (course): Promise<CourseListEntry> => {
    const cotizacion = await cotizarCurso(course, country, ctx, 'tarjeta');
    const oferta = ofertaParaMarcado(cotizacion, proximas);
    freshUntil = plazoMasCorto(freshUntil, cotizacion.freshUntil);
    precios.set(course.id, oferta?.precio ?? null);
    const enPausa = 'ventaPausada' in cotizacion && cotizacion.ventaPausada === true;
    if (!cotizacion.sinProducto && !enPausa) enVenta.add(course.id);
    return {
      name: course.data.title,
      url: `${SITE.url}${basePais(country.code)}/${course.id}/`,
      description: course.data.shortDescription,
      price: oferta?.precio.hoy ?? null,
      priceCurrency: cotizacion.currency,
      priceValidUntil: oferta?.validaHasta ?? null,
      workload: duracionCurso.iso(course.id),
    };
  }));
  return { entradas, precios, enVenta, freshUntil: freshUntil as number | null };
}

/**
 * Listado de cursos en formato "resumen": ItemList de Course con la ficha
 * mínima que pide Google para el carrusel de cursos. Es el marcado propio de
 * las páginas de categoría, distinto del ItemList genérico de enlaces.
 */
export function courseListSchema(cursos: CourseListEntry[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    numberOfItems: cursos.length,
    itemListElement: cursos.map((c, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      item: {
        '@type': 'Course',
        name: c.name,
        description: c.description,
        url: c.url,
        ...(c.price === null
          ? {}
          : {
              offers: {
                '@type': 'Offer',
                price: c.price,
                priceCurrency: c.priceCurrency,
                ...(c.priceValidUntil ? { priceValidUntil: fechaColombia(c.priceValidUntil) } : {}),
                availability: 'https://schema.org/InStock',
                category: 'Paid',
                url: c.url,
              },
            }),
        hasCourseInstance: {
          '@type': 'CourseInstance',
          courseMode: 'Online',
          ...(c.workload ? { courseWorkload: c.workload } : {}),
        },
      },
    })),
  };
}

interface ListItem {
  name: string;
  url: string;
}

/**
 * Listado ordenado de enlaces.
 *
 * En páginas de catálogo le dice a Google que esto es una lista y no prosa,
 * lo que habilita los enlaces de sitio bajo el resultado.
 */
export function itemListSchema(items: ListItem[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    numberOfItems: items.length,
    itemListElement: items.map((it, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: it.name,
      url: it.url,
    })),
  };
}

/**
 * Identidad del sitio para la home de cada país.
 *
 * Es lo que alimenta el nombre del sitio en el resultado: Google muestra
 * «Sably» en vez de «sably.co» cuando encuentra este marcado en la raíz.
 *
 * La `url` es la raíz del dominio e IDÉNTICA en las 8 homes: Google no admite
 * nombres de sitio a nivel de subdirectorio y pide los mismos datos en todas
 * las variantes de la home. Antes cada una declaraba su /xx/ con el mismo @id,
 * o sea ocho definiciones distintas de un único sitio.
 *
 * `alternateName` recoge cómo se nombra la marca fuera de aquí: «Sably Academy»
 * es el canal real de YouTube (@sably.academy), que posiciona para «sably».
 *
 * No lleva `SearchAction`: Google retiró la caja de búsqueda de resultados en
 * noviembre de 2023 y el sitio no tiene buscador, así que declararla sería
 * marcado que no describe nada.
 */
export function websiteSchema() {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    '@id': `${SITE.url}/#website`,
    name: SITE.name,
    alternateName: MODO_GLOBAL ? ['Sably', HOST_SITIO] : ['Sably Cursos Online', 'Sably Academy', HOST_SITIO],
    url: `${SITE.url}/`,
    description: SITE.description,
    inLanguage: 'es',
    publisher: { '@id': `${SITE.url}/#organization` },
  };
}

interface VideoInput {
  /** Título del vídeo. No el del curso a secas: describe lo que se ve. */
  name: string;
  description: string;
  /** Absoluta. Google rechaza las relativas. */
  thumbnailUrl: string;
  /** ISO 8601, la fecha real de subida. */
  uploadDate: string;
  /** ISO 8601 de duración: PT40S. Es la que pinta la insignia de tiempo. */
  duration: string;
  /** URL directa al MP4. */
  contentUrl: string;
  /** Página donde se reproduce. */
  pageUrl: string;
}

/**
 * Ficha de vídeo.
 *
 * Solo se emite cuando el vídeo existe de verdad en la página: Google exige que
 * el vídeo sea el contenido principal de ese punto de la página y penaliza
 * declarar uno que no se puede reproducir.
 *
 * `duration` y `uploadDate` salen del archivo real (ver course-videos.ts), no
 * del frontmatter del curso: la fecha de publicación del curso no es cuándo se
 * subió el vídeo, y una duración inventada rompe la insignia del resultado.
 */
export function videoSchema(v: VideoInput) {
  return {
    '@context': 'https://schema.org',
    '@type': 'VideoObject',
    name: v.name,
    description: v.description,
    thumbnailUrl: [v.thumbnailUrl],
    uploadDate: v.uploadDate,
    duration: v.duration,
    contentUrl: v.contentUrl,
    '@id': `${v.pageUrl}#video`,
    url: v.pageUrl,
    mainEntityOfPage: {'@type':'WebPage','@id':v.pageUrl},
    inLanguage: 'es',
    isFamilyFriendly: true,
    publisher: { '@id': `${SITE.url}/#organization` },
  };
}
