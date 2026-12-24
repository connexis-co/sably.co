/** El respaldo de deployment/academy/respaldo.py: copia íntegra, espejo incremental y retirada de los viejos. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

const GUION = fileURLToPath(new URL('../../deployment/academy/respaldo.py', import.meta.url));

test('respalda con la base en uso, sin repetir medios, y conserva solo los últimos', (t) => {
  const raiz = mkdtempSync(join(tmpdir(), 'respaldo-'));
  t.after(() => rmSync(raiz, { recursive: true, force: true }));
  const [stack, destino] = [join(raiz, 'stack'), join(raiz, 'copias')];
  mkdirSync(join(stack, 'data/uploads/migration'), { recursive: true });
  writeFileSync(join(stack, '.env'), 'SABLY_IMAGE=x\n');
  writeFileSync(join(stack, 'data/uploads/a.webp'), 'foto');
  writeFileSync(join(stack, 'data/uploads/migration/b.jpg'), 'otra');
  const viva = new DatabaseSync(join(stack, 'data/emdash.db'));
  viva.exec("PRAGMA journal_mode=WAL; CREATE TABLE t(x); INSERT INTO t VALUES ('en el WAL')");
  new DatabaseSync(join(stack, 'data/sably.db')).exec('CREATE TABLE p(x)');
  for (const viejo of ['20200101T000000Z', '20200102T000000Z']) mkdirSync(join(destino, `sably-academy-${viejo}`), { recursive: true });
  mkdirSync(join(destino, 'no-es-un-respaldo'));
  const correr = (...mas) => spawnSync('python3', [GUION, '--stack', stack, '--destino', destino, '--conservar', '2', ...mas], { encoding: 'utf8' });

  const una = correr();
  assert.equal(una.status, 0, una.stderr);
  const { respaldo, medios_nuevos, retirados } = JSON.parse(una.stdout);
  assert.deepEqual([medios_nuevos, retirados], [2, 1]);
  assert.deepEqual(readdirSync(destino).sort(), ['.candado', 'no-es-un-respaldo', 'sably-academy-20200102T000000Z', respaldo, 'uploads']);
  assert.equal(statSync(join(destino, respaldo, 'entorno')).mode & 0o077, 0);
  assert.equal(readFileSync(join(destino, 'uploads/migration/b.jpg'), 'utf8'), 'otra');
  const restaurada = join(raiz, 'restaurada.db');
  writeFileSync(restaurada, gunzipSync(readFileSync(join(destino, respaldo, 'emdash.db.gz'))));
  assert.equal(new DatabaseSync(restaurada, { readOnly: true }).prepare('SELECT x FROM t').get().x, 'en el WAL');
  viva.close();

  rmSync(join(stack, 'data/sably.db'));
  const falla = correr();
  assert.equal(falla.status, 1);
  assert.match(falla.stderr, /"estado": "error"/);
  assert.ok(existsSync(join(destino, respaldo)), 'un fallo no se lleva el respaldo bueno');
});
