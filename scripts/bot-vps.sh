#!/usr/bin/env bash
# Ikorart · asistente nocturno de Instagram con IA local (Ollama)
#
# Instala en el VPS:
#   · 4 GB de swap (memoria de reserva en disco), si no hay.
#   · Ollama + el modelo (por defecto qwen3:4b), solo en 127.0.0.1, con límite de CPU y memoria.
#   · Las tablas del bot en la base de datos (supabase/bot.sql).
#   · El bot (bot/ikorart-bot.mjs) como servicio, y el webhook https://ikorart.com/instagram/webhook.
#
# Uso (como root):
#   bash bot-vps.sh                instala o actualiza todo y luego pide los datos de Instagram
#   bash bot-vps.sh instagram      pone o cambia la clave secreta de la app y el token de Instagram
#   bash bot-vps.sh datos          lo que hay que poner en Meta (URL del webhook y token de verificación)
#   bash bot-vps.sh probar "texto" pregunta algo al bot sin pasar por Instagram
#   bash bot-vps.sh estado         cómo está el bot, la IA y la memoria
#   bash bot-vps.sh registro       últimas líneas del registro del bot
#   bash bot-vps.sh modelo NOMBRE  cambia el modelo (ej. qwen3:1.7b) y lo descarga
#
# Los datos secretos van en /etc/ikorart/bot.env (solo root y el bot los leen); nunca en el repo ni en el chat.

set -Eeuo pipefail
trap 'echo "ERROR en la línea $LINENO. Revisa el mensaje de arriba." >&2' ERR
[ "$(id -u)" -eq 0 ] || { echo "Ejecútalo como root." >&2; exit 1; }

APP=/opt/ikorart
USUARIO_APP=ikorart
USUARIO_BOT=ikorart-bot
ENV=/etc/ikorart/bot.env
SUPA=/opt/supabase
DOMINIO=ikorart.com
PUERTO=8787
MODELO_DEF=qwen3:4b

dice() { printf '   %s\n' "$*"; }
paso() { printf '\n== %s\n' "$*"; }
env_lee() { if [ -f "$2" ]; then sed -n "s/^$1=//p" "$2" | tail -n1; fi; }
env_pon() {  # env_pon CLAVE valor archivo (sin mostrar el valor)
  K="$1" V="$2" python3 - "$3" <<'PY'
import os, sys
p = sys.argv[1]; k = os.environ['K']; v = os.environ['V']
try: lineas = open(p).read().splitlines()
except FileNotFoundError: lineas = []
lineas = [l for l in lineas if not l.startswith(k + '=')] + [f'{k}={v}']
open(p, 'w').write('\n'.join(lineas) + '\n')
PY
}
aleatorio() { python3 -c 'import secrets; print(secrets.token_urlsafe(24))'; }

# ------------------------------------------------------------------ partes
actualizar_repo() {
  paso "Código del repositorio"
  sudo -u "$USUARIO_APP" git -C "$APP" fetch -q origin main
  sudo -u "$USUARIO_APP" git -C "$APP" reset -q --hard origin/main
  dice "Versión $(sudo -u "$USUARIO_APP" git -C "$APP" rev-parse --short HEAD)."
  # la web nueva trae los datos que lee el bot (.bot/datos.json)
  sudo -u "$USUARIO_APP" -H /usr/local/bin/ikorart-deploy publicar >/dev/null 2>&1 || sudo -u "$USUARIO_APP" -H /usr/local/bin/ikorart-deploy publicar
  [ -f /var/www/ikorart/actual/.bot/datos.json ] || { echo "La web no generó .bot/datos.json." >&2; exit 1; }
  dice "Web publicada con los datos para el bot."
}

swap() {
  paso "Memoria de reserva (swap)"
  if swapon --show=NAME --noheadings | grep -q .; then dice "Ya hay swap: $(swapon --show=SIZE --noheadings | paste -sd+ -)."; return; fi
  fallocate -l 4G /swapfile 2>/dev/null || dd if=/dev/zero of=/swapfile bs=1M count=4096 status=none
  chmod 600 /swapfile
  mkswap -q /swapfile >/dev/null
  swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  printf 'vm.swappiness = 10\n' > /etc/sysctl.d/99-ikorart-swap.conf
  sysctl -q -p /etc/sysctl.d/99-ikorart-swap.conf
  dice "4 GB de swap activos (solo se usan si se llena la RAM)."
}

ollama_instalar() {
  paso "Ollama (IA local)"
  if ! command -v ollama >/dev/null; then
    apt-get install -y -qq zstd >/dev/null 2>&1 || true
    curl -fsSL https://ollama.com/install.sh -o /tmp/ollama-install.sh
    sh /tmp/ollama-install.sh
    rm -f /tmp/ollama-install.sh
  fi
  # solo para este servidor, un modelo a la vez, y que nunca deje sin recursos a la web
  mkdir -p /etc/systemd/system/ollama.service.d
  cat > /etc/systemd/system/ollama.service.d/ikorart.conf <<'UNIT'
[Service]
Environment=OLLAMA_HOST=127.0.0.1:11434
Environment=OLLAMA_KEEP_ALIVE=5m
Environment=OLLAMA_NUM_PARALLEL=1
Environment=OLLAMA_MAX_LOADED_MODELS=1
CPUQuota=400%
MemoryMax=7G
Nice=10
UNIT
  systemctl daemon-reload
  systemctl enable ollama >/dev/null 2>&1
  systemctl restart ollama
  for _ in $(seq 30); do curl -fs http://127.0.0.1:11434/api/version >/dev/null && break; sleep 1; done
  dice "Ollama $(curl -fs http://127.0.0.1:11434/api/version | python3 -c 'import json,sys; print(json.load(sys.stdin)["version"])') en 127.0.0.1:11434 (máx. 4 de 6 núcleos y 7 GB)."
}

modelo_bajar() {
  local m="$1"
  paso "Modelo $m"
  if ollama list | awk 'NR>1{print $1}' | grep -qx "$m"; then dice "Ya descargado."; else ollama pull "$m"; fi
  dice "Probando (la primera vez tarda en cargar)…"
  local t0; t0=$(date +%s)
  M="$m" python3 - <<'PY'
import json, os, urllib.request
b = json.dumps({"model": os.environ["M"], "prompt": "Responde solo: hola", "stream": False, "think": False, "options": {"num_predict": 10}}).encode()
r = urllib.request.urlopen(urllib.request.Request("http://127.0.0.1:11434/api/generate", b, {"Content-Type": "application/json"}), timeout=300)
print("   La IA responde:", json.load(r).get("response", "").strip()[:60])
PY
  dice "Listo en $(( $(date +%s) - t0 )) s."
}

base_de_datos() {
  paso "Tablas del bot en la base de datos"
  local pw; pw="$(env_lee POSTGRES_PASSWORD "$SUPA/.env")"
  [ -n "$pw" ] || { echo "No encuentro la base de datos en $SUPA. Ejecuta antes supabase-vps.sh." >&2; exit 1; }
  docker exec -i -e PGPASSWORD="$pw" supabase-db psql -X -q -v ON_ERROR_STOP=1 -h localhost -U postgres < "$APP/supabase/bot.sql"
  dice "bot_ajustes y bot_mensajes listas (solo el administrador las ve)."
}

configuracion() {
  paso "Configuración del bot"
  id "$USUARIO_BOT" >/dev/null 2>&1 || useradd --system --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin "$USUARIO_BOT"
  install -d -m 755 /etc/ikorart
  [ -f "$ENV" ] || { umask 077; : > "$ENV"; }
  chown root:"$USUARIO_BOT" "$ENV"; chmod 640 "$ENV"
  [ -n "$(env_lee IG_VERIFY_TOKEN "$ENV")" ] || env_pon IG_VERIFY_TOKEN "$(aleatorio)" "$ENV"
  [ -n "$(env_lee MODELO "$ENV")" ] || env_pon MODELO "$MODELO_DEF" "$ENV"
  env_pon PUERTO "$PUERTO" "$ENV"
  env_pon SUPABASE_URL "http://127.0.0.1:8000" "$ENV"
  env_pon SUPABASE_SERVICE_KEY "$(env_lee SERVICE_ROLE_KEY "$SUPA/.env")" "$ENV"
  [ -n "$(env_lee GRAPH_VERSION "$ENV")" ] || env_pon GRAPH_VERSION "v23.0" "$ENV"
  dice "Datos en $ENV (solo root y el bot)."
}

servicio() {
  paso "Servicio del bot"
  sudo -u "$USUARIO_BOT" test -r "$APP/bot/ikorart-bot.mjs" || chmod o+rx "$APP" "$APP/bot"
  sudo -u "$USUARIO_BOT" test -r /var/www/ikorart/actual/.bot/datos.json || { echo "El bot no puede leer los datos de la web." >&2; exit 1; }
  cat > /etc/systemd/system/ikorart-bot.service <<UNIT
[Unit]
Description=Ikorart: asistente nocturno de Instagram
After=network-online.target docker.service ollama.service
Wants=network-online.target

[Service]
User=$USUARIO_BOT
EnvironmentFile=$ENV
Environment=DATOS=/var/www/ikorart/actual/.bot/datos.json
Environment=ESTADO=/var/lib/ikorart-bot/estado.json
ExecStart=/usr/bin/node $APP/bot/ikorart-bot.mjs
Restart=always
RestartSec=5
StateDirectory=ikorart-bot
StateDirectoryMode=0700
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
MemoryMax=300M

[Install]
WantedBy=multi-user.target
UNIT
  # cuando GitHub trae una versión nueva del bot, se reinicia solo
  cat > /etc/systemd/system/ikorart-bot-codigo.path <<UNIT
[Unit]
Description=Ikorart: reiniciar el bot cuando cambia su código

[Path]
PathChanged=$APP/bot/ikorart-bot.mjs
Unit=ikorart-bot-reinicio.service

[Install]
WantedBy=multi-user.target
UNIT
  cat > /etc/systemd/system/ikorart-bot-reinicio.service <<'UNIT'
[Unit]
Description=Ikorart: reiniciar el bot

[Service]
Type=oneshot
ExecStart=/usr/bin/systemctl restart ikorart-bot.service
UNIT
  systemctl daemon-reload
  systemctl enable --now ikorart-bot-codigo.path >/dev/null 2>&1
  systemctl enable ikorart-bot >/dev/null 2>&1
  systemctl restart ikorart-bot
  for _ in $(seq 15); do curl -fs "http://127.0.0.1:$PUERTO/salud" >/dev/null && break; sleep 1; done
  curl -fs "http://127.0.0.1:$PUERTO/salud" >/dev/null || { journalctl -u ikorart-bot -n 20 --no-pager; echo "El bot no arrancó." >&2; exit 1; }
  dice "Bot activo en 127.0.0.1:$PUERTO."
}

nginx_webhook() {
  paso "Webhook público"
  cat > /etc/nginx/snippets/ikorart-api-bot.conf <<NGX
# Ikorart (escrito por bot-vps.sh): solo esta dirección llega al bot; lo demás del bot no se publica
location = /instagram/webhook {
  proxy_pass http://127.0.0.1:$PUERTO;
  proxy_http_version 1.1;
  proxy_set_header Host \$host;
  proxy_set_header X-Real-IP \$remote_addr;
  client_max_body_size 1m;
  add_header Cache-Control "no-store" always;
}
NGX
  nginx -t 2>/dev/null || { nginx -t; exit 1; }
  systemctl reload nginx
  local code; code=$(curl -s -o /dev/null -w '%{http_code}' "https://$DOMINIO/instagram/webhook?hub.mode=subscribe&hub.verify_token=x&hub.challenge=1" || true)
  if [ "$code" = 403 ]; then dice "https://$DOMINIO/instagram/webhook responde (rechaza tokens falsos, como debe)."
  else dice "AVISO: el webhook respondió HTTP $code."; fi
}

datos() {
  local v; v="$(env_lee IG_VERIFY_TOKEN "$ENV")"
  cat <<TXT

   ── Datos para Meta (developers.facebook.com → tu app → Instagram → Webhooks):
        URL de devolución de llamada:  https://$DOMINIO/instagram/webhook
        Token de verificación:         $v
        Campo a suscribir:             messages
TXT
}

instagram() {
  paso "Conectar Instagram"
  echo "   Pega los datos de tu app de Meta. No se muestran al escribir. Enter vacío = dejar como está."
  local s t
  read -r -s -p "   Clave secreta de la app de Instagram (Instagram app secret): " s </dev/tty; echo
  read -r -s -p "   Token de acceso de tu cuenta de Instagram: " t </dev/tty; echo
  [ -n "$s" ] && env_pon IG_APP_SECRET "$s" "$ENV"
  [ -n "$t" ] && env_pon IG_TOKEN "$t" "$ENV"
  t="$(env_lee IG_TOKEN "$ENV")"
  if [ -n "$t" ]; then
    T="$t" V="$(env_lee GRAPH_VERSION "$ENV")" python3 - <<'PY' || true
import json, os, urllib.request, urllib.error
req = urllib.request.Request(f"https://graph.instagram.com/{os.environ['V']}/me?fields=user_id,username", headers={"Authorization": "Bearer " + os.environ["T"]})
try:
    j = json.load(urllib.request.urlopen(req, timeout=20))
    print(f"   Token válido: cuenta @{j.get('username')}")
except urllib.error.HTTPError as e:
    print("   AVISO: Instagram rechazó el token:", json.load(e).get("error", {}).get("message", e.code))
except Exception as e:
    print("   AVISO: no se pudo comprobar el token:", e)
PY
  fi
  systemctl restart ikorart-bot
  dice "Bot reiniciado con los datos nuevos."
}

probar() {
  local texto="${1:-Hola, ¿cuánto cuesta un ramo de girasoles y hacen delivery a Mañongo?}"
  echo "   Cliente: $texto"
  echo "   (pensando… la primera vez puede tardar hasta un minuto)"
  T="$texto" python3 - "$PUERTO" <<'PY'
import json, os, sys, urllib.request
b = json.dumps({"texto": os.environ["T"]}).encode()
r = json.load(urllib.request.urlopen(urllib.request.Request(f"http://127.0.0.1:{sys.argv[1]}/probar", b, {"Content-Type": "application/json"}), timeout=300))
print(f"   Bot ({r.get('segundos')} s): {r.get('respuesta') or r}")
PY
}

estado() {
  echo "== Bot";    systemctl is-active ikorart-bot || true
  curl -fs "http://127.0.0.1:$PUERTO/salud" | python3 -m json.tool 2>/dev/null | sed 's/^/   /' || echo "   no responde"
  echo "== IA";     systemctl is-active ollama || true; ollama ps 2>/dev/null | sed 's/^/   /'
  echo "== Memoria"; free -h | sed 's/^/   /'
}

orden="${1:-}"
case "$orden" in
  "")
    actualizar_repo; swap; ollama_instalar
    configuracion; modelo_bajar "$(env_lee MODELO "$ENV")"
    base_de_datos; servicio; nginx_webhook
    if [ -z "$(env_lee IG_TOKEN "$ENV")" ]; then
      paso "Instagram"
      dice "Aún no está conectado. Cuando tengas la app de Meta: bash $0 instagram"
    fi
    datos
    paso "Prueba"; probar ;;
  instagram) instagram ;;
  datos)     datos ;;
  probar)    shift; probar "$*" ;;
  estado)    estado ;;
  registro)  journalctl -u ikorart-bot -n 60 --no-pager ;;
  modelo)    [ -n "${2:-}" ] || { echo "Falta el nombre: bash $0 modelo qwen3:1.7b" >&2; exit 2; }
             ollama_instalar; modelo_bajar "$2"; env_pon MODELO "$2" "$ENV"; systemctl restart ikorart-bot; dice "Modelo cambiado a $2." ;;
  *) echo "Orden desconocida: $orden. Las opciones están al principio de $0" >&2; exit 2 ;;
esac
