#!/usr/bin/env bash
# Ikorart · asistente nocturno de WhatsApp e Instagram con IA local (Ollama)
#
# Instala en el VPS:
#   · 4 GB de swap (memoria de reserva en disco), si no hay.
#   · Ollama + el modelo (por defecto qwen3:4b-instruct-2507), solo en 127.0.0.1, con límite de CPU y memoria.
#   · Las tablas del bot en la base de datos (supabase/bot.sql).
#   · El núcleo del bot (bot/ikorart-bot.mjs) y dos conectores, cada uno como servicio:
#       WhatsApp  (bot/whatsapp)  se vincula escaneando un QR, como WhatsApp Web.
#       Instagram (bot/instagram) se vincula con usuario y contraseña (la contraseña no se guarda).
#     Ninguno usa la API de Meta. Son conexiones NO oficiales: van despacio a propósito para parecer una
#     persona, pero WhatsApp o Instagram podrían pedir verificación o limitar la cuenta.
#
# Uso (como root):
#   bash bot-vps.sh                    instala o actualiza todo
#   bash bot-vps.sh whatsapp           vincula WhatsApp con un QR (en esta terminal)
#   bash bot-vps.sh whatsapp 58412…    vincula WhatsApp con un código de 8 letras en vez de QR
#   bash bot-vps.sh instagram          vincula Instagram (usuario, contraseña y código si lo pide)
#   bash bot-vps.sh desvincular RED    cierra la sesión de whatsapp o instagram en este servidor
#   bash bot-vps.sh proxy-instagram    pone (o quita) un proxy para Instagram
#   bash bot-vps.sh probar "texto"     pregunta algo al bot sin pasar por las redes
#   bash bot-vps.sh estado             cómo está el bot, los conectores, la IA y la memoria
#   bash bot-vps.sh registro           últimas líneas del registro
#   bash bot-vps.sh modelo NOMBRE      cambia el modelo (ej. qwen3:1.7b) y lo descarga
#
# Las sesiones y claves van en /var/lib/ikorart-bot y /etc/ikorart/bot.env (solo root y el bot);
# nunca en el repo ni en el chat.

set -Eeuo pipefail
trap 'echo "ERROR en la línea $LINENO. Revisa el mensaje de arriba." >&2' ERR
[ "$(id -u)" -eq 0 ] || { echo "Ejecútalo como root." >&2; exit 1; }

APP=/opt/ikorart
USUARIO_APP=ikorart
USUARIO_BOT=ikorart-bot
ENV=/etc/ikorart/bot.env
SUPA=/opt/supabase
PUERTO=8787
MODELO_DEF=qwen3:4b-instruct-2507-q4_K_M   # versión sin «pensamiento»: responde directo
ESTADO_DIR=/var/lib/ikorart-bot
LIBS=/opt/ikorart-bot                      # dependencias de los conectores (fuera del repo)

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
Environment=OLLAMA_KEEP_ALIVE=30m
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
  # restos de la versión con la API de Meta
  sed -i -E '/^(IG_VERIFY_TOKEN|IG_APP_SECRET|IG_TOKEN|GRAPH_VERSION)=/d' "$ENV"
  [ -n "$(env_lee BOT_CLAVE "$ENV")" ] || env_pon BOT_CLAVE "$(aleatorio)" "$ENV"
  # qwen3:4b ahora es la versión que «piensa» en inglés antes de responder: se cambia por la directa
  case "$(env_lee MODELO "$ENV")" in ""|qwen3:4b) env_pon MODELO "$MODELO_DEF" "$ENV" ;; esac
  env_pon PUERTO "$PUERTO" "$ENV"
  env_pon SUPABASE_URL "http://127.0.0.1:8000" "$ENV"
  env_pon SUPABASE_SERVICE_KEY "$(env_lee SERVICE_ROLE_KEY "$SUPA/.env")" "$ENV"
  install -d -o "$USUARIO_BOT" -g "$USUARIO_BOT" -m 700 "$ESTADO_DIR"
  rm -f "$ESTADO_DIR/estado.json"           # token de Instagram de la versión anterior
  dice "Datos en $ENV y $ESTADO_DIR (solo root y el bot)."
}

conectores_instalar() {
  paso "Conectores (WhatsApp e Instagram)"
  DEBIAN_FRONTEND=noninteractive apt-get install -y -qq python3-venv >/dev/null
  install -d -m 755 "$LIBS" "$LIBS/whatsapp"
  # WhatsApp: librería Baileys (Node). Se reinstala solo si cambió el package-lock.json
  if ! cmp -s "$APP/bot/whatsapp/package-lock.json" "$LIBS/whatsapp/package-lock.json"; then
    cp "$APP/bot/whatsapp/package.json" "$APP/bot/whatsapp/package-lock.json" "$LIBS/whatsapp/"
    (cd "$LIBS/whatsapp" && npm ci --omit=dev --ignore-scripts --no-audit --no-fund --loglevel=error)
  fi
  ln -sfn "$LIBS/whatsapp/node_modules" "$APP/bot/whatsapp/node_modules"
  dice "WhatsApp: $(node -p "require('$LIBS/whatsapp/node_modules/baileys/package.json').version" 2>/dev/null | sed 's/^/Baileys /')."
  # Instagram: librería instagrapi (Python), en su propio entorno
  [ -x "$LIBS/venv/bin/python" ] || python3 -m venv "$LIBS/venv"
  if ! cmp -s "$APP/bot/instagram/requirements.txt" "$LIBS/requirements.txt"; then
    "$LIBS/venv/bin/pip" install -q --disable-pip-version-check -r "$APP/bot/instagram/requirements.txt"
    cp "$APP/bot/instagram/requirements.txt" "$LIBS/requirements.txt"
  fi
  dice "Instagram: $("$LIBS/venv/bin/python" -c 'import importlib.metadata as m; print("instagrapi", m.version("instagrapi"))')."
  chmod -R a+rX "$LIBS"
}

unidad() {  # unidad NOMBRE DESCRIPCIÓN EXTRA_SERVICE  (escribe un servicio endurecido del bot)
  cat > "/etc/systemd/system/$1.service" <<UNIT
[Unit]
Description=$2
After=network-online.target docker.service ollama.service
Wants=network-online.target
$( [ "$1" = ikorart-bot ] || printf 'After=ikorart-bot.service\n' )

[Service]
User=$USUARIO_BOT
EnvironmentFile=$ENV
$3
StateDirectory=ikorart-bot
StateDirectoryMode=0700
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes

[Install]
WantedBy=multi-user.target
UNIT
}

servicio() {
  paso "Servicios del bot"
  chmod o+rx "$APP" "$APP/bot" "$APP/bot/whatsapp" "$APP/bot/instagram"
  sudo -u "$USUARIO_BOT" test -r /var/www/ikorart/actual/.bot/datos.json || { echo "El bot no puede leer los datos de la web." >&2; exit 1; }
  unidad ikorart-bot "Ikorart: asistente nocturno (núcleo con IA)" "Environment=DATOS=/var/www/ikorart/actual/.bot/datos.json
ExecStart=/usr/bin/node $APP/bot/ikorart-bot.mjs
Restart=always
RestartSec=5
MemoryMax=300M"
  # 3 = sin vincular o sesión cerrada: no insiste hasta que se vuelva a vincular
  unidad ikorart-bot-whatsapp "Ikorart: conector de WhatsApp del asistente" "Environment=WA_SESION=$ESTADO_DIR/whatsapp
ExecStart=/usr/bin/node $APP/bot/whatsapp/whatsapp.mjs
Restart=on-failure
RestartSec=30
RestartPreventExitStatus=3
MemoryMax=400M"
  unidad ikorart-bot-instagram "Ikorart: conector de Instagram del asistente" "Environment=IG_SESION=$ESTADO_DIR/instagram.json
Environment=IG_ESTADO=$ESTADO_DIR/instagram-estado.json
Environment=PYTHONDONTWRITEBYTECODE=1
Environment=PYTHONUNBUFFERED=1
ExecStart=$LIBS/venv/bin/python $APP/bot/instagram/instagram.py
Restart=always
RestartSec=60
MemoryMax=300M"
  # cuando GitHub trae una versión nueva del bot, se reinicia solo
  cat > /etc/systemd/system/ikorart-bot-codigo.path <<UNIT
[Unit]
Description=Ikorart: reiniciar el bot cuando cambia su código

[Path]
PathChanged=$APP/bot/ikorart-bot.mjs
PathChanged=$APP/bot/whatsapp/whatsapp.mjs
PathChanged=$APP/bot/instagram/instagram.py
Unit=ikorart-bot-reinicio.service

[Install]
WantedBy=multi-user.target
UNIT
  cat > /etc/systemd/system/ikorart-bot-reinicio.service <<'UNIT'
[Unit]
Description=Ikorart: reiniciar el bot

[Service]
Type=oneshot
ExecStart=/usr/bin/systemctl try-restart ikorart-bot.service ikorart-bot-whatsapp.service ikorart-bot-instagram.service
UNIT
  systemctl daemon-reload
  systemctl enable --now ikorart-bot-codigo.path >/dev/null 2>&1
  systemctl enable ikorart-bot ikorart-bot-whatsapp ikorart-bot-instagram >/dev/null 2>&1
  systemctl restart ikorart-bot
  for _ in $(seq 15); do salud >/dev/null 2>&1 && break; sleep 1; done
  salud >/dev/null 2>&1 || { journalctl -u ikorart-bot -n 20 --no-pager; echo "El bot no arrancó." >&2; exit 1; }
  dice "Núcleo activo en 127.0.0.1:$PUERTO."
  systemctl restart ikorart-bot-whatsapp ikorart-bot-instagram
  # la versión anterior publicaba un webhook para Meta: ya no hace falta
  if [ -f /etc/nginx/snippets/ikorart-api-bot.conf ]; then
    rm -f /etc/nginx/snippets/ikorart-api-bot.conf
    nginx -t 2>/dev/null && systemctl reload nginx
    dice "Quitado el webhook de Meta de la versión anterior."
  fi
}

salud() { curl -fs -H "X-Clave: $(env_lee BOT_CLAVE "$ENV")" "http://127.0.0.1:$PUERTO/salud"; }
como_bot() { runuser -u "$USUARIO_BOT" -- env -C "$ESTADO_DIR" "$@"; }

whatsapp() {
  paso "Vincular WhatsApp"
  local numero="${1:-}"
  cat <<TXT
   AVISO: es una conexión no oficial (como WhatsApp Web). El bot va despacio y solo responde a quien
   escribe, pero WhatsApp podría limitar el número si lo detecta como robot. Úsalo bajo tu riesgo.
TXT
  systemctl stop ikorart-bot-whatsapp 2>/dev/null || true
  install -d -o "$USUARIO_BOT" -g "$USUARIO_BOT" -m 700 "$ESTADO_DIR"
  if [ -f "$ESTADO_DIR/whatsapp/creds.json" ]; then
    local r; read -r -p "   Ya hay una sesión guardada. ¿Borrarla y vincular de nuevo? (s/N): " r </dev/tty
    if [[ "$r" =~ ^[sS] ]]; then rm -rf "${ESTADO_DIR:?}/whatsapp"; else systemctl start ikorart-bot-whatsapp; dice "Sin cambios."; return; fi
  fi
  if [ -n "$numero" ]; then dice "Pidiendo código para +${numero//[^0-9]/}…"; else dice "Generando el QR (agranda la terminal si no se ve completo)…"; fi
  if como_bot WA_SESION="$ESTADO_DIR/whatsapp" node "$APP/bot/whatsapp/whatsapp.mjs" vincular "$numero"; then
    systemctl start ikorart-bot-whatsapp
    dice "WhatsApp vinculado. El bot responderá solo en el horario del panel."
  else
    echo "   No se vinculó. Repite: bash $0 whatsapp" >&2; exit 1
  fi
}

instagram() {
  paso "Vincular Instagram"
  cat <<TXT
   AVISO: es una conexión no oficial. Instagram puede pedir un código o que confirmes «Fui yo» en el
   teléfono, sobre todo la primera vez, porque el servidor está en otro país. El bot revisa los mensajes
   cada pocos minutos y solo en el horario del panel, pero úsalo bajo tu riesgo.
TXT
  install -d -o "$USUARIO_BOT" -g "$USUARIO_BOT" -m 700 "$ESTADO_DIR"
  if como_bot IG_SESION="$ESTADO_DIR/instagram.json" IG_PROXY="$(env_lee IG_PROXY "$ENV")" PYTHONDONTWRITEBYTECODE=1 \
       "$LIBS/venv/bin/python" "$APP/bot/instagram/instagram.py" vincular; then
    systemctl restart ikorart-bot-instagram
    dice "Instagram vinculado. El bot revisará los mensajes solo en el horario del panel."
  else
    echo "   No se vinculó. Repite: bash $0 instagram" >&2; exit 1
  fi
}

desvincular() {
  case "${1:-}" in
    whatsapp)  systemctl stop ikorart-bot-whatsapp; rm -rf "${ESTADO_DIR:?}/whatsapp"
               dice "Sesión de WhatsApp borrada. Quita también «Ubuntu/Chrome» en el teléfono: Ajustes → Dispositivos vinculados." ;;
    instagram) systemctl stop ikorart-bot-instagram; rm -f "$ESTADO_DIR/instagram.json" "$ESTADO_DIR/instagram-estado.json"
               systemctl start ikorart-bot-instagram
               dice "Sesión de Instagram borrada de este servidor." ;;
    *) echo "Uso: bash $0 desvincular whatsapp|instagram" >&2; exit 2 ;;
  esac
}

proxy_instagram() {
  echo "   Un proxy residencial o móvil de Venezuela hace que Instagram vea la conexión como de un teléfono local."
  echo "   Formato: http://usuario:clave@host:puerto   (Enter vacío = quitar el proxy)"
  local p; read -r -s -p "   Proxy: " p </dev/tty; echo
  if [ -n "$p" ]; then env_pon IG_PROXY "$p" "$ENV"; dice "Proxy guardado."; else sed -i '/^IG_PROXY=/d' "$ENV"; dice "Sin proxy."; fi
  systemctl try-restart ikorart-bot-instagram
}

probar() {
  local texto="${1:-Hola, ¿cuánto cuesta un ramo de girasoles y hacen delivery a Mañongo?}"
  echo "   Cliente: $texto"
  echo "   (pensando… la primera vez puede tardar unos minutos: la IA lee todo el catálogo)"
  T="$texto" K="$(env_lee BOT_CLAVE "$ENV")" python3 - "$PUERTO" <<'PY'
import json, os, sys, urllib.request, urllib.error
b = json.dumps({"texto": os.environ["T"], "canal": "whatsapp"}).encode()
h = {"Content-Type": "application/json", "X-Clave": os.environ["K"]}
try:
    r = json.load(urllib.request.urlopen(urllib.request.Request(f"http://127.0.0.1:{sys.argv[1]}/probar", b, h), timeout=700))
except urllib.error.HTTPError as e:
    try: msg = json.load(e).get("error")
    except Exception: msg = None
    print(f"   El bot no pudo responder: {msg or e}")
    print("   Revisa: bash bot-vps.sh registro")
    sys.exit(1)
print(f"   Bot ({r.get('segundos')} s): {r.get('respuesta') or r}")
PY
}

estado() {
  local u
  for u in ikorart-bot ikorart-bot-whatsapp ikorart-bot-instagram; do printf '== %-24s %s\n' "$u" "$(systemctl is-active "$u" || true)"; done
  salud | python3 -m json.tool 2>/dev/null | sed 's/^/   /' || echo "   el núcleo no responde"
  echo "== IA";     systemctl is-active ollama || true; ollama ps 2>/dev/null | sed 's/^/   /'
  echo "== Memoria"; free -h | sed 's/^/   /'
}

orden="${1:-}"
case "$orden" in
  "")
    actualizar_repo; swap; ollama_instalar
    configuracion; modelo_bajar "$(env_lee MODELO "$ENV")"
    base_de_datos; conectores_instalar; servicio
    paso "Prueba"; probar || dice "AVISO: la prueba falló (arriba el motivo); lo demás quedó instalado."
    paso "Siguiente paso"
    [ -f "$ESTADO_DIR/whatsapp/creds.json" ] || dice "Vincular WhatsApp:  bash $0 whatsapp"
    [ -f "$ESTADO_DIR/instagram.json" ] || dice "Vincular Instagram: bash $0 instagram"
    dice "Encender, horario y lo que sabe el bot: panel → Asistente." ;;
  whatsapp)        whatsapp "${2:-}" ;;
  instagram)       instagram ;;
  desvincular)     desvincular "${2:-}" ;;
  proxy-instagram) proxy_instagram ;;
  probar)          shift; probar "$*" ;;
  estado)          estado ;;
  registro)        journalctl -u ikorart-bot -u ikorart-bot-whatsapp -u ikorart-bot-instagram -n 80 --no-pager ;;
  modelo)          [ -n "${2:-}" ] || { echo "Falta el nombre: bash $0 modelo qwen3:1.7b" >&2; exit 2; }
                   ollama_instalar; modelo_bajar "$2"; env_pon MODELO "$2" "$ENV"; systemctl restart ikorart-bot; dice "Modelo cambiado a $2." ;;
  *) echo "Orden desconocida: $orden. Las opciones están al principio de $0" >&2; exit 2 ;;
esac
