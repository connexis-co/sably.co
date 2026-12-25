import type { MiddlewareHandler } from 'astro';
import redirectSource from '../../../public/_redirects?raw';
import { env } from './runtime-bindings';
import { invalidateNodePages } from './cache-provider';
import { createNodeRequestHandler } from './request-handler';
import { MODO_GLOBAL } from '../modo-sitio';

// sably.academy es un dominio nuevo: las redirecciones heredadas de sably.co no le aplican.
const handle = createNodeRequestHandler({ env, redirects: MODO_GLOBAL ? '' : redirectSource, invalidate: invalidateNodePages });

// Configured through EmDash's middleware.outer so redirects and setup protection
// run before CMS initialization and final headers include EmDash's response work.
export const onRequest: MiddlewareHandler = ({ request, locals }, next) => handle(request, next, locals);
