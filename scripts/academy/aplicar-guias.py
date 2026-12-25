#!/usr/bin/env python3
"""Aplica en sably.academy el JSON de mudar-guias.mjs. Con el servicio parado y después de un respaldo.

  python3 aplicar-guias.py <carpeta data> <guias-listas.json> [--fotos <uploads de origen>] [--aplicar]

Sin --aplicar lo hace todo y lo deshace: sirve de ensayo. Se niega si alguna guía ya existe. Una sola transacción.
"""
import json, os, shutil, sqlite3, sys, time
from pathlib import Path

datos, lista = Path(sys.argv[1]), json.load(open(sys.argv[2]))
aplicar = '--aplicar' in sys.argv
fotos = Path(sys.argv[sys.argv.index('--fotos') + 1]) if '--fotos' in sys.argv else None
ahora = time.strftime('%Y-%m-%dT%H:%M:%S.000Z', time.gmtime())
plano = lambda v: json.dumps(v, ensure_ascii=False, separators=(',', ':')) if isinstance(v, (dict, list)) else v


def insertar(c, tabla, fila):
    c.execute(f'INSERT INTO "{tabla}"({",".join(chr(34) + k + chr(34) for k in fila)}) VALUES({",".join("?" * len(fila))})', [plano(v) for v in fila.values()])


c = sqlite3.connect(datos / 'emdash.db', isolation_level=None, timeout=20)
s = sqlite3.connect(datos / 'sably.db', isolation_level=None, timeout=20)
c.execute('BEGIN IMMEDIATE'); s.execute('BEGIN IMMEDIATE')
antes = c.execute('SELECT count(*) FROM ec_blog').fetchone()[0]
nuevas = 0
for m in lista['medios']:
    if c.execute('SELECT 1 FROM media WHERE id=? OR storage_key=?', (m['id'], m['storage_key'])).fetchone():
        continue
    insertar(c, 'media', {**m, 'author_id': None}); nuevas += 1
for g in lista['guias']:
    if c.execute('SELECT 1 FROM ec_blog WHERE slug=?', (g['slug'],)).fetchone():
        raise SystemExit(f"{g['slug']} ya existe; no se aplica nada")
    ya = g['status'] == 'published'
    insertar(c, 'revisions', {'id': g['revision'], 'collection': 'blog', 'entry_id': g['id'], 'data': g['datos'], 'author_id': None, 'created_at': ahora})
    insertar(c, 'ec_blog', {'id': g['id'], 'slug': g['slug'], 'status': g['status'], 'locale': 'es', 'translation_group': g['id'], 'created_at': ahora, 'updated_at': ahora,
                            'published_at': g['fecha'] if ya else None, 'scheduled_at': None if ya else g['fecha'], 'version': 1,
                            'live_revision_id': g['revision'] if ya else None, 'draft_revision_id': None if ya else g['revision'], **g['datos']})
    insertar(c, '_emdash_seo', {'collection': 'blog', 'content_id': g['id'], **g['seo'], 'created_at': ahora, 'updated_at': ahora})
    insertar(s, 'sably_cms_catalog', {'kind': 'blog', 'content_id': g['id'], 'slug': g['slug'], 'source_url': ''})
    insertar(s, 'subject', {'id': f"blog:{g['slug']}", 'kind': 'blog', 'slug': g['slug'], 'is_active': 1, 'seeded_at': int(time.time())})
assert c.execute('SELECT count(*) FROM ec_blog').fetchone()[0] == antes + len(lista['guias'])
assert c.execute('PRAGMA quick_check').fetchone()[0] == 'ok' and s.execute('PRAGMA quick_check').fetchone()[0] == 'ok'
faltan = []
if fotos:
    destino = datos / 'uploads'
    modelo = os.stat(destino)
    for m in lista['medios']:
        a, b = fotos / m['storage_key'], destino / m['storage_key']
        if b.exists():
            continue
        if not a.exists():
            faltan.append(m['storage_key']); continue
        if aplicar:
            b.parent.mkdir(parents=True, exist_ok=True); shutil.copyfile(a, b); os.chown(b, modelo.st_uid, modelo.st_gid); os.chmod(b, 0o644)
if faltan:
    raise SystemExit(f'Faltan fotos en el origen, no se aplica nada: {faltan[:5]}')
fin = 'COMMIT' if aplicar else 'ROLLBACK'
s.execute(fin); c.execute(fin)
print(('Aplicadas' if aplicar else 'Ensayo correcto:'), len(lista['guias']), 'guías y', nuevas, 'fotos nuevas en la mediateca')
