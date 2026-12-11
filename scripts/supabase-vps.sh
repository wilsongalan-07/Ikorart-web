#!/usr/bin/env bash
# Ikorart · Supabase en el VPS (sin depender de supabase.com)
#
# Qué hace (se puede repetir sin miedo: lo ya hecho no se rehace):
#   1. Revisa memoria y disco.
#   2. Pide (solo la primera vez) la conexión a tu proyecto de supabase.com para traer los datos.
#   3. Instala Docker.
#   4. Instala Supabase oficial (self-hosted) en /opt/supabase, con claves nuevas generadas aquí.
#      La base de datos y el panel solo escuchan en 127.0.0.1: nada queda abierto a internet.
#   5. Lo arranca.
#   6. Carga todos los SQL del repo (supabase/*.sql) en el orden correcto.
#   7. Copia tus datos: usuarios (con su misma contraseña), administrador, reseñas, catálogo,
#      jardín, métricas, clientes, y las fotos de los ramos.
#   8. Conecta la web: https://ikorart.com/rest/v1, /auth/v1 y /storage/v1 van a este servidor,
#      y la web se reconstruye con la clave nueva. Activa la publicación automática desde GitHub.
#   9. Copia de seguridad diaria de la base de datos y las fotos (se guardan 14 días).
#
# Uso (como root, en el VPS):
#   bash /opt/ikorart/scripts/supabase-vps.sh
# Opciones por variable:
#   MIGRAR=no        no traer datos de supabase.com (empieza vacío)
#   MIGRAR=forzar    volver a traer los datos aunque ya se hayan traído (borra los de aquí primero)
#
# Ninguna clave se escribe en el repo ni en el registro. Quedan en /opt/supabase/.env (solo root).

set -Eeuo pipefail
trap 'echo "ERROR en la línea $LINENO. Revisa el mensaje de arriba." >&2' ERR

[ "$(id -u)" -eq 0 ] || { echo "Ejecútalo como root." >&2; exit 1; }

SB=/opt/supabase
SB_REF="${SB_REF:-self-hosted/v0.8.6}"           # versión fija de Supabase (probada)
APP=/opt/ikorart
USUARIO=ikorart
MIGRAR="${MIGRAR:-si}"
LOG=/var/log/ikorart/supabase.log
ESQUEMA_OK="$SB/.ikorart-esquema"
DATOS_OK="$SB/.ikorart-datos"
# orden en que se crearon en supabase.com; cada uno se apoya en los anteriores
SQLS=(jardin.sql metricas.sql catalogo-resenas.sql jardin-panel.sql clientes.sql seguridad.sql resenas-abiertas.sql)

DOMINIO=ikorart.com
# shellcheck disable=SC1091
[ -r /etc/ikorart/setup.env ] && { set -a; . /etc/ikorart/setup.env; set +a; }
URL_WEB="https://$DOMINIO"

mkdir -p /var/log/ikorart
exec > >(tee -a "$LOG") 2>&1
paso() { printf '\n== %s\n' "$*"; }
dice() { printf '   %s\n' "$*"; }

# lee y cambia valores de /opt/supabase/.env
env_lee() { grep -m1 "^$1=" "$SB/.env" | cut -d= -f2-; }
env_pon() {
  local k="$1" v="$2"
  if grep -q "^$k=" "$SB/.env"; then
    KEY="$k" VAL="$v" python3 - "$SB/.env" <<'PY'
import os, sys
p = sys.argv[1]; k = os.environ['KEY']; v = os.environ['VAL']
lineas = open(p).read().split('\n')
lineas = [f'{k}={v}' if l.startswith(k + '=') else l for l in lineas]
open(p, 'w').write('\n'.join(lineas))
PY
  else
    printf '%s=%s\n' "$k" "$v" >> "$SB/.env"
  fi
}

# psql dentro del contenedor de la base de datos nueva
sql_postgres() { docker exec -i -e PGPASSWORD="$(env_lee POSTGRES_PASSWORD)" supabase-db psql -X -q -v ON_ERROR_STOP=1 -h localhost -U postgres -d postgres "$@"; }
sql_admin()    { docker exec -i -e PGPASSWORD="$(env_lee POSTGRES_PASSWORD)" supabase-db psql -X -q -v ON_ERROR_STOP=1 -h localhost -U supabase_admin -d postgres "$@"; }
# carga un archivo de supabase/ como en el SQL Editor (usuario postgres);
# si algo pide más permisos, lo repite con el administrador de la base (los SQL se pueden repetir)
cargar_sql() {
  local err; err=$(mktemp)
  if ! sql_postgres < "$APP/supabase/$1" 2>"$err"; then
    dice "  $1: reintento con supabase_admin ($(grep -m1 ERROR "$err" || true))"
    sql_admin < "$APP/supabase/$1"
  fi
  rm -f "$err"
}
# psql contra supabase.com (usa las variables PG* que se piden en el paso 2)
sql_origen()   { psql -X -q -v ON_ERROR_STOP=1 "$@"; }

# --------------------------------------------------------------- 1. comprobaciones
paso "1/9 Comprobando el servidor"
[ -d "$APP/.git" ] || { echo "No encuentro $APP. Ejecuta antes setup.sh." >&2; exit 1; }
mem_mb=$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo)
libre_gb=$(df -BG --output=avail / | tail -1 | tr -dc 0-9)
dice "Memoria: ${mem_mb} MB · Disco libre: ${libre_gb} GB"
if [ "$mem_mb" -lt 3500 ]; then
  echo "AVISO: Supabase necesita al menos 4 GB de memoria; este servidor tiene ${mem_mb} MB." >&2
  echo "       Puede ir lento o fallar. Para seguir igual: SEGUIR=si bash $0" >&2
  [ "${SEGUIR:-no}" = si ] || exit 1
fi
[ "$libre_gb" -ge 8 ] || { echo "Hacen falta al menos 8 GB libres en disco." >&2; exit 1; }
apt-get update -qq
DEBIAN_FRONTEND=noninteractive apt-get install -y -qq postgresql-client jq git curl ca-certificates python3 >/dev/null

# trae lo último del repo (SQL, scripts y web)
sudo -u "$USUARIO" git -C "$APP" fetch --quiet origin main
sudo -u "$USUARIO" git -C "$APP" checkout --quiet -B main origin/main
sudo -u "$USUARIO" git -C "$APP" reset --quiet --hard origin/main
dice "Repo al día: $(sudo -u "$USUARIO" git -C "$APP" log -1 --format="%h %s")"

# --------------------------------------------------------------- 2. conexión a supabase.com
paso "2/9 Datos de supabase.com"
ORIGEN=no
if [ "$MIGRAR" = no ]; then
  dice "MIGRAR=no: no se traen datos."
elif [ -f "$DATOS_OK" ] && [ "$MIGRAR" != forzar ]; then
  dice "Los datos ya se trajeron el $(cat "$DATOS_OK"). (Para repetir: MIGRAR=forzar)"
else
  cat <<'TXT'
   En supabase.com: tu proyecto → botón «Connect» (arriba) → pestaña «Connection String»
   → tipo «URI» → elige «Session pooler» (NO «Direct connection»: este servidor no tiene IPv6).
   Copia la dirección tal cual (empieza por postgresql://postgres.…pooler.supabase.com:5432/postgres)
   y pégala aquí. La contraseña te la pido aparte y no se muestra ni se guarda.
TXT
  read -r -p "   Dirección (Session pooler): " URI </dev/tty
  read -r -s -p "   Contraseña de la base de datos de supabase.com: " CLAVE_ORIGEN </dev/tty; echo
  # separa la dirección en partes (si trae la contraseña o [YOUR-PASSWORD], se ignora)
  eval "$(URI="$URI" python3 - <<'PY'
import os, re, shlex
from urllib.parse import urlsplit, unquote
uri = os.environ['URI'].strip()
uri = re.sub(r'^(\w+://[^:/@]+):.*@', r'\1@', uri)   # fuera la contraseña o [YOUR-PASSWORD]
try:
    u = urlsplit(uri); ok = u.scheme in ('postgres', 'postgresql') and bool(u.hostname); u.port
except ValueError:
    ok = False
if not ok:
    print('echo "Esa dirección no parece de Postgres (debe empezar por postgresql://)." >&2; exit 1')
else:
    v = {'PGHOST': u.hostname, 'PGPORT': str(u.port or 5432), 'PGUSER': unquote(u.username or 'postgres'),
         'PGDATABASE': (u.path or '/postgres').lstrip('/') or 'postgres'}
    for k, x in v.items(): print(f'export {k}={shlex.quote(x)}')
PY
)"
  export PGPASSWORD="$CLAVE_ORIGEN" PGSSLMODE=require PGCONNECT_TIMEOUT=15
  unset CLAVE_ORIGEN URI
  # la referencia del proyecto (abcd1234) sale del usuario «postgres.abcd1234» o del host «db.abcd1234.supabase.co»
  REF="${PGUSER#postgres.}"
  [ "$REF" = "$PGUSER" ] && REF="$(printf '%s' "$PGHOST" | sed -n 's/^db\.\([a-z0-9]*\)\.supabase\.co$/\1/p')"
  [ -n "$REF" ] || { echo "No pude sacar la referencia del proyecto de esa dirección." >&2; exit 1; }
  URL_ORIGEN="https://$REF.supabase.co"
  if ! n=$(sql_origen -Atc "select count(*) from public.resenas" 2>&1); then
    echo "No pude entrar a supabase.com: $n" >&2
    echo "Revisa la dirección (Session pooler) y la contraseña. Si no la recuerdas: Project Settings → Database → Reset database password." >&2
    exit 1
  fi
  dice "Conectado a supabase.com (proyecto $REF): $n reseñas."
  ORIGEN=si
fi

# --------------------------------------------------------------- 3. Docker
paso "3/9 Docker"
if ! docker compose version >/dev/null 2>&1; then
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  # shellcheck disable=SC1091
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" \
    > /etc/apt/sources.list.d/docker.list
  apt-get update -qq
  DEBIAN_FRONTEND=noninteractive apt-get install -y -qq docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin >/dev/null
fi
systemctl enable --now docker >/dev/null
dice "$(docker --version) · $(docker compose version --short)"

# --------------------------------------------------------------- 4. archivos de Supabase
paso "4/9 Supabase ($SB_REF) en $SB"
if [ ! -f "$SB/docker-compose.yml" ]; then
  tmp=$(mktemp -d)
  git clone --quiet --depth 1 --filter=blob:none --sparse --branch "$SB_REF" https://github.com/supabase/supabase "$tmp/sb"
  git -C "$tmp/sb" sparse-checkout set docker >/dev/null
  mkdir -p "$SB"
  cp -a "$tmp/sb/docker/." "$SB/"
  rm -rf "$tmp"
  printf '%s\n' "$SB_REF" > "$SB/.supabase-version"
fi
cd "$SB"
if [ ! -f .env ]; then
  cp .env.example .env
  chmod 600 .env
  # claves nuevas, generadas aquí; no se muestran
  sh utils/generate-keys.sh --update-env >/dev/null
  sh utils/add-new-auth-keys.sh --update-env >/dev/null 2>&1 || true
  rm -f .env.old
  dice "Claves nuevas generadas en $SB/.env"
fi
chmod 600 .env
env_pon COMPOSE_FILE "docker-compose.yml:docker-compose.ikorart.yml"
env_pon SUPABASE_PUBLIC_URL "$URL_WEB"
env_pon API_EXTERNAL_URL "$URL_WEB/auth/v1"
env_pon SITE_URL "$URL_WEB"
env_pon ADDITIONAL_REDIRECT_URLS "$URL_WEB/panel.html"
env_pon DISABLE_SIGNUP true                 # nadie se registra solo; el administrador ya existe
env_pon ENABLE_EMAIL_SIGNUP true            # (necesario para entrar con correo y contraseña)
env_pon ENABLE_PHONE_SIGNUP false
env_pon ENABLE_PHONE_AUTOCONFIRM false
env_pon ENABLE_ANONYMOUS_USERS false
env_pon STUDIO_DEFAULT_ORGANIZATION Ikorart
env_pon STUDIO_DEFAULT_PROJECT Ikorart
env_pon POOLER_TENANT_ID ikorart
env_pon PROXY_DOMAIN "$DOMINIO"

# Docker abre sus puertos por encima del firewall: aquí solo escuchan en 127.0.0.1 (este servidor)
cat > docker-compose.ikorart.yml <<'YML'
# Ikorart (escrito por supabase-vps.sh): nada de Supabase queda abierto a internet.
# La web llega por Nginx (https://ikorart.com/rest/v1, /auth/v1, /storage/v1).
# El panel de Supabase (Studio) se abre con un túnel SSH a 127.0.0.1:8000.
services:
  api-gw:
    ports: !override
      - "127.0.0.1:8000:8000/tcp"
  supavisor:
    ports: !override
      - "127.0.0.1:5432:5432"
      - "127.0.0.1:6543:6543"
YML
docker compose config --quiet

# --------------------------------------------------------------- 5. arrancar
paso "5/9 Arrancando Supabase (la primera vez baja unos 3 GB)"
for i in 1 2 3; do
  docker compose pull --quiet && break
  [ "$i" = 3 ] && { echo "No se pudieron bajar las imágenes de Supabase." >&2; exit 1; }
  dice "Reintentando la descarga ($i)…"; sleep 20
done
docker compose up -d --remove-orphans
ANON="$(env_lee ANON_KEY)"
SERVICE="$(env_lee SERVICE_ROLE_KEY)"
# responde = el servicio contesta (no 000 ni 5xx del gateway)
responde() {
  local c
  c=$(curl -s -o /dev/null -w '%{http_code}' -H "apikey: $SERVICE" -H "Authorization: Bearer $SERVICE" "http://127.0.0.1:8000$1" || true)
  [[ "$c" =~ ^[234] ]]
}
listo=no
for _ in $(seq 1 120); do
  if responde /rest/v1/ && responde /auth/v1/health && responde /storage/v1/bucket; then listo=si; break; fi
  sleep 5
done
[ "$listo" = si ] || { docker compose ps; echo "Supabase no respondió a tiempo. Mira: cd $SB && docker compose logs --tail 50" >&2; exit 1; }
dice "Supabase responde (base de datos, API, login y fotos)."

# --------------------------------------------------------------- 6. esquema
paso "6/9 Cargando los SQL de Ikorart"
if [ -f "$ESQUEMA_OK" ]; then
  dice "Ya cargados el $(cat "$ESQUEMA_OK"). Solo se repite el último (reglas de reseñas)."
  cargar_sql resenas-abiertas.sql
else
  for f in "${SQLS[@]}"; do
    dice "$f"
    cargar_sql "$f"
  done
  date '+%Y-%m-%d %H:%M' > "$ESQUEMA_OK"
fi
# PostgREST relee el esquema
sql_postgres -c "notify pgrst, 'reload schema';" </dev/null

# --------------------------------------------------------------- 7. datos
paso "7/9 Trayendo los datos de supabase.com"
# columnas comunes (sin las calculadas) de una tabla en ambos lados
columnas() {
  local q="select string_agg(quote_ident(attname), ',' order by attname) from pg_attribute
           where attrelid = '$1'::regclass and attnum > 0 and not attisdropped and attgenerated = ''"
  comm -12 <(sql_origen -Atc "$q" | tr ',' '\n' | sort) <(sql_admin -Atc "$q" </dev/null | tr ',' '\n' | sort) | paste -sd, -
}
copiar() {
  local t="$1" cols n
  cols="$(columnas "$t")"
  [ -n "$cols" ] || { dice "  $t: sin columnas comunes, se salta"; return; }
  # replica = sin disparadores ni revisiones: los datos entran tal cual estaban (fechas, aprobadas, IP…)
  sql_origen -c "\\copy (select $cols from $t) to stdout" \
    | sql_admin -c "set session_replication_role = replica" -c "\\copy $t ($cols) from pstdin"
  n="$(sql_admin -Atc "select count(*) from $t" </dev/null)"
  dice "  $t: $n filas"
}
if [ "$ORIGEN" = si ]; then
  # tablas de public que existen en los dos lados
  q_tablas="select quote_ident(table_name) from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by 1"
  mapfile -t TABLAS < <(comm -12 <(sql_origen -Atc "$q_tablas" | sort) <(sql_admin -Atc "$q_tablas" </dev/null | sort))
  dice "Tablas: ${TABLAS[*]}"
  # se vacía lo de aquí (solo public y usuarios) y se copia todo de nuevo
  lista=""; for t in "${TABLAS[@]}"; do lista="$lista${lista:+, }public.$t"; done
  sql_admin -c "set session_replication_role = replica" \
            -c "truncate $lista restart identity cascade" \
            -c "delete from auth.identities" -c "delete from auth.users" </dev/null
  copiar auth.users
  copiar auth.identities
  for t in "${TABLAS[@]}"; do copiar "public.$t"; done
  # contadores de id al máximo copiado
  sql_admin <<'SQL'
do $$ declare r record; begin
for r in select c.table_schema, c.table_name, c.column_name from information_schema.columns c
         where c.table_schema = 'public' and (c.is_identity = 'YES' or c.column_default like 'nextval(%') loop
  execute format('select setval(pg_get_serial_sequence(%L, %L), greatest(coalesce((select max(%I) from %I.%I), 0), 1))',
    r.table_schema || '.' || r.table_name, r.column_name, r.column_name, r.table_schema, r.table_name);
end loop; end $$;
SQL
  # buckets de fotos que existan allá y no aquí
  sql_origen -c "\\copy (select id, name, public, file_size_limit, allowed_mime_types from storage.buckets) to stdout" \
    | sql_admin -c "create temp table b (id text, name text, public boolean, file_size_limit bigint, allowed_mime_types text[])" \
                -c "\\copy b from pstdin" \
                -c "insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) select * from b on conflict (id) do nothing"
  # fotos: se bajan de supabase.com y se suben aquí
  dir=$(mktemp -d); ok=0; mal=0
  while IFS=$'\t' read -r bucket nombre tipo; do
    [ -n "$nombre" ] || continue
    ruta="$(python3 -c 'import sys, urllib.parse as u; print(u.quote(sys.argv[1]))' "$nombre")"
    if curl -fsS -o "$dir/f" "$URL_ORIGEN/storage/v1/object/public/$bucket/$ruta" \
       && curl -fsS -o /dev/null -X POST "http://127.0.0.1:8000/storage/v1/object/$bucket/$ruta" \
            -H "apikey: $SERVICE" -H "Authorization: Bearer $SERVICE" -H "x-upsert: true" \
            -H "Content-Type: ${tipo:-application/octet-stream}" --data-binary "@$dir/f"; then
      ok=$((ok + 1))
    else
      mal=$((mal + 1)); dice "  no se pudo copiar la foto $bucket/$nombre"
    fi
  done < <(sql_origen -AtF $'\t' -c "select bucket_id, name, coalesce(metadata->>'mimetype', '') from storage.objects where name not like '%.emptyFolderPlaceholder' order by 1, 2")
  rm -rf "$dir"
  if [ "$mal" -gt 0 ]; then dice "Fotos copiadas: $ok · con error: $mal"; else dice "Fotos copiadas: $ok"; fi
  # las direcciones de las fotos apuntaban a supabase.com: ahora a ikorart.com
  sql_admin -v viejo="$URL_ORIGEN" -v nuevo="$URL_WEB" <<'SQL'
set ikorart.viejo to :'viejo';
set ikorart.nuevo to :'nuevo';
set session_replication_role = replica;
do $$ declare r record; v text := current_setting('ikorart.viejo'); n text := current_setting('ikorart.nuevo'); k bigint; begin
for r in select table_name, column_name, data_type, udt_name from information_schema.columns
         where table_schema = 'public' and data_type in ('text', 'character varying', 'jsonb', 'json', 'ARRAY') loop
  if r.data_type = 'ARRAY' and r.udt_name not in ('_text', '_varchar') then continue; end if;
  execute format('update public.%I set %I = replace(%I::text, %L, %L)::%s where %I::text like %L',
    r.table_name, r.column_name, r.column_name, v, n,
    case when r.data_type = 'ARRAY' then 'text[]' when r.data_type in ('jsonb', 'json') then r.data_type else 'text' end,
    r.column_name, '%' || v || '%');
  get diagnostics k = row_count;
  if k > 0 then raise notice '   %.%: % direcciones de fotos cambiadas', r.table_name, r.column_name, k; end if;
end loop; end $$;
SQL
  date '+%Y-%m-%d %H:%M' > "$DATOS_OK"
  unset PGPASSWORD
  dice "Datos traídos."
else
  dice "Sin datos que traer."
fi
# el último SQL otra vez, por si los datos traían reglas viejas de reseñas
cargar_sql resenas-abiertas.sql
sql_postgres -c "notify pgrst, 'reload schema';" </dev/null

# --------------------------------------------------------------- 8. web
paso "8/9 Conectando la web con este servidor"
umask 022
printf 'VITE_SUPABASE_URL=%s\nVITE_SUPABASE_ANON=%s\n' "$URL_WEB" "$ANON" > /etc/ikorart/web.env
chmod 644 /etc/ikorart/web.env   # la clave anon es pública por diseño (la ve cualquier visitante)
cat > /etc/nginx/snippets/ikorart-api.conf <<'NGX'
# Ikorart (escrito por supabase-vps.sh): API de Supabase de este servidor.
# Solo estas tres rutas; el panel de Supabase y la base de datos no se publican.
location ^~ /rest/v1/    { include snippets/ikorart-proxy-supabase.conf; }
location ^~ /auth/v1/    { include snippets/ikorart-proxy-supabase.conf; }
location ^~ /storage/v1/ { include snippets/ikorart-proxy-supabase.conf; client_max_body_size 12m; }
NGX
cat > /etc/nginx/snippets/ikorart-proxy-supabase.conf <<'NGX'
proxy_pass http://127.0.0.1:8000;
proxy_http_version 1.1;
proxy_set_header Host $host;
# la IP real del visitante (se reemplaza, no se añade: así nadie puede inventarse otra)
proxy_set_header X-Forwarded-For $remote_addr;
proxy_set_header X-Real-IP $remote_addr;
proxy_set_header X-Forwarded-Proto $scheme;
proxy_set_header X-Forwarded-Host $host;
proxy_read_timeout 60s;
add_header Cache-Control "no-store" always;
add_header X-Content-Type-Options "nosniff" always;
NGX
# setup.sh (del repo) rehace Nginx con la API, instala deploy.sh nuevo, el revisor automático
# y reconstruye la web con la clave nueva
bash "$APP/scripts/setup.sh"
code=$(curl -s -o /dev/null -w '%{http_code}' -H "apikey: $ANON" "$URL_WEB/rest/v1/resenas?select=id&limit=1" || true)
dice "Prueba desde fuera: $URL_WEB/rest/v1/resenas → HTTP $code"

# --------------------------------------------------------------- 9. copias de seguridad
paso "9/9 Copia de seguridad diaria"
cat > /usr/local/sbin/ikorart-copia <<'SH'
#!/usr/bin/env bash
# Ikorart: copia diaria de la base de datos y las fotos (se guardan 14 días)
set -Eeuo pipefail
d=/var/backups/ikorart; mkdir -p "$d"; chmod 700 "$d"
f="$d/$(date +%Y%m%d-%H%M)"
pass="$(grep -m1 '^POSTGRES_PASSWORD=' /opt/supabase/.env | cut -d= -f2-)"
docker exec -e PGPASSWORD="$pass" supabase-db pg_dump -h localhost -U supabase_admin -d postgres -Fc > "$f-base.dump"
tar -C /opt/supabase/volumes -czf "$f-fotos.tar.gz" storage
find "$d" -type f -mtime +14 -delete
echo "[$(date '+%F %T')] copia: $(du -sh "$f-base.dump" | cut -f1) base, $(du -sh "$f-fotos.tar.gz" | cut -f1) fotos"
SH
chmod 700 /usr/local/sbin/ikorart-copia
cat > /etc/systemd/system/ikorart-copia.service <<'UNIT'
[Unit]
Description=Ikorart: copia de seguridad de la base de datos y las fotos
After=docker.service

[Service]
Type=oneshot
ExecStart=/usr/local/sbin/ikorart-copia
StandardOutput=append:/var/log/ikorart/copias.log
StandardError=append:/var/log/ikorart/copias.log
UNIT
cat > /etc/systemd/system/ikorart-copia.timer <<'UNIT'
[Unit]
Description=Ikorart: copia de seguridad diaria (3:40)

[Timer]
OnCalendar=*-*-* 03:40
Persistent=true

[Install]
WantedBy=timers.target
UNIT
systemctl daemon-reload
systemctl enable --now ikorart-copia.timer >/dev/null
/usr/local/sbin/ikorart-copia

# acceso al panel de Supabase: en un archivo que solo lee root (no en el registro)
acceso=/root/supabase-acceso.txt
( umask 077
  printf 'Panel de Supabase (Studio) de Ikorart\n'
  printf 'Abre un túnel en Termius (Port Forwarding → Local): puerto local 8000 → destino 127.0.0.1 puerto 8000,\n'
  printf 'y luego en el navegador: http://localhost:8000\n\n'
  printf 'Usuario:    %s\n' "$(env_lee DASHBOARD_USERNAME)"
  printf 'Contraseña: %s\n' "$(env_lee DASHBOARD_PASSWORD)"
) > "$acceso"

paso "Listo"
cat <<TXT
   Supabase corre en este servidor (/opt/supabase) y la web ya lo usa: $URL_WEB
   · Panel de Supabase (SQL Editor, tablas, usuarios): mira cómo entrar con
       cat $acceso
     (no compartas ese archivo; la contraseña es solo tuya).
   · Tu panel de Ikorart sigue en $URL_WEB/panel.html con tu mismo correo y contraseña.
   · Copia de seguridad diaria en /var/backups/ikorart (14 días).
   · Cada 5 minutos el servidor revisa GitHub (main) y publica los cambios solo.
   · Estado:  cd $SB && docker compose ps
   Cuando compruebes que todo está bien, puedes pausar el proyecto en supabase.com.
TXT
