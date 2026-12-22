#!/usr/bin/env python3
"""Exporta SOLO el contenido de producción como SQL (gzip) por la salida estándar.

Se ejecuta en el servidor, por SSH, sin escribir nada allí:

    ssh connexis-prod 'python3 -' < scripts/entorno-local/exportar-contenido.py > contenido.sql.gz

Abre las bases en modo lectura. Trabaja con listas de permitidos: de una tabla que no esté
aquí solo viaja el esquema, vacío. Personas (leads, cuentas, sesiones, compradores, votos,
comentarios, consentimientos), secretos y registros nunca salen del servidor.
"""
import gzip
import os
import sqlite3
import sys

DATOS = os.environ.get("SABLY_DATOS", "/opt/stacks/sably-emdash/data")

# Ajustes que cambian lo que se ve o qué medición lleva el HTML. Ninguno es secreto.
AJUSTES = (
    "byline_fields_version", "emdash:seed_complete", "emdash:setup_complete", "emdash:site_url",
    "plugin:sably-integrations:settings:browserMode", "plugin:sably-integrations:settings:ga4Id",
    "plugin:sably-integrations:settings:gtmId", "plugin:sably-integrations:settings:metaPixelId",
    "plugin:sably-integrations:settings:openaiPixelId", "plugin:sably-narracion:activado",
    "plugin:sably-narracion:config", "plugin:sably-operations:settings:%",
    "plugin:sably-publicidad:%", "plugin:sably-video:settings:%", "plugin:sably-whatsapp:settings:%",
    "site:seo", "site:tagline", "site:timezone", "site:title", "site:url",
)
# Nombres que nunca salen aunque encajen arriba.
VETADOS = ("key", "secret", "token", "hottok", "password", "email", "salt")

EMDASH = {t: None for t in (
    "_emdash_migrations", "_emdash_migrations_lock", "_emdash_block_types", "_emdash_block_type_versions",
    "_emdash_collections", "_emdash_fields", "_emdash_relations", "_emdash_content_references",
    "_emdash_media_usage", "_emdash_media_usage_activation", "_emdash_media_usage_cleanup",
    "_emdash_media_usage_cleanup_fence", "_emdash_media_usage_index_status", "_emdash_media_usage_sources",
    "_emdash_menus", "_emdash_menu_items", "_emdash_redirects", "_emdash_redirect_artifacts",
    "_emdash_redirect_generation_artifacts", "_emdash_redirect_state", "_emdash_redirect_write_lock",
    "_emdash_sections", "_emdash_seo", "_emdash_taxonomy_defs", "_emdash_taxonomy_def_groups",
    "_emdash_widget_areas", "_emdash_widgets", "_plugin_indexes", "_plugin_storage", "media", "media_folders",
    "taxonomies", "content_taxonomies", "ec_blog", "ec_categories", "ec_cities", "ec_countries",
    "ec_course_locales", "ec_courses", "ec_creators", "ec_homologaciones", "ec_pages",
)}
EMDASH["options"] = "(" + " OR ".join("name LIKE '%s'" % a for a in AJUSTES) + ")" + "".join(
    " AND lower(name) NOT LIKE '%%%s%%'" % v for v in VETADOS) + " AND value NOT LIKE '%$emdash%'"
EMDASH["_plugin_storage"] = "plugin_id='sably-narracion'"
# Solo la revisión viva y el borrador de cada ficha; el historial no hace falta.
EMDASH["revisions"] = " OR ".join(
    "id IN (SELECT live_revision_id FROM {0} UNION SELECT draft_revision_id FROM {0})".format(t)
    for t in sorted(EMDASH) if t.startswith("ec_"))

SABLY = {t: None for t in (
    "_sably_operations_migrations", "d1_migrations", "hotmart_cotizacion", "hotmart_precio", "hotmart_producto",
    "hotmart_valoracion", "promo_override", "promocion", "sably_cms_catalog", "sably_public_dataset", "subject",
    "visitor_rating", "widget_prueba_social", "widget_video", "widget_whatsapp",
)}
# Opiniones aprobadas: son las que ya se publican en el HTML de las fichas.
SABLY["sably_public_review"] = "status='approved'"

# Columnas que se sustituyen por un valor neutro.
NEUTRAS = {
    ("promo_override", "por"): "''", ("promocion", "por"): "''", ("widget_prueba_social", "por"): "''",
    ("widget_video", "por"): "''", ("widget_whatsapp", "por"): "''",
    ("visitor_rating", "ip_hash"): "'local-' || rowid", ("visitor_rating", "created_at"): "0",
}


def volcar(nombre, permitidas, escribir):
    base = sqlite3.connect("file:%s/%s?mode=ro" % (DATOS, nombre), uri=True, timeout=15)
    base.execute("PRAGMA query_only=ON")
    base.execute("BEGIN")
    objetos = base.execute(
        "SELECT type,name,sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%'").fetchall()
    tablas = {n for t, n, _ in objetos if t == "table"}
    faltan = sorted(set(permitidas) - tablas)
    if faltan:
        raise SystemExit("Faltan tablas esperadas en %s: %s" % (nombre, ", ".join(faltan)))
    escribir("-- base: %s\nPRAGMA foreign_keys=OFF;\nBEGIN;\n" % nombre)
    for _, _, sql in (o for o in objetos if o[0] == "table"):
        escribir(sql + ";\n")
    for tabla in sorted(permitidas):
        columnas = [f[1] for f in base.execute('PRAGMA table_xinfo("%s")' % tabla) if f[6] == 0]
        lista = ",".join('"%s"' % c for c in columnas)
        valores = " || ',' || ".join(
            "quote(%s)" % NEUTRAS.get((tabla, c), '"%s"' % c) for c in columnas)
        donde = " WHERE " + permitidas[tabla] if permitidas[tabla] else ""
        filas = 0
        for (fila,) in base.execute('SELECT %s FROM "%s"%s' % (valores, tabla, donde)):
            escribir('INSERT INTO "%s"(%s) VALUES(%s);\n' % (tabla, lista, fila))
            filas += 1
        sys.stderr.write("%s.%s %d\n" % (nombre, tabla, filas))
    for tipo in ("index", "view", "trigger"):
        for _, _, sql in (o for o in objetos if o[0] == tipo):
            escribir(sql + ";\n")
    escribir("COMMIT;\n-- fin: %s\n" % nombre)
    base.close()


with gzip.GzipFile(fileobj=sys.stdout.buffer, mode="wb", compresslevel=6) as salida:
    def escribir(texto):
        salida.write(texto.encode("utf-8"))
    volcar("emdash.db", EMDASH, escribir)
    volcar("sably.db", SABLY, escribir)
