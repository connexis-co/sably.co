import { HOST_SITIO, MODO_GLOBAL } from './modo-sitio';

export interface LegacyRedirectRule {
  pattern: RegExp;
  parameters: string[];
  destination: string;
  status: 301 | 302;
}

const escapeRegex = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const PARAMETER = /:([A-Za-z][A-Za-z0-9_]*)|\*/g;

/** Compile the local subset of Pages _redirects used by Sably, in file order. */
export function parseLegacyRedirects(source: string): LegacyRedirectRule[] {
  const rules: LegacyRedirectRule[] = [];
  for (const [index, raw] of source.split(/\r?\n/).entries()) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const fail = (message: string): never => {
      throw new Error(`Invalid legacy redirect on line ${index + 1}: ${message}`);
    };
    const parts = line.split(/\s+/);
    if (parts.length !== 3) fail('expected source, destination and status');
    const [from, destination, code] = parts as [string, string, string];
    if (!from.startsWith('/') || from.startsWith('//') || /[?#\\]/.test(from)) fail('source must be a local path');
    if (!destination.startsWith('/') || destination.startsWith('//') || destination.includes('\\')) {
      fail('external destinations are not allowed');
    }
    if (code !== '301' && code !== '302') fail('only 301 and 302 are supported');

    const parameters: string[] = [];
    let pattern = '^';
    let cursor = 0;
    for (const match of from.matchAll(PARAMETER)) {
      pattern += escapeRegex(from.slice(cursor, match.index));
      const name = match[1] ?? 'splat';
      if (parameters.includes(name)) fail(`duplicate parameter ${name}`);
      parameters.push(name);
      pattern += match[0] === '*' ? '(.*)' : '([^/]+)';
      cursor = match.index + match[0].length;
    }
    pattern += `${escapeRegex(from.slice(cursor))}$`;
    for (const match of destination.matchAll(/:([A-Za-z][A-Za-z0-9_]*)/g)) {
      if (!parameters.includes(match[1]!)) fail(`unknown destination parameter ${match[1]}`);
    }
    rules.push({ pattern: new RegExp(pattern), parameters, destination, status: Number(code) as 301 | 302 });
  }
  return rules;
}

/** Resolve after the development access gate; unmatched URLs continue to Astro. */
export function resolveLegacyRedirect(request: Request, rules: readonly LegacyRedirectRule[]): Response | null {
  const current = new URL(request.url);
  for (const rule of rules) {
    const match = rule.pattern.exec(current.pathname);
    if (!match) continue;
    const captures = new Map(rule.parameters.map((name, index) => [name, match[index + 1]!]));
    const path = rule.destination.replace(/:([A-Za-z][A-Za-z0-9_]*)/g, (_, name: string) => captures.get(name)!);
    const destination = new URL(path, current.origin);
    // Defense in depth if a future rule substitutes a capture near the origin.
    if (destination.origin !== current.origin) return null;
    if (current.search) {
      destination.search = destination.search
        ? `${destination.search}&${current.search.slice(1)}`
        : current.search;
    }
    return Response.redirect(destination.href, rule.status);
  }
  return null;
}

/** Keep public document URLs canonical without changing API methods or paths. */
export function publicCanonicalRedirect(request: Request): Response | null {
  if (request.method !== 'GET' && request.method !== 'HEAD') return null;
  const url = new URL(request.url);
  if (url.pathname === '/' || url.pathname.endsWith('/')) return null;
  if (/^\/(?:_emdash|api|_astro|internal|_server-islands|_image)(?:\/|$)/.test(url.pathname)) return null;
  if (/\/[^/]*\.[^/]*$/.test(url.pathname)) return null;
  url.pathname += '/';
  return Response.redirect(url.href, 301);
}

/**
 * Rutas que fabrican los rastreadores y no existen. Bing lee mal el `srcset` de
 * las imágenes (corta en cada coma de `/cdn-cgi/image/width=…,onerror=redirect/…`)
 * y pide `/us/curso/onerror=redirect/_emdash/api/media/file/….jpg`: 551 de sus 564
 * 404 del 19 al 25-nov-2026. Se manda a la imagen original. También los nombres de
 * sitemap que nunca existieron, hacia el índice real.
 */
const SITEMAP_ALIAS = new Set(['/sitemap.xml.gz', '/sitemap.txt', '/sitemap_index.xml']);
export function crawlerArtifactRedirect(request: Request): Response | null {
  if (request.method !== 'GET' && request.method !== 'HEAD') return null;
  const url = new URL(request.url);
  const media = url.pathname.match(/^\/.+?\/onerror=redirect\/(_emdash\/api\/media\/file\/[^?#]+)$/);
  if (media) return Response.redirect(new URL(`/${media[1]}`, url.origin).href, 301);
  if (SITEMAP_ALIAS.has(url.pathname)) return Response.redirect(new URL('/sitemap-index.xml', url.origin).href, 301);
  return null;
}

/** `/` → `/co/`, the same hop as astro.config `redirects`, without booting EmDash. */
export function rootCountryRedirect(request: Request): Response | null {
  if (MODO_GLOBAL) return null; // la portada es `/`
  if (request.method !== 'GET' && request.method !== 'HEAD') return null;
  const url = new URL(request.url);
  if (url.pathname !== '/') return null;
  return Response.redirect(new URL(`/co/${url.search}`, url).href, 301);
}

/** Collapse origin, old slugs and slash normalization into one permanent hop. */
export function productionOriginRedirect(request:Request,environment?:string,rules:readonly LegacyRedirectRule[]=[]):Response|null {
 if(environment!=='production'||!['GET','HEAD'].includes(request.method))return null;
 const url=new URL(request.url);
 if(![HOST_SITIO,`www.${HOST_SITIO}`].includes(url.hostname)||(url.protocol==='https:'&&url.hostname===HOST_SITIO))return null;
 url.protocol='https:';url.hostname=HOST_SITIO;url.port='';
 const normalized=new Request(url,{method:request.method});
 const legacy=resolveLegacyRedirect(normalized,rules),slash=legacy?null:publicCanonicalRedirect(normalized);
 return Response.redirect(legacy?.headers.get('location')??slash?.headers.get('location')??(url.pathname==='/'&&!MODO_GLOBAL?new URL(`/co/${url.search}`,url).href:url.href),301);
}
