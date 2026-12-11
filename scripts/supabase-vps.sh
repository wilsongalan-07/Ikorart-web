#!/usr/bin/env bash
# Ikorart · base de datos propia en el VPS (Supabase self-hosted, sin supabase.com)
#
# Monta TODO desde cero, sin usar supabase.com para nada.
# Qué hace (se puede repetir sin miedo: lo ya hecho no se rehace):
#   1. Revisa memoria y disco, y trae lo último del repo.
#   2. Instala Docker.
#   3. Instala Supabase (software libre, self-hosted) en /opt/supabase, con claves nuevas generadas aquí.
#      La base de datos y su panel solo escuchan en 127.0.0.1: nada queda abierto a internet.
#   4. Lo arranca.
#   5. Carga todos los SQL del repo (supabase/*.sql) en orden: tablas vacías, reglas y permisos.
#   6. Crea tu usuario administrador (te pide correo y contraseña la primera vez).
#   7. Conecta la web: https://ikorart.com/rest/v1, /auth/v1 y /storage/v1 van a este servidor,
#      la web se reconstruye y queda la publicación automática desde GitHub (cada 5 minutos).
#   8. Copia de seguridad diaria de la base de datos y las fotos (se guardan 14 días).
#
# Uso (como root, en el VPS):
#   bash /opt/ikorart/scripts/supabase-vps.sh
#
# Ninguna clave se escribe en el repo ni en el registro. Quedan en /opt/supabase/.env (solo root).

set -Eeuo pipefail
trap 'echo "ERROR en la línea $LINENO. Revisa el mensaje de arriba." >&2' ERR

[ "$(id -u)" -eq 0 ] || { echo "Ejecútalo como root." >&2; exit 1; }

SB=/opt/supabase
SB_REF="${SB_REF:-self-hosted/v0.8.6}"           # versión fija de Supabase (probada)
APP=/opt/ikorart
USUARIO=ikorart
LOG=/var/log/ikorart/supabase.log
ESQUEMA_OK="$SB/.ikorart-esquema"
# orden en que se crearon; cada uno se apoya en los anteriores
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


# --------------------------------------------------------------- 1. comprobaciones
paso "1/8 Comprobando el servidor"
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

# --------------------------------------------------------------- 2. Docker
paso "2/8 Docker"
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

# --------------------------------------------------------------- 3. archivos de Supabase
paso "3/8 Supabase ($SB_REF) en $SB"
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
env_pon ADDITIONAL_REDIRECT_URLS "https://panel.$DOMINIO"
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

# --------------------------------------------------------------- 4. arrancar
paso "4/8 Arrancando Supabase (la primera vez baja unos 3 GB)"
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

# --------------------------------------------------------------- 5. esquema
paso "5/8 Cargando los SQL de Ikorart"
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

# --------------------------------------------------------------- 6. administrador
paso "6/8 Tu usuario administrador"
usuarios="$(sql_admin -Atc "select count(*) from auth.users" </dev/null)"
if [ "$usuarios" != 0 ]; then
  dice "Ya existe ($usuarios usuario/s). Para cambiar la contraseña: panel de Supabase → Authentication."
else
  echo "   Con este correo y contraseña entrarás a https://panel.$DOMINIO. La contraseña no se muestra ni se guarda en el registro."
  while :; do
    read -r -p "   Correo: " CORREO </dev/tty
    [[ "$CORREO" =~ ^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$ ]] || { echo "   Ese correo no parece válido."; continue; }
    read -r -s -p "   Contraseña (mínimo 10 caracteres): " C1 </dev/tty; echo
    read -r -s -p "   Repite la contraseña: " C2 </dev/tty; echo
    [ "${#C1}" -ge 10 ] || { echo "   Muy corta."; continue; }
    [ "$C1" = "$C2" ] || { echo "   No coinciden."; continue; }
    break
  done
  cuerpo="$(CORREO="$CORREO" CLAVE="$C1" python3 -c 'import json, os; print(json.dumps({"email": os.environ["CORREO"], "password": os.environ["CLAVE"], "email_confirm": True}))')"
  unset C1 C2
  code=$(printf '%s' "$cuerpo" | curl -s -o /tmp/ikorart-admin.json -w '%{http_code}' -X POST http://127.0.0.1:8000/auth/v1/admin/users \
    -H "apikey: $SERVICE" -H "Authorization: Bearer $SERVICE" -H "Content-Type: application/json" --data-binary @- || true)
  unset cuerpo
  if [[ "$code" != 2* ]]; then
    echo "No se pudo crear el usuario (HTTP $code): $(head -c 300 /tmp/ikorart-admin.json)" >&2; rm -f /tmp/ikorart-admin.json; exit 1
  fi
  rm -f /tmp/ikorart-admin.json
  dice "Usuario $CORREO creado."
fi
# el primer usuario queda como administrador (seguridad.sql); se comprueba
admins="$(sql_admin -Atc "select count(*) from public.administradores" </dev/null)"
if [ "$admins" = 0 ]; then
  sql_admin -c "insert into public.administradores (id) select id from auth.users order by created_at limit 1 on conflict do nothing" </dev/null
fi
dice "Administradores: $(sql_admin -Atc "select string_agg(u.email, ', ') from public.administradores a join auth.users u on u.id = a.id" </dev/null)"

# --------------------------------------------------------------- 7. web
paso "7/8 Conectando la web con este servidor"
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

# --------------------------------------------------------------- 8. copias de seguridad
paso "8/8 Copia de seguridad diaria"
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
   · Tu panel de Ikorart: https://panel.$DOMINIO con el correo y la contraseña que pusiste.
   · Copia de seguridad diaria en /var/backups/ikorart (14 días).
   · Cada 5 minutos el servidor revisa GitHub (main) y publica los cambios solo.
   · Estado:  cd $SB && docker compose ps
   Ya no dependes de supabase.com: puedes borrar ese proyecto y tu cuenta cuando quieras.
TXT
