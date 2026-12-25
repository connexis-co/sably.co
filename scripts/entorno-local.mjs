#!/usr/bin/env node
/**
 * Levanta cualquier worktree con el contenido de producción, sin datos personales ni secretos.
 *
 *   node scripts/entorno-local.mjs --worktree ../dic22-ficha --puerto 4402
 *
 *   --worktree <ruta>   worktree que se levanta (por defecto, la carpeta actual)
 *   --puerto <n>        puerto público (por defecto 4400; el interno es n+1000)
 *   --sin-compilar      usa el dist/ que ya haya
 *   --compilar          recompila aunque dist/ corresponda al commit actual
 *   --reiniciar-datos   descarta los cambios locales y vuelve a la copia base
 *   --datos-nuevos      vuelve a leer producción (solo lectura) y reinicia los datos
 *   --preparar          deja datos y compilación listos y termina, sin arrancar
 *   --sitio academy     compila y sirve sably.academy (modo global) en vez de sably.co
 *
 * La copia base vive en ~/.cache/sably-local; cada worktree trabaja sobre su propia copia en
 * <worktree>/data (ignorada por git), así que editar el CMS local no afecta a nadie más.
 * El servidor es el mismo binario de producción (build:node), sin salida a internet.
 */
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { chmodSync, copyFileSync, existsSync, mkdirSync, openSync, closeSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { TARGETS } from './environment-config.mjs';

const AQUI = dirname(fileURLToPath(import.meta.url));
const CANDADO = '/tmp/sably-build.lock';
const BASES = ['emdash.db', 'sably.db'];
const MARCA = '.copia-local.json';
const BASE_LOCAL = process.env.SABLY_LOCAL_CACHE || join(homedir(), '.cache/sably-local');

/** Tablas con personas o credenciales: en la copia local tienen que estar vacías. */
export const TABLAS_VACIAS = {
  'emdash.db': ['users', 'credentials', 'oauth_accounts', 'auth_tokens', 'auth_challenges', 'audit_logs', '_emdash_404_log',
    '_emdash_comments', '_emdash_api_tokens', '_emdash_oauth_tokens', '_emdash_rate_limits', 'ec_testimonials'],
  'sably.db': ['lead', 'consent', 'comment', 'comment_vote', 'vote', 'course_review', 'purchase', 'review_token', 'hotmart_eventos',
    'hotmart_atribucion', 'accounts', 'account_identities', 'account_profiles', 'account_sessions', 'account_consents',
    'account_prefs', 'account_saves', 'account_rates', 'account_oauth', 'account_codes', 'moderation_log', 'sably_public_review_log'],
};

/** Separa el volcado en una porción de SQL por base y exige que ninguna llegue cortada. */
export function separarVolcado(sql) {
  return Object.fromEntries(BASES.map((base) => {
    const inicio = sql.indexOf(`-- base: ${base}\n`);
    const fin = sql.indexOf(`-- fin: ${base}\n`);
    if (inicio < 0 || fin < inicio) throw new Error(`El volcado de ${base} llegó incompleto`);
    return [base, sql.slice(inicio, fin)];
  }));
}

/** Qué se compila y con qué dominio se presenta la copia local. */
export function sitioLocal(nombre = 'production') {
  if (!['production', 'academy'].includes(nombre)) throw new Error('--sitio admite «academy» (o nada, para sably.co)');
  const { siteUrl } = TARGETS[nombre];
  return { target: nombre, siteUrl, host: new URL(siteUrl).hostname };
}

/** Reescribe un destino absoluto de sably.co para seguir navegando en local. */
export const destinoLocal = (destino, puerto) => destino?.replace(/^https:\/\/(?:www\.)?sably\.(?:co|academy)(?=\/|$)/, `http://localhost:${puerto}`);

async function crearBase() {
  mkdirSync(BASE_LOCAL, { recursive: true, mode: 0o700 });
  const volcado = join(BASE_LOCAL, 'contenido.sql.gz');
  const guion = openSync(join(AQUI, 'entorno-local/exportar-contenido.py'), 'r');
  const salida = openSync(`${volcado}.tmp`, 'w', 0o600);
  console.log('Leyendo el contenido de producción (solo lectura)…');
  const r = spawnSync('ssh', ['-o', 'ConnectTimeout=10', process.env.SABLY_SSH || 'connexis-prod', 'nice -n 10 python3 -'],
    { stdio: [guion, salida, 'pipe'], timeout: 120_000 });
  closeSync(guion); closeSync(salida);
  if (r.status !== 0) throw new Error(`No se pudo leer producción: ${String(r.stderr ?? r.error).trim().split('\n').at(-1)}`);
  renameSync(`${volcado}.tmp`, volcado);
  const partes = separarVolcado(gunzipSync(readFileSync(volcado)).toString('utf8'));
  const { DatabaseSync } = await import('node:sqlite');
  for (const base of BASES) {
    const ruta = join(BASE_LOCAL, base);
    rmSync(`${ruta}.tmp`, { force: true });
    const db = new DatabaseSync(`${ruta}.tmp`);
    db.exec(partes[base]);
    for (const tabla of TABLAS_VACIAS[base]) {
      const { n } = db.prepare(`SELECT COUNT(*) AS n FROM "${tabla}"`).get();
      if (n) { db.close(); rmSync(`${ruta}.tmp`); throw new Error(`${base}.${tabla} debía llegar vacía y trae ${n} filas`); }
    }
    db.close();
    chmodSync(`${ruta}.tmp`, 0o600);
    renameSync(`${ruta}.tmp`, ruta);
  }
  writeFileSync(join(BASE_LOCAL, MARCA), JSON.stringify({ leida: new Date().toISOString() }));
}

/**
 * El reproductor de un artículo solo se pinta si su audio existe en disco. No hace falta traer los
 * 80 MB: basta un archivo de un byte, y la puerta pide el audio de verdad a sably.co.
 */
async function audiosVacios(datos) {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(join(datos, 'emdash.db'), { readOnly: true });
  const filas = db.prepare("SELECT data FROM _plugin_storage WHERE plugin_id='sably-narracion' AND collection='publicadas'").all();
  db.close();
  mkdirSync(join(datos, 'narraciones'), { recursive: true });
  for (const { data } of filas) {
    const archivo = JSON.parse(data).url?.match(/^\/narraciones\/([\w.-]+)$/)?.[1];
    if (archivo) writeFileSync(join(datos, 'narraciones', archivo), ' ');
  }
}

async function prepararDatos(raiz, reiniciar) {
  const datos = join(raiz, 'data');
  const marca = join(datos, MARCA);
  if (existsSync(join(datos, 'emdash.db')) && !existsSync(marca)) {
    throw new Error(`${datos} tiene una base que no creó este guion; muévela antes de seguir`);
  }
  if (existsSync(marca) && !reiniciar) return JSON.parse(readFileSync(marca, 'utf8'));
  mkdirSync(datos, { recursive: true });
  for (const base of BASES) {
    for (const cola of ['-wal', '-shm']) rmSync(join(datos, base + cola), { force: true });
    copyFileSync(join(BASE_LOCAL, base), join(datos, base));
  }
  await audiosVacios(datos);
  copyFileSync(join(BASE_LOCAL, MARCA), marca);
  return JSON.parse(readFileSync(marca, 'utf8'));
}

/** node_modules propio del worktree o, si no tiene, el de la carpeta principal del repositorio. */
export function buscarAstro(raiz) {
  for (let carpeta = raiz; ; carpeta = dirname(carpeta)) {
    const bin = join(carpeta, 'node_modules/astro/bin/astro.mjs');
    if (existsSync(bin)) return bin;
    if (carpeta === dirname(carpeta)) throw new Error('No encuentro node_modules/astro por encima del worktree');
  }
}

function compilar(raiz, { forzar, saltar, sitio }) {
  const git = (...a) => execFileSync('git', ['-C', raiz, ...a], { encoding: 'utf8' }).trim();
  const revision = git('rev-parse', 'HEAD');
  const sucio = Boolean(git('status', '--porcelain', '--', 'src', 'public', 'functions', 'astro.config.mjs', 'scripts/environment-config.mjs'));
  const ficha = join(raiz, 'dist/sably-build.json');
  const previa = existsSync(ficha) && existsSync(join(raiz, 'dist/server/entry.mjs')) ? JSON.parse(readFileSync(ficha, 'utf8')) : null;
  if (saltar) {
    if (!previa) throw new Error('No hay dist/ de Node en ese worktree: quita --sin-compilar');
    return previa;
  }
  if (previa && !forzar && !sucio && !previa.sourceDirty && previa.sourceRevision === revision && previa.runtime === 'node' && previa.target === sitio.target) return previa;
  console.log(`Compilando ${raiz} (espera su turno en ${CANDADO})…`);
  rmSync(ficha, { force: true });
  const env = { ...process.env, SABLY_RUNTIME: 'node', SABLY_TARGET: sitio.target, EMDASH_SITE_URL: sitio.siteUrl, PUBLIC_SITE_URL: sitio.siteUrl, PUBLIC_CDN_URL: 'https://cdn.sably.co', PUBLIC_LEADS_ENDPOINT: '/api/v1/leads' };
  const r = spawnSync('/usr/bin/lockf', ['-k', CANDADO, process.execPath, buscarAstro(raiz), 'build'], { cwd: raiz, env, stdio: ['ignore', 'inherit', 'inherit'] });
  if (r.status !== 0) throw new Error('La compilación falló');
  const datos = { runtime: 'node', target: sitio.target, siteUrl: sitio.siteUrl, sourceRevision: revision, sourceDirty: sucio };
  writeFileSync(ficha, `${JSON.stringify(datos, null, 2)}\n`);
  return datos;
}

/** La misma ruta en producción. La barra va fija para que la ruta pedida nunca cambie de dominio. */
export const enProduccion = (ruta) => `https://sably.co/${ruta.replace(/^\/+/, '')}`;

/**
 * Puerta pública. Pone la identidad de sably.co que el servidor exige (Host y HTTPS), pide a
 * producción las fotos del CMS que no están en la copia y no deja salir a la analítica.
 * Con la cabecera `x-guardian` devuelve la respuesta tal cual, para comparar.
 */
export function crearPuerta({ puerto, interno, host = 'sably.co' }) {
  return http.createServer((pedido, respuesta) => {
    const literal = 'x-guardian' in pedido.headers;
    const cabeceras = { ...pedido.headers, host, 'x-forwarded-proto': 'https', 'x-forwarded-host': host, 'cf-connecting-ip': '127.0.0.1' };
    if (cabeceras.origin) cabeceras.origin = cabeceras.origin.replace(`http://localhost:${puerto}`, `https://${host}`);
    delete cabeceras['x-guardian'];
    const origen = http.request({ host: '127.0.0.1', port: interno, method: pedido.method, path: pedido.url, headers: cabeceras }, (r) => {
      const imagen = pedido.method === 'GET' && /^\/(_image|_emdash\/api\/media\/file\/)/.test(pedido.url);
      if (imagen && r.statusCode >= 400) {
        r.resume();
        respuesta.writeHead(302, { location: enProduccion(pedido.url) }).end();
        return;
      }
      if (!literal && pedido.url.startsWith('/narraciones/')) {
        r.resume();
        respuesta.writeHead(302, { location: enProduccion(pedido.url) }).end();
        return;
      }
      const h = { ...r.headers };
      if (!literal) {
        if (h.location) h.location = destinoLocal(h.location, puerto);
        delete h['strict-transport-security'];
        if (h['set-cookie']) h['set-cookie'] = h['set-cookie'].map((c) => c.replace(/;\s*Secure/gi, '').replace(/__Host-/g, ''));
        const propia = "'self' 'unsafe-inline' 'unsafe-eval' blob: data:";
        h['content-security-policy'] = `script-src ${propia}; connect-src 'self' https://cdn.sably.co; frame-src 'self'; form-action 'self'`;
      }
      respuesta.writeHead(r.statusCode, h);
      r.pipe(respuesta);
    });
    origen.on('error', () => respuesta.headersSent ? respuesta.destroy() : respuesta.writeHead(502).end('El servidor local no responde'));
    pedido.pipe(origen);
  });
}

const libre = (puerto) => new Promise((ok) => {
  const s = http.createServer().once('error', () => ok(false)).once('listening', () => s.close(() => ok(true)));
  s.listen(puerto, '127.0.0.1');
});

async function principal() {
  const args = process.argv.slice(2);
  const tiene = (n) => args.includes(`--${n}`);
  const valor = (n) => { const i = args.indexOf(`--${n}`); return i < 0 ? undefined : args[i + 1]; };
  const raiz = resolve(valor('worktree') ?? process.cwd());
  const puerto = Number(valor('puerto') ?? 4400);
  const interno = puerto + 1000;
  const sitio = sitioLocal(valor('sitio'));
  if (!existsSync(join(raiz, 'astro.config.mjs'))) throw new Error(`${raiz} no es un worktree de sably`);
  if (!tiene('preparar')) for (const p of [puerto, interno]) if (!await libre(p)) throw new Error(`El puerto ${p} está ocupado; usa otro --puerto`);
  if (tiene('datos-nuevos') || !BASES.every((b) => existsSync(join(BASE_LOCAL, b)))) await crearBase();
  const { leida } = await prepararDatos(raiz, tiene('datos-nuevos') || tiene('reiniciar-datos'));
  const build = compilar(raiz, { forzar: tiene('compilar'), saltar: tiene('sin-compilar'), sitio });
  if (build.target !== sitio.target) throw new Error(`dist/ es de «${build.target}» y se pidió «${sitio.target}»: quita --sin-compilar`);
  if (tiene('preparar')) return console.log('Datos y compilación listos.');

  const servidor = spawn(process.execPath, ['--import', pathToFileURL(join(AQUI, 'entorno-local/sin-red.mjs')).href, 'deployment/start.mjs'], {
    cwd: raiz, stdio: ['ignore', 'inherit', 'inherit'], detached: true,
    // Entorno mínimo a propósito: nada de las credenciales que haya en la sesión llega al servidor.
    env: { PATH: process.env.PATH, HOME: process.env.HOME, NODE_ENV: 'production', SABLY_RUNTIME: 'node', SABLY_ENVIRONMENT: 'production',
      SABLY_CMS_READY: 'true', SABLY_PRODUCTION_ACTIVATED: 'true', EMDASH_SITE_URL: sitio.siteUrl, HOST: '127.0.0.1', PORT: String(interno),
      TZ: 'America/Bogota', EMDASH_ENCRYPTION_KEY: `emdash_enc_v1_${randomBytes(32).toString('base64url')}`,
      // Valores inventados: hacen que se pinte «Entrar» como en producción; entrar de verdad no funciona.
      SABLY_AUTH_SECRET: randomBytes(32).toString('hex'), SABLY_IP_SALT: randomBytes(16).toString('hex'), SABLY_GOOGLE_ID: 'entorno-local', SABLY_GOOGLE_SECRET: 'entorno-local' },
  });
  // El servidor de sably ignora SIGTERM: sin SIGKILL queda vivo y la siguiente prueba mide el build viejo.
  // Se mata el grupo entero para no dejar huérfano el workerd que lanza EmDash.
  const cerrar = () => { try { process.kill(-servidor.pid, 'SIGKILL'); } catch { /* ya no estaba */ } process.exit(); };
  for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, cerrar);
  servidor.on('exit', (codigo) => { console.error(`El servidor local terminó (${codigo})`); process.exit(1); });
  crearPuerta({ puerto, interno, host: sitio.host }).listen(puerto, '127.0.0.1');
  for (let i = 0; i < 120; i++) {
    const r = await fetch(`http://127.0.0.1:${puerto}/health/`).catch(() => null);
    if (r?.ok) {
      console.log(`\nLISTO http://localhost:${puerto}/${sitio.target === 'academy' ? '' : 'co/'}  ·  ${raiz}\ncommit ${build.sourceRevision.slice(0, 8)}${build.sourceDirty ? ' + cambios sin guardar' : ''}  ·  datos de producción leídos ${leida}  ·  Ctrl+C para parar\n`);
      return;
    }
    await new Promise((ok) => setTimeout(ok, 500));
  }
  console.error('El servidor no respondió en 60 s'); cerrar();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  principal().catch((e) => { console.error(e.message); process.exit(1); });
}
