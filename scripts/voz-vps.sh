#!/usr/bin/env bash
# Ikorart · escuchar las notas de voz de WhatsApp (gratis, en el propio servidor)
#
# Instala whisper.cpp (licencia MIT, sin servicios de pago) con el modelo «base» en español, cuantizado (q5_1,
# unos 57 MB): es el más rápido de la familia Whisper y el que menos memoria usa, con casi la misma precisión
# que el modelo completo. El audio nunca sale del servidor.
#
# Qué hace:
#   · Instala ffmpeg (convierte el audio de WhatsApp) y las herramientas para compilar.
#   · Compila whisper.cpp en /opt/whisper.cpp (con 2 hilos, para no saturar un VPS pequeño).
#   · Descarga el modelo base en español en /opt/whisper.cpp/models.
#   · Pone las variables VOZ_* en /etc/ikorart/bot.env y reinicia el conector de WhatsApp.
#   · Hace una prueba con un audio de silencio.
#
# Uso (como root), una sola vez:
#   bash voz-vps.sh               instala o actualiza la transcripción de voz
#   bash voz-vps.sh quitar        la apaga (VOZ=0) sin borrar nada
#
# Después, las notas de voz se escuchan solas: si tardan, el bot avisa «estoy escuchando tu nota».

set -Eeuo pipefail
trap 'echo "ERROR en la línea $LINENO. Revisa el mensaje de arriba." >&2' ERR
[ "$(id -u)" -eq 0 ] || { echo "Ejecútalo como root." >&2; exit 1; }

ENV=/etc/ikorart/bot.env
USUARIO_BOT=ikorart-bot
ESTADO_DIR=/var/lib/ikorart-bot
WHISPER=/opt/whisper.cpp
MODELO_URL=https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base-q5_1.bin
MODELO="$WHISPER/models/ggml-base-q5_1.bin"

paso() { printf '\n== %s\n' "$1"; }
dice() { printf '   %s\n' "$1"; }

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

if [ "${1:-}" = "quitar" ]; then
  env_pon VOZ 0 "$ENV"
  systemctl try-restart ikorart-bot-whatsapp.service || true
  dice "Notas de voz apagadas. Para volver a encenderlas: bash $0"
  exit 0
fi

paso "Paquetes"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq ffmpeg git build-essential cmake curl ca-certificates >/dev/null
dice "ffmpeg: $(ffmpeg -version | head -1 | cut -d' ' -f1-3)"

paso "whisper.cpp"
if [ -d "$WHISPER/.git" ]; then
  git -C "$WHISPER" pull --ff-only -q
else
  git clone --depth 1 -q https://github.com/ggml-org/whisper.cpp.git "$WHISPER"
fi
cmake -S "$WHISPER" -B "$WHISPER/build" -DCMAKE_BUILD_TYPE=Release -DWHISPER_BUILD_TESTS=OFF >/dev/null
cmake --build "$WHISPER/build" --config Release -j 2 --target whisper-cli >/dev/null
[ -x "$WHISPER/build/bin/whisper-cli" ] || { echo "No se compiló whisper-cli." >&2; exit 1; }
dice "Compilado: $WHISPER/build/bin/whisper-cli"

paso "Modelo base en español (q5_1, ~57 MB)"
mkdir -p "$WHISPER/models"
if [ ! -s "$MODELO" ] || [ "$(stat -c %s "$MODELO")" -lt 40000000 ]; then
  curl -fL --retry 3 -o "$MODELO.tmp" "$MODELO_URL"
  [ "$(stat -c %s "$MODELO.tmp")" -gt 40000000 ] || { echo "El modelo descargado está incompleto." >&2; exit 1; }
  mv "$MODELO.tmp" "$MODELO"
fi
chmod -R o+rX "$WHISPER"
dice "Modelo: $MODELO"

paso "Configuración del bot"
install -d -o "$USUARIO_BOT" -g "$USUARIO_BOT" -m 700 "$ESTADO_DIR"
install -d -o "$USUARIO_BOT" -g "$USUARIO_BOT" -m 700 "$ESTADO_DIR/voz"
env_pon VOZ 1 "$ENV"
env_pon VOZ_BIN "$WHISPER/build/bin/whisper-cli" "$ENV"
env_pon VOZ_MODELO "$MODELO" "$ENV"
env_pon VOZ_HILOS 2 "$ENV"
env_pon VOZ_DIR "$ESTADO_DIR/voz" "$ENV"
dice "Variables VOZ_* guardadas en $ENV (sin valores secretos)."

paso "Prueba"
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
ffmpeg -hide_banner -loglevel error -f lavfi -i "anullsrc=r=48000:cl=mono" -t 2 -c:a libopus "$TMP/silencio.ogg"
ffmpeg -hide_banner -loglevel error -i "$TMP/silencio.ogg" -ac 1 -ar 16000 "$TMP/silencio.wav"
if "$WHISPER/build/bin/whisper-cli" -m "$MODELO" -f "$TMP/silencio.wav" -l es -t 2 -nt -np >/dev/null 2>&1; then
  dice "El motor responde (un silencio no produce texto, eso es correcto)."
else
  echo "El motor no pudo leer el audio de prueba. El bot seguirá pasando las notas al equipo." >&2
  exit 1
fi

paso "Reinicio del conector de WhatsApp"
# la memoria del conector sube cuando hay voz: lo dejamos explicado si el servicio no estaba escrito todavía
if [ -f /etc/systemd/system/ikorart-bot-whatsapp.service ] && ! grep -q 'MemoryMax=700M' /etc/systemd/system/ikorart-bot-whatsapp.service; then
  sed -i 's/^MemoryMax=400M$/MemoryMax=700M/' /etc/systemd/system/ikorart-bot-whatsapp.service
  systemctl daemon-reload
  dice "Memoria del conector: 700 MB (antes 400 MB)."
fi
systemctl try-restart ikorart-bot-whatsapp.service || true
dice "Listo. Las notas de voz se transcriben solas; si tardan, el bot avisa que las está escuchando."
dice "Para probarlo: pide a alguien que te mande una nota de voz por WhatsApp y mira el registro:"
dice "  journalctl -u ikorart-bot-whatsapp -n 30 --no-pager"
