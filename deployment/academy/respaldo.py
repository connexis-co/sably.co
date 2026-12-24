#!/usr/bin/env python3
"""Respaldo diario y ligero de sably.academy: las dos bases comprimidas, el .env y un espejo de la mediateca.

La copia de cada base sale de una transacción de lectura de SQLite y se comprueba antes de darla por buena. Los
archivos de la mediateca llevan nombre único y nunca cambian: un solo espejo incremental basta para todos los días.
"""
import argparse
import fcntl
import gzip
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import sqlite3
import sys
import tempfile
from datetime import datetime, timezone

BASES = ("emdash.db", "sably.db")
NOMBRE = re.compile(r"^sably-academy-\d{8}T\d{6}Z$")


def comprimir(origen, destino):
    suma = hashlib.sha256()
    with origen.open("rb") as entrada, gzip.open(destino, "wb", compresslevel=6) as salida:
        for trozo in iter(lambda: entrada.read(1 << 20), b""):
            suma.update(trozo)
            salida.write(trozo)
    return suma.hexdigest()


def copiar_base(origen, destino, trabajo):
    plana = trabajo / origen.name
    fuente = sqlite3.connect(origen.resolve().as_uri() + "?mode=ro", uri=True, timeout=60)
    copia = sqlite3.connect(plana)
    try:
        fuente.backup(copia, pages=512, sleep=0.02)
        if copia.execute("PRAGMA quick_check").fetchall() != [("ok",)]:
            raise RuntimeError("La copia no pasa la comprobación de integridad")
        copia.execute("PRAGMA journal_mode=DELETE")
    finally:
        copia.close()
        fuente.close()
    suma = comprimir(plana, destino)
    plana.unlink()
    return suma


def espejo(origen, destino):
    nuevos = 0
    for carpeta, _, archivos in os.walk(origen, followlinks=False):
        aqui = Path(carpeta)
        alla = destino / aqui.relative_to(origen)
        alla.mkdir(mode=0o700, parents=True, exist_ok=True)
        for nombre in archivos:
            desde, hasta = aqui / nombre, alla / nombre
            if desde.is_symlink() or (hasta.exists() and hasta.stat().st_size == desde.stat().st_size):
                continue
            parcial = hasta.with_name(hasta.name + ".parcial")
            shutil.copyfile(desde, parcial)
            parcial.replace(hasta)
            nuevos += 1
    return nuevos


def respaldar(stack, raiz, conservar):
    os.umask(0o077)
    raiz.mkdir(mode=0o700, parents=True, exist_ok=True)
    libre = shutil.disk_usage(raiz).free
    peso = sum((stack / "data" / b).stat().st_size for b in BASES)
    if libre < peso * 3 + 200 * 1024 * 1024:
        raise RuntimeError("No hay disco para el respaldo")
    with (raiz / ".candado").open("a") as candado:
        try:
            fcntl.flock(candado, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return {"estado": "omitido", "motivo": "ya hay uno en marcha"}
        nombre = f"sably-academy-{datetime.now(timezone.utc):%Y%m%dT%H%M%SZ}"
        with tempfile.TemporaryDirectory(prefix=".parcial-", dir=raiz) as temporal:
            trabajo = Path(temporal)
            listo = trabajo / nombre
            listo.mkdir()
            sumas = {b: copiar_base(stack / "data" / b, listo / f"{b}.gz", trabajo) for b in BASES}
            shutil.copyfile(stack / ".env", listo / "entorno")
            (listo / "sumas.json").write_text(json.dumps(sumas, indent=2) + "\n", encoding="utf8")
            listo.rename(raiz / nombre)
        nuevos = espejo(stack / "data" / "uploads", raiz / "uploads")
        viejos = sorted((p for p in raiz.iterdir() if NOMBRE.fullmatch(p.name) and p.is_dir() and not p.is_symlink()), reverse=True)[conservar:]
        for p in viejos:
            shutil.rmtree(p)
        return {"estado": "ok", "respaldo": nombre, "medios_nuevos": nuevos, "retirados": len(viejos)}


def principal():
    opciones = argparse.ArgumentParser(description=__doc__)
    opciones.add_argument("--stack", type=Path, default=Path("/opt/stacks/sably-academy"))
    opciones.add_argument("--destino", type=Path, default=Path("/opt/stacks/sably-academy/respaldos"))
    opciones.add_argument("--conservar", type=int, default=7)
    args = opciones.parse_args()
    if args.conservar < 1:
        opciones.error("--conservar tiene que ser 1 o más")
    try:
        print(json.dumps(respaldar(args.stack, args.destino, args.conservar)))
        return 0
    except Exception as error:  # sin el texto: puede llevar rutas o contenido
        print(json.dumps({"estado": "error", "tipo": type(error).__name__}), file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(principal())
