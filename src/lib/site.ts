import { MODO_GLOBAL, NOMBRE_SITIO, ORIGEN_SITIO } from './modo-sitio';

export const SITE = {
  name: NOMBRE_SITIO,
  url: import.meta.env.PUBLIC_SITE_URL || 'https://dev.sably.co',
  tagline: 'Aprende un oficio real. Emprende tu futuro.',
  description: MODO_GLOBAL
    ? 'Plataforma de educación online en español para aprender oficios: cursos en video de creadores independientes, con certificado de finalización y acceso de por vida, para Latinoamérica, España y Estados Unidos.'
    : 'Plataforma de educación online para aprender oficios en español en Latinoamérica: cursos seleccionados de creadores independientes, guías y vídeos gratuitos, y homologación de saberes con instituciones aliadas en Colombia.',
  /**
   * Las promociones NO viven aquí: están en `src/lib/promo.ts`, con ventana de
   * fechas, países y activación por URL. Antes había un `defaultCoupon: 'SABLY40'`
   * inventado que el checkout de Hotmart ignoraba, y un `offerEndsAt` fijo que
   * convertía la oferta en perpetua. Ver la cabecera de promo.ts.
   */
  /**
   * Perfiles REALES de la marca. El handle es `sably.academy` en las cuatro
   * redes; antes decía `sably.cursos`, que no es la cuenta.
   *
   * Comprobado contra la Graph API, no por HTTP: pedir el perfil con curl no
   * sirve de verificación porque Instagram devuelve 200 también para un
   * usuario inexistente y Facebook responde 400 a los clientes que no son
   * navegador. De hecho `sably.cursos` y `sably.academy` devuelven ambos 200
   * en YouTube y TikTok, así que el código de estado no distingue nada.
   *   GET /1384649245181822?fields=username  → "sably.academy"  (página FB)
   *   GET /17841407489758729?fields=username → "sably.academy"  (Instagram)
   * Confirmado por JP el 2026-08-13.
   *
   * Footer y el `sameAs` del schema filtran los vacíos, así que un perfil que
   * aún no exista se declara como '' en lugar de enlazar a un 404.
   */
  social: {
    instagram: 'https://www.instagram.com/sably.academy',
    tiktok: 'https://www.tiktok.com/@sably.academy',
    facebook: 'https://www.facebook.com/sably.academy',
    youtube: 'https://www.youtube.com/@sably.academy',
  },
  /* sably.academy no enlaza a ninguna otra web del mismo dueño. */
  filiales: MODO_GLOBAL ? [] : [
    {
      name: 'Academia de Belleza',
      url: 'https://academiadebelleza.edu.co',
      description: 'Nuestra academia especializada en belleza y estética',
    },
    {
      name: 'Curso de Globos Online',
      url: 'https://cursodeglobosonline.com',
      description: 'Nuestra escuela especializada en decoración con globos',
    },
  ],
  /**
   * Cifras REALES, no de marketing. `rating` y `reviews` se calculan de las
   * valoraciones públicas de los productos en Hotmart (hotmart-live.json, lo
   * refresca el job diario): al recapturar, estas cifras se actualizan solas.
   * Antes decía «15.000+ estudiantes» y «4.8»: números inventados que ninguna
   * fuente respaldaba.
   */
} as const;

/** Endpoint de leads: Fase 2 lo sirve el backend Laravel. */
export const LEADS_ENDPOINT = import.meta.env.PUBLIC_LEADS_ENDPOINT ?? '';
/** CDN de assets (Cloudflare R2). Vacío en dev → sirve desde /public. */
export const CDN_URL = import.meta.env.PUBLIC_CDN_URL ?? '';

const isDevelopmentSite = import.meta.env.SITE?.replace(/\/+$/, '') !== ORIGEN_SITIO;
export const GTM_ID = isDevelopmentSite ? '' : import.meta.env.PUBLIC_GTM_ID ?? '';
export const GA4_ID = isDevelopmentSite ? '' : import.meta.env.PUBLIC_GA4_ID ?? '';
export const META_PIXEL_ID = isDevelopmentSite ? '' : import.meta.env.PUBLIC_META_PIXEL_ID ?? '';
