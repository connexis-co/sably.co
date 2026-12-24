#!/bin/sh
# Hace la imagen de sably.academy EN EL MAC: la imagen viva de sably.co + una capa con el dist/ de academy.
#
#   sh deployment/academy/hacer-capa.sh <registro/imagen-base@digest> <registro/sably-academy>
#
# Con el túnel ssh -f -N -L 15051:127.0.0.1:5051 connexis-prod, por ejemplo:
#   sh deployment/academy/hacer-capa.sh localhost:15051/sably-emdash:production localhost:15051/sably-academy
#
# Antes: SABLY_TARGET=academy npm run build:node, con el árbol limpio (commit hecho).
set -eu
base=$1; destino=$2
cd "$(dirname "$0")/../.."
dato() { node -p "JSON.parse(require('fs').readFileSync('dist/sably-build.json','utf8')).$1"; }
sha=$(dato sourceRevision)
[ "$(dato target)" = academy ] && [ "$(dato runtime)" = node ] || { echo "dist/ no es la compilación de academy"; exit 1; }
[ "$sha" = "$(git rev-parse HEAD)" ] || { echo "dist/ es de $sha y el árbol está en otro commit: recompila"; exit 1; }
[ "$(dato sourceDirty)" = false ] || [ "${PERMITIR_SUCIO:-}" = 1 ] || { echo "dist/ se compiló con cambios sin guardar"; exit 1; }
# La capa solo lleva dist/: node_modules y el arranque salen de la imagen base. Si cambiaron, no sirve.
revbase=$(crane config --insecure --platform linux/amd64 "$base" | node -p "JSON.parse(require('fs').readFileSync(0,'utf8')).config.Labels['org.opencontainers.image.revision']")
git diff --quiet "$revbase" HEAD -- package-lock.json package.json deployment/start.mjs migrations-emdash || { echo "Cambiaron dependencias, arranque o migraciones desde $revbase: esta base no vale"; exit 1; }
trabajo=$(mktemp -d); trap 'rm -rf "$trabajo"' EXIT
mkdir -p "$trabajo/app"
cp -R dist "$trabajo/app/dist"
# Marca de carpeta opaca (OCI): tapa el dist/ de sably.co de la imagen base. Sin ella quedarían debajo sus archivos.
: > "$trabajo/app/dist/.wh..wh..opq"
COPYFILE_DISABLE=1 tar --uid 0 --gid 0 --numeric-owner --no-mac-metadata -C "$trabajo" -czf "$trabajo/capa.tar.gz" app/dist
[ -z "$(tar -tzf "$trabajo/capa.tar.gz" | grep -E '\.(db|env)$|/\.env' || true)" ] || { echo "La capa lleva bases o claves"; exit 1; }
digest=$(crane digest --insecure --platform linux/amd64 "$base")
crane append --insecure --platform linux/amd64 -b "${base%@*}@$digest" -f "$trabajo/capa.tar.gz" -t "$destino:$sha-capa"
crane mutate --insecure "$destino:$sha-capa" --label "org.opencontainers.image.revision=$sha" --label "org.opencontainers.image.title=Sably Academy" \
  --env EMDASH_SITE_URL=https://sably.academy -t "$destino:$sha"
echo "imagen: $destino:$sha  (capa de $(du -h "$trabajo/capa.tar.gz" | cut -f1 | tr -d ' '), base $revbase)"
