#!/usr/bin/env bash
# Ikorart · publica la web en el VPS.
#
#   git (rama RAMA) → npm ci (solo si cambió package-lock.json) → npm run build
#   → copia dist/ a una carpeta nueva en RELEASES → cambia el enlace WEB de golpe (sin cortes).
#
# Lo instala setup.sh como /usr/local/bin/ikorart-deploy (de root, el usuario ikorart no puede cambiarlo)
# y lo ejecuta el usuario «ikorart». GitHub Actions entra por SSH con una clave que SOLO puede correr este script.
#
# Órdenes (por argumento o, por SSH, como comando):
#   publicar   (por defecto) publica lo último de la rama
#   volver     vuelve a la versión anterior publicada
#   estado     muestra qué versión está publicada y cuáles hay guardadas
set -Eeuo pipefail

APP="${APP:-/opt/ikorart}"
RAMA="${RAMA:-main}"
RELEASES="${RELEASES:-/var/www/ikorart-releases}"
WEB="${WEB:-/var/www/ikorart/actual}"   # enlace a la versión publicada; su carpeta es del usuario ikorart
GUARDAR="${GUARDAR:-5}"
LOCK="${LOCK:-/tmp/ikorart-deploy.lock}"

# la configuración del servidor manda (la escribe setup.sh); solo se leen las variables conocidas
if [ -r /etc/ikorart/deploy.env ]; then
  while IFS='=' read -r k v; do
    case "$k" in RAMA|GUARDAR) printf -v "$k" '%s' "$v" ;; esac
  done < /etc/ikorart/deploy.env
fi

# datos públicos para construir la web (los escribe supabase-vps.sh): solo estas dos variables
if [ -r /etc/ikorart/web.env ]; then
  while IFS='=' read -r k v; do
    case "$k" in VITE_SUPABASE_URL|VITE_SUPABASE_ANON) export "$k=$v" ;; esac
  done < /etc/ikorart/web.env
fi

orden="${1:-${SSH_ORIGINAL_COMMAND:-publicar}}"
dice() { printf '[%s] %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*"; }

# huella de web.env: si cambia la clave o la URL, hay que reconstruir
huella_env() { { cat /etc/ikorart/web.env 2>/dev/null || true; } | sha256sum | cut -c1-8; }
versiones() { find "$RELEASES" -mindepth 1 -maxdepth 1 -type d -printf '%f\n' 2>/dev/null | sort -r; }
actual() { basename "$(readlink -f "$WEB" 2>/dev/null)" 2>/dev/null || true; }

cambiar_a() {
  local dest="$1"
  [ -f "$dest/index.html" ] || { dice "ERROR: $dest no tiene index.html; no se cambia nada."; exit 1; }
  ln -sfn "$dest" "$WEB.nuevo"
  mv -Tf "$WEB.nuevo" "$WEB"
}

case "$orden" in
  estado)
    echo "Publicada: $(actual)"
    echo "Guardadas:"; versiones | sed 's/^/  /'
    exit 0 ;;
  volver)
    exec 9>"$LOCK"; flock -n 9 || { dice "Hay otra publicación en curso."; exit 1; }
    cur="$(actual)"
    prev="$(versiones | grep -vx "$cur" | head -n 1 || true)"
    [ -n "$prev" ] || { dice "No hay una versión anterior guardada."; exit 1; }
    cambiar_a "$RELEASES/$prev"
    dice "Listo: volvimos a $prev (antes estaba $cur)."
    exit 0 ;;
  publicar) ;;
  revisar)
    # lo usa el temporizador cada pocos minutos: publica solo si main o web.env cambiaron
    exec 9>"$LOCK"; flock -n 9 || exit 0
    git -C "$APP" fetch --quiet --prune origin "$RAMA"
    quiero="$(git -C "$APP" rev-parse --short "origin/$RAMA")-$(huella_env)"
    [ "$quiero" = "$(cat "$RELEASES/.firma" 2>/dev/null)" ] && exit 0
    flock -u 9; exec 9>&-
    dice "Hay cambios en $RAMA: publicando."
    ;;
  *) echo "Orden desconocida: $orden (usa publicar, volver, estado o revisar)"; exit 2 ;;
esac

exec 9>"$LOCK"; flock -n 9 || { dice "Hay otra publicación en curso."; exit 1; }

cd "$APP"
dice "Bajando la rama $RAMA…"
git fetch --quiet --prune origin "$RAMA"
git checkout --quiet -B "$RAMA" "origin/$RAMA"
git reset --quiet --hard "origin/$RAMA"
git clean -fdq -e node_modules
ver="$(git rev-parse --short HEAD)"

marca="node_modules/.ikorart-lock"
if [ ! -d node_modules ] || ! cmp -s package-lock.json "$marca"; then
  dice "Instalando dependencias (npm ci)…"
  npm ci --no-audit --no-fund --loglevel=error
  cp package-lock.json "$marca"
fi

dice "Construyendo $ver…"
npm run build --silent

mkdir -p "$RELEASES"
dest="$RELEASES/$(date +%Y%m%d-%H%M%S)-$ver"
mkdir "$dest"
cp -a dist/. "$dest/"
chmod -R a+rX "$dest"
cambiar_a "$dest"
printf '%s-%s\n' "$ver" "$(huella_env)" > "$RELEASES/.firma"
dice "Publicada la versión $ver."

# se guardan las últimas GUARDAR versiones para poder volver atrás
versiones | tail -n +"$((GUARDAR + 1))" | while read -r v; do
  [ "$RELEASES/$v" = "$(readlink -f "$WEB")" ] || rm -rf -- "${RELEASES:?}/$v"
done
