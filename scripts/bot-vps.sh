#!/usr/bin/env bash
# Ikorart · asistente de WhatsApp e Instagram (menú, catálogo, comandas; sin IA)
#
# Instala en el VPS:
#   · Las tablas del bot en la base de datos (supabase/bot.sql).
#   · El núcleo del bot (bot/ikorart-bot.mjs + bot/respuestas.mjs): responde con los datos exactos de la
#     web (catálogo, precios, delivery, pagos, preguntas frecuentes) y la tasa euro del BCV del día.
#   · Dos conectores, cada uno como servicio:
#       WhatsApp  (bot/whatsapp)  se vincula escaneando un QR, como WhatsApp Web.
#       Instagram (bot/instagram) se vincula con usuario y contraseña (la contraseña no se guarda).
#     Ninguno usa la API de Meta. Son conexiones NO oficiales: van despacio a propósito para parecer una
#     persona, pero WhatsApp o Instagram podrían pedir verificación o limitar la cuenta.
#
# Uso (como root):
#   bash bot-vps.sh                    instala o actualiza todo (y quita la IA de versiones anteriores)
#   bash bot-vps.sh whatsapp           vincula WhatsApp con un QR (en esta terminal)
#   bash bot-vps.sh whatsapp 58412…    vincula WhatsApp con un código de 8 letras en vez de QR
#   bash bot-vps.sh instagram          vincula Instagram (usuario, contraseña y código si lo pide)
#   bash bot-vps.sh desvincular RED    cierra la sesión de whatsapp o instagram en este servidor
#   bash bot-vps.sh proxy-instagram    pone (o quita) un proxy para Instagram
#   bash bot-vps.sh probar "hola" "1"  le escribe al bot sin pasar por las redes (cada texto, un mensaje)
#   bash bot-vps.sh grupo              grupo de WhatsApp donde llegan comandas, pagos y pedidos (pega el enlace)
#   bash bot-vps.sh estado             cómo está el bot, los conectores, la tasa y la memoria
#   bash bot-vps.sh registro           últimas líneas del registro
#   bash bot-vps.sh quitar-swap        quita la memoria de reserva que se creó para la IA (opcional)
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

quitar_ia() {
  paso "Quitar la IA (Ollama y sus modelos)"
  if ! command -v ollama >/dev/null && [ ! -d /usr/share/ollama ] && [ ! -f /etc/systemd/system/ollama.service ]; then
    dice "No hay IA instalada."; return
  fi
  systemctl disable --now ollama >/dev/null 2>&1 || true
  rm -f /etc/systemd/system/ollama.service
  rm -rf /etc/systemd/system/ollama.service.d
  systemctl daemon-reload || true
  rm -f /usr/local/bin/ollama /usr/bin/ollama
  rm -rf /usr/local/lib/ollama /usr/lib/ollama /usr/share/ollama /root/.ollama
  if id ollama >/dev/null 2>&1; then userdel ollama 2>/dev/null || true; fi
  if getent group ollama >/dev/null; then groupdel ollama 2>/dev/null || true; fi
  if [ -f "$ENV" ]; then sed -i '/^MODELO=/d' "$ENV"; fi
  dice "Ollama, sus modelos y su servicio quedaron borrados. Espacio libre en disco: $(df -h / | awk 'NR==2{print $4}')."
}

quitar_swap() {
  paso "Quitar la memoria de reserva (swap)"
  if ! grep -q '^/swapfile ' /etc/fstab && [ ! -f /swapfile ]; then dice "No hay /swapfile."; return; fi
  swapoff /swapfile 2>/dev/null || true
  sed -i '\#^/swapfile #d' /etc/fstab
  rm -f /swapfile /etc/sysctl.d/99-ikorart-swap.conf
  dice "Swap quitado."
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
After=network-online.target docker.service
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
  unidad ikorart-bot "Ikorart: asistente (núcleo: menú, catálogo y comandas)" "Environment=DATOS=/var/www/ikorart/actual/.bot/datos.json
ExecStart=/usr/bin/node $APP/bot/ikorart-bot.mjs
Restart=always
RestartSec=5
MemoryMax=300M"
  # con la voz (whisper.cpp, scripts/voz-vps.sh) el conector necesita más memoria mientras transcribe una nota
  WA_MEM=400M; [ -x /opt/whisper.cpp/build/bin/whisper-cli ] && WA_MEM=700M
  # 3 = sin vincular o sesión cerrada: no insiste hasta que se vuelva a vincular
  unidad ikorart-bot-whatsapp "Ikorart: conector de WhatsApp del asistente" "Environment=WA_SESION=$ESTADO_DIR/whatsapp
ExecStart=/usr/bin/node $APP/bot/whatsapp/whatsapp.mjs
Restart=on-failure
RestartSec=30
RestartPreventExitStatus=3
MemoryMax=$WA_MEM"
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
PathChanged=$APP/bot/respuestas.mjs
PathChanged=$APP/bot/consultas.mjs
PathChanged=$APP/bot/voz.mjs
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

probar() {  # cada argumento es un mensaje del cliente; la charla sigue de uno a otro (no se guarda nada)
  [ $# -gt 0 ] || set -- "Hola, ¿cuánto cuesta un ramo de girasoles y hacen delivery a Mañongo?"
  K="$(env_lee BOT_CLAVE "$ENV")" python3 - "$PUERTO" "$@" <<'PY'
import json, os, sys, urllib.request, urllib.error
h = {"Content-Type": "application/json", "X-Clave": os.environ["K"]}
estado = {}
for texto in sys.argv[2:]:
    print(f"\n   Cliente: {texto}")
    b = json.dumps({"texto": texto, "canal": "whatsapp", "estado": estado}).encode()
    try:
        r = json.load(urllib.request.urlopen(urllib.request.Request(f"http://127.0.0.1:{sys.argv[1]}/probar", b, h), timeout=60))
    except urllib.error.HTTPError as e:
        try: msg = json.load(e).get("error")
        except Exception: msg = None
        print(f"   El bot no pudo responder: {msg or e}")
        print("   Revisa: bash bot-vps.sh registro")
        sys.exit(1)
    estado = r.get("estado") or {}
    extra = [f"foto del ramo {r['foto']}" if r.get("foto") else "", "tarjeta «Ver catálogo»" if r.get("enlace") else "",
             f"pasa a una persona: {r['atencion']}" if r.get("atencion") else ""]
    print(f"   Bot ({r.get('segundos')} s):")
    print("\n".join("     " + l for l in (r.get("respuesta") or "(no responde)").split("\n")))
    if any(extra): print("     [" + " · ".join(x for x in extra if x) + "]")
PY
}

grupo() {
  paso "Grupo de registro de WhatsApp"
  dice "Pega el enlace de invitación del grupo (WhatsApp → el grupo → Invitar con enlace → Copiar)."
  dice "También sirve el nombre exacto del grupo. Vacío = los avisos van al chat «Tú»."
  local v; read -r -p "   Enlace o nombre: " v
  v=$(printf '%s' "$v" | tr -d '\r' | sed 's/^ *//; s/ *$//')
  env_pon WA_GRUPO_REGISTRO "$v" "$ENV"
  systemctl restart ikorart-bot-whatsapp
  dice "Guardado. Buscando el grupo (unos 20 segundos)…"
  sleep 20
  journalctl -u ikorart-bot-whatsapp --since "-40s" --no-pager -o cat | grep -iE 'grupo|avisos|conectado' | sed 's/^/   /' || true
}

estado() {
  local u
  for u in ikorart-bot ikorart-bot-whatsapp ikorart-bot-instagram; do printf '== %-24s %s\n' "$u" "$(systemctl is-active "$u" || true)"; done
  salud | python3 -m json.tool 2>/dev/null | sed 's/^/   /' || echo "   el núcleo no responde"
  echo "== Memoria"; free -h | sed 's/^/   /'
}

orden="${1:-}"
case "$orden" in
  "")
    actualizar_repo; quitar_ia
    configuracion; base_de_datos; conectores_instalar; servicio
    paso "Prueba"; probar || dice "AVISO: la prueba falló (arriba el motivo); lo demás quedó instalado."
    paso "Siguiente paso"
    [ -f "$ESTADO_DIR/whatsapp/creds.json" ] || dice "Vincular WhatsApp:  bash $0 whatsapp"
    [ -f "$ESTADO_DIR/instagram.json" ] || dice "Vincular Instagram: bash $0 instagram"
    dice "Encender, horario y lo que sabe el bot: panel → Asistente." ;;
  whatsapp)        whatsapp "${2:-}" ;;
  instagram)       instagram ;;
  desvincular)     desvincular "${2:-}" ;;
  proxy-instagram) proxy_instagram ;;
  probar)          shift; probar "$@" ;;
  grupo)           grupo ;;
  estado)          estado ;;
  registro)        journalctl -u ikorart-bot -u ikorart-bot-whatsapp -u ikorart-bot-instagram -n 80 --no-pager ;;
  quitar-ia)       quitar_ia ;;
  quitar-swap)     quitar_swap ;;
  *) echo "Orden desconocida: $orden. Las opciones están al principio de $0" >&2; exit 2 ;;
esac
