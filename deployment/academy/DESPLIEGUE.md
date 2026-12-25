# Desplegar sably.academy en connexis-prod

Mismo código que sably.co, otra base y otro contenedor. **En el servidor nunca se compila.** Nada de aquí toca el
contenedor, la base ni las claves de sably.co: de su carpeta solo se leen fotos.

| Qué | Dónde |
|---|---|
| Stack | `/opt/stacks/sably-academy` (`compose.yaml`, `.env`, `respaldo.py`, `data/`) |
| Contenedor | `sably-academy-emdash-1`, `127.0.0.1:4326` |
| Imagen | `127.0.0.1:5051/sably-academy:<sha>` = imagen viva de sably.co + una capa con `app/dist` |
| Web | CloudPanel, usuario `sably-academy`, `/etc/nginx/sites-enabled/sably.academy.conf` |
| Respaldo | `/opt/stacks/sably-academy/respaldos`, 7 días |

Los bloques marcados **Mac** se corren en la raíz del repositorio; los demás, en el servidor como root.

## Antes de empezar

    free -m; df -h /; ss -ltn | grep 4326; docker ps --filter name=sably-emdash

Hacen falta 1,2 GB de RAM disponible y 1 GB de disco. El 24-dic-2026 había 3,9 GB y 9,1 GB, con la swap llena. Si no
se cumple, no se despliega.

## 1. Base (Mac)

    node scripts/entorno-local.mjs --datos-nuevos      # solo si cambió algo en sably.co: precios, temarios, fotos
    node --no-warnings scripts/academy/preparar-base.mjs --exigir-textos

Deja `emdash.db`, `sably.db`, `medios-necesarios.txt` y `resumen.json` en
`docs/equipo/2026-12-24/sably-academy/datos/base/`. Si algo no cuadra, falla y no pisa la base anterior.

**La base se sube una sola vez.** Con el sitio publicado, la buena es la del servidor: subir otra borra lo editado en
el panel, las valoraciones y los contactos.

## 2. Imagen (Mac)

Con todo en un commit. Las tres rutas `/app/data` quedan escritas en la compilación.

    SABLY_TARGET=academy SABLY_DATA_DIR=/app/data DATABASE_PATH=/app/data/emdash.db \
      SABLY_DATABASE_PATH=/app/data/sably.db npm run build:node
    ssh -f -N -L 15051:127.0.0.1:5051 connexis-prod
    sh deployment/academy/hacer-capa.sh localhost:15051/sably-emdash:production localhost:15051/sably-academy

El guion se niega si `dist/` no es de academy, si es de otro commit, si se compiló con cambios sin guardar o si
cambiaron las dependencias respecto a la imagen base. En ese último caso primero hay que publicar una base nueva.

`PUBLIC_CF_IMAGENES=1` solo si la zona de Cloudflare tiene activadas las transformaciones de imagen; sin ellas, las
fotos saldrían rotas.

## 3. Carpeta, archivos y claves

El 24-dic ya estaban creadas `data/` y `respaldos/`; repetirlo no daña nada.

    install -d -m 755 /opt/stacks/sably-academy
    install -d -m 775 -o 1000 -g 1000 /opt/stacks/sably-academy/data
    install -d -m 700 -o 1000 -g 1000 /opt/stacks/sably-academy/data/uploads

**Mac:**

    B="docs/equipo/2026-12-24/sably-academy/datos/base"        # en la carpeta principal del proyecto
    scp "$B"/emdash.db "$B"/sably.db connexis-prod:/opt/stacks/sably-academy/data/
    scp "$B"/medios-necesarios.txt deployment/academy/compose.yaml deployment/academy/respaldo.py \
      connexis-prod:/opt/stacks/sably-academy/

Claves nuevas, generadas en el servidor y sin mostrarlas (`SHA` es el commit de 40 caracteres):

    cd /opt/stacks/sably-academy && [ ! -e .env ] && ( umask 077; {
      echo "SABLY_IMAGE=127.0.0.1:5051/sably-academy:${SHA:?}"
      echo "EMDASH_ENCRYPTION_KEY=emdash_enc_v1_$(openssl rand -base64 32 | tr '+/' '-_' | tr -d '=\n')"
      echo "SABLY_IP_SALT=$(openssl rand -hex 16)"
      echo "SABLY_SETUP_PASSWORD=$(openssl rand -hex 16)"
    } > .env )

## 4. Fotos

El sitio sirve las fotos del CMS desde `data/uploads` por `/_emdash/api/media/file/<archivo>`. Solo se copian las que
usa esta base (353 archivos, 47,6 MB), dentro del servidor y sin pasar por el Mac. Si `uploads/` ya
trae fotos, el mismo comando solo añade las que falten:

    rsync -a --files-from=medios-necesarios.txt /opt/stacks/sably-emdash/data/uploads/ data/uploads/
    chown -R 1000:1000 data && chmod 600 data/*.db
    while read -r f; do [ -s "data/uploads/$f" ] || echo "FALTA $f"; done < medios-necesarios.txt

La última línea no debe imprimir nada. Los vídeos y las portadas fijas siguen en `cdn.sably.co`, compartido.

## 5. Arrancar y comprobar por dentro

    docker compose pull && docker compose up -d
    p() { curl -s -o /dev/null -w "%{http_code} $1\n" -H 'Host: sably.academy' -H 'X-Forwarded-Proto: https' "http://127.0.0.1:4326$1"; }
    for u in /health/ / /cursos/ /curso-de-peluqueria/ /blog/porciones-por-tamano/ /nosotros/ /contacto/ /sitemap.xml; do p $u; done
    p /co/                                   # 404
    docker compose ps                        # healthy al cabo de un minuto
    docker stats --no-stream sably-academy-emdash-1 sably-emdash-emdash-1

Sin esas dos cabeceras responde otra cosa: la aplicación solo acepta su dominio por HTTPS.

## 6. Nginx

    cp -a /etc/nginx/sites-enabled/sably.academy.conf /root/sably.academy.conf.cloudpanel

**Mac:** `scp deployment/academy/nginx-sably-academy.conf connexis-prod:/etc/nginx/sites-enabled/sably.academy.conf`

    nginx -t && systemctl reload nginx
    curl -sk --resolve sably.academy:443:127.0.0.1 -o /dev/null -w '%{http_code}\n' https://sably.academy/
    curl -skI --resolve www.sably.academy:443:127.0.0.1 https://www.sably.academy/cursos/ | grep -i location

Si `nginx -t` falla, se devuelve la copia y **no se recarga**: el mismo nginx sirve a todos los sitios. Guardar el
vhost desde CloudPanel lo sobrescribe.

## 7. Cloudflare

Proxy activado para `sably.academy` y `www`, SSL en Full y la opción de país (IP Geolocation) encendida: sin
`CF-IPCountry` todos ven precios en dólares. **No copiar la regla de «cachear todo» de sably.co**: aquí la misma URL
cambia de precio según el país y Cloudflare serviría a todos el del primero.

## 8. Comprobar desde fuera (Mac)

    node scripts/verificar-academy.mjs --base https://sably.academy --referencia https://sably.co

A mano: precio en la moneda propia, un botón de compra que lleva a Hotmart (sin comprar) y una guía con tabla.

## 9. Primera cuenta del panel

La base no trae usuarios. En `https://sably.academy/_emdash/admin/setup` el navegador pide usuario (cualquiera) y
contraseña (`SABLY_SETUP_PASSWORD`, que JP lee en el `.env`); después se crea la cuenta con llave de acceso. Hacerlo el
mismo día.

## 10. Respaldo y vigilancia

**Mac:** `scp deployment/academy/sably-academy.cron connexis-prod:/etc/cron.d/sably-academy`

    chown root:root /etc/cron.d/sably-academy && chmod 644 /etc/cron.d/sably-academy
    python3 /opt/stacks/sably-academy/respaldo.py        # {"estado": "ok", …}

Quedan en el mismo servidor: protegen de un error, no de perder la máquina.

## Volver atrás

- **Quitar el sitio:** `touch .maintenance && docker compose down` (en ese orden, o el vigilante lo levanta) y devolver
  `/root/sably.academy.conf.cloudpanel` con `nginx -t` y recarga. `data/` se queda. sably.co no se entera.
- **Versión anterior:** poner en `.env` el `SABLY_IMAGE` del commit anterior y `docker compose up -d`.
- **Datos:** `touch .maintenance && docker compose stop`; apartar `data/emdash.db*` y `data/sably.db*` a otra carpeta
  (también `-wal` y `-shm`: si se quedan, corrompen la base restaurada); `gunzip -c` de los `.db.gz` del respaldo en
  `data/`, `chown 1000:1000`, `docker compose up -d` y `rm .maintenance`.
- **Si el servidor se queda sin memoria:** este contenedor cae primero (`oom_score_adj: 500`). Para apartarlo a mano,
  lo mismo que «Quitar el sitio».

## Versiones siguientes

Pasos 2 y 5: publicar la imagen, correr `respaldo.py`, cambiar `SABLY_IMAGE` en `.env` y `docker compose up -d`. La base
no se vuelve a subir.

## Memoria

Medido el 24-dic-2026 en el Mac, con la imagen amd64 emulada, la base definitiva y 150 páginas en los 8 países: pico de
721 MB, de los que 646 son de la aplicación y no se liberan. Con un tope de 768 MB llegó a tocarlo. Por eso el tope es
1 GB, con 512 MB de memoria de JavaScript. En el servidor puede variar: mirar `docker stats` el primer día.
