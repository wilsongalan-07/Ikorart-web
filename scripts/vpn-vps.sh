#!/usr/bin/env bash
# Ikorart · VPN propia (WireGuard) en el VPS
#
# Con la VPN activa, todo el tráfico del dispositivo sale por este servidor (tu IP pasa a ser la del VPS)
# y puedes entrar por SSH a 10.66.66.1. Cada dispositivo tiene su propio perfil (una clave, no una
# contraseña): el script lo crea y lo muestra como código QR para la app WireGuard.
#
# Uso (como root):
#   bash vpn-vps.sh                  instala la VPN (si falta) y crea el primer perfil «ipad»
#   bash vpn-vps.sh agregar NOMBRE   crea un perfil nuevo (ej. iphone, laptop) y muestra su QR
#   bash vpn-vps.sh qr NOMBRE        vuelve a mostrar el QR de un perfil
#   bash vpn-vps.sh quitar NOMBRE    borra un perfil (ese dispositivo ya no puede conectarse)
#   bash vpn-vps.sh lista            perfiles y última conexión
#   bash vpn-vps.sh ssh-solo-vpn     cierra el SSH público: solo se entra por la VPN (pide estar conectado por la VPN)
#   bash vpn-vps.sh ssh-abierto      vuelve a abrir el SSH público
#
# Las claves quedan en /etc/wireguard (solo root). Nada se escribe en el repo ni en registros.

set -Eeuo pipefail
trap 'echo "ERROR en la línea $LINENO. Revisa el mensaje de arriba." >&2' ERR
[ "$(id -u)" -eq 0 ] || { echo "Ejecútalo como root." >&2; exit 1; }

WG=/etc/wireguard
CONF=$WG/wg0.conf
CLIENTES=$WG/clientes
RED=10.66.66                 # la VPN usa 10.66.66.0/24; el servidor es 10.66.66.1
PUERTO=51820
DNS="1.1.1.1, 9.9.9.9"
umask 077

dice() { printf '   %s\n' "$*"; }
nombre_valido() { [[ "$1" =~ ^[a-z0-9][a-z0-9-]{0,19}$ ]] || { echo "Nombre no válido: usa minúsculas, números o guiones (ej. iphone, laptop-casa)." >&2; exit 1; }; }
ip_publica() { ip -4 route get 1.1.1.1 | awk '{for (i=1;i<=NF;i++) if ($i=="src") print $(i+1)}'; }
interfaz_salida() { ip -4 route get 1.1.1.1 | awk '{for (i=1;i<=NF;i++) if ($i=="dev") print $(i+1)}'; }

instalar() {
  echo "== Instalando la VPN (WireGuard)"
  if ! command -v wg >/dev/null || ! command -v qrencode >/dev/null; then
    apt-get update -qq
    DEBIAN_FRONTEND=noninteractive apt-get install -y -qq wireguard wireguard-tools qrencode >/dev/null
  fi
  mkdir -p "$CLIENTES"; chmod 700 "$WG" "$CLIENTES"
  [ -f "$WG/servidor.key" ] || wg genkey > "$WG/servidor.key"
  wg pubkey < "$WG/servidor.key" > "$WG/servidor.pub"

  # el servidor reenvía el tráfico de la VPN a internet
  printf 'net.ipv4.ip_forward = 1\n' > /etc/sysctl.d/99-ikorart-vpn.conf
  sysctl -q -p /etc/sysctl.d/99-ikorart-vpn.conf

  local dev; dev="$(interfaz_salida)"
  if [ ! -f "$CONF" ]; then
    {
      echo "# Ikorart VPN (escrito por vpn-vps.sh). Los perfiles se agregan con: vpn-vps.sh agregar NOMBRE"
      echo "[Interface]"
      echo "Address = $RED.1/24"
      echo "ListenPort = $PUERTO"
      echo "PrivateKey = $(cat "$WG/servidor.key")"
      # salida a internet con la IP del servidor; reglas al principio para que Docker no las bloquee
      echo "PostUp = iptables -t nat -A POSTROUTING -s $RED.0/24 -o $dev -j MASQUERADE; iptables -I FORWARD 1 -i wg0 -j ACCEPT; iptables -I FORWARD 1 -o wg0 -m conntrack --ctstate RELATED,ESTABLISHED -j ACCEPT"
      echo "PostDown = iptables -t nat -D POSTROUTING -s $RED.0/24 -o $dev -j MASQUERADE; iptables -D FORWARD -i wg0 -j ACCEPT; iptables -D FORWARD -o wg0 -m conntrack --ctstate RELATED,ESTABLISHED -j ACCEPT"
    } > "$CONF"
  fi
  chmod 600 "$CONF"

  # firewall: el puerto de la VPN, y SSH también desde dentro de la VPN
  ufw allow "$PUERTO/udp" comment 'WireGuard VPN' >/dev/null
  ufw allow in on wg0 to any port 22 proto tcp comment 'SSH por la VPN' >/dev/null

  systemctl enable --now wg-quick@wg0 >/dev/null 2>&1 || systemctl restart wg-quick@wg0
  wg show wg0 >/dev/null
  dice "VPN activa en $(ip_publica):$PUERTO/udp · servidor dentro de la VPN: $RED.1"
}

aplicar() { wg syncconf wg0 <(wg-quick strip "$CONF"); }

mostrar_qr() {
  local n="$1" f="$CLIENTES/$1.conf"
  [ -f "$f" ] || { echo "No existe el perfil «$n». Mira: bash $0 lista" >&2; exit 1; }
  echo
  echo "   Perfil «$n»: abre la app WireGuard → + → «Crear desde código QR» y escanea:"
  echo
  qrencode -t ansiutf8 < "$f"
  echo
  dice "Si no puedes escanear, el archivo está en $f (no lo compartas: es la llave de la VPN)."
}

agregar() {
  local n="$1"; nombre_valido "$n"
  [ -f "$CONF" ] || instalar
  [ -f "$CLIENTES/$n.conf" ] && { dice "El perfil «$n» ya existe."; mostrar_qr "$n"; return; }
  # siguiente dirección libre (de .2 a .254)
  local usado ip=""
  usado="$(grep -ho "$RED\.[0-9]*" "$CONF" | cut -d. -f4 | sort -n)"
  for i in $(seq 2 254); do grep -qx "$i" <<<"$usado" || { ip="$RED.$i"; break; }; done
  [ -n "$ip" ] || { echo "No quedan direcciones libres en la VPN." >&2; exit 1; }
  local priv pub psk
  priv="$(wg genkey)"; pub="$(wg pubkey <<<"$priv")"; psk="$(wg genpsk)"
  {
    echo
    echo "# perfil: $n"
    echo "[Peer]"
    echo "PublicKey = $pub"
    echo "PresharedKey = $psk"
    echo "AllowedIPs = $ip/32"
  } >> "$CONF"
  {
    echo "[Interface]"
    echo "PrivateKey = $priv"
    echo "Address = $ip/32"
    echo "DNS = $DNS"
    echo
    echo "[Peer]"
    echo "PublicKey = $(cat "$WG/servidor.pub")"
    echo "PresharedKey = $psk"
    echo "Endpoint = $(ip_publica):$PUERTO"
    # todo el tráfico por la VPN (también IPv6, para que no se escape por fuera)
    echo "AllowedIPs = 0.0.0.0/0, ::/0"
    echo "PersistentKeepalive = 25"
  } > "$CLIENTES/$n.conf"
  chmod 600 "$CLIENTES/$n.conf"
  aplicar
  dice "Perfil «$n» creado con la dirección $ip."
  mostrar_qr "$n"
}

quitar() {
  local n="$1"; nombre_valido "$n"
  [ -f "$CLIENTES/$n.conf" ] || { echo "No existe el perfil «$n»." >&2; exit 1; }
  local pub; pub="$(sed -n 's/^PrivateKey = //p' "$CLIENTES/$n.conf" | wg pubkey)"
  # borra el bloque [Peer] de ese perfil (desde «# perfil: n» hasta la línea en blanco siguiente)
  N="$n" python3 - "$CONF" <<'PY'
import os, sys
p = sys.argv[1]; n = os.environ['N']
bloques = open(p).read().split('\n\n')
bloques = [b for b in bloques if not b.strip().startswith(f'# perfil: {n}\n')]
open(p, 'w').write('\n\n'.join(bloques).rstrip('\n') + '\n')
PY
  wg set wg0 peer "$pub" remove 2>/dev/null || true
  rm -f "$CLIENTES/$n.conf"
  aplicar
  dice "Perfil «$n» borrado: ese dispositivo ya no puede conectarse."
}

lista() {
  [ -f "$CONF" ] || { dice "La VPN aún no está instalada."; return; }
  echo "== Perfiles de la VPN"
  local f n ip pub ultimo
  for f in "$CLIENTES"/*.conf; do
    [ -e "$f" ] || { dice "(ninguno)"; break; }
    n="$(basename "$f" .conf)"
    ip="$(sed -n 's/^Address = //p' "$f")"
    pub="$(sed -n 's/^PrivateKey = //p' "$f" | wg pubkey)"
    ultimo="$(wg show wg0 latest-handshakes | awk -v k="$pub" '$1==k {print $2}')"
    if [ -n "$ultimo" ] && [ "$ultimo" != 0 ]; then ultimo="última conexión: $(date -d "@$ultimo" '+%Y-%m-%d %H:%M')"; else ultimo="nunca conectado"; fi
    dice "$n · $ip · $ultimo"
  done
}

ssh_solo_vpn() {
  local desde="${SSH_CLIENT%% *}"
  if [[ "$desde" != "$RED".* ]]; then
    echo "Por seguridad, esto solo se hace estando conectado POR LA VPN (ahora entras desde ${desde:-?})." >&2
    echo "Activa la VPN en el iPad, entra por SSH a $RED.1 y vuelve a ejecutar: bash $0 ssh-solo-vpn" >&2
    exit 1
  fi
  ufw allow in on wg0 to any port 22 proto tcp comment 'SSH por la VPN' >/dev/null
  ufw --force delete allow 22/tcp >/dev/null 2>&1 || true
  ufw --force delete allow OpenSSH >/dev/null 2>&1 || true
  ufw --force delete allow 22 >/dev/null 2>&1 || true
  mkdir -p /etc/ikorart; touch /etc/ikorart/ssh-solo-vpn   # setup.sh lo respeta y no reabre el 22
  dice "SSH público cerrado: ahora solo se entra con la VPN activa, a $RED.1."
  dice "Si algún día pierdes la VPN: consola VNC del panel de Contabo → bash $0 ssh-abierto"
}

ssh_abierto() {
  rm -f /etc/ikorart/ssh-solo-vpn
  ufw allow 22/tcp comment 'SSH' >/dev/null
  dice "SSH público abierto otra vez (con clave, como antes)."
}

orden="${1:-}"
case "$orden" in
  "")            instalar; if compgen -G "$CLIENTES/*.conf" >/dev/null; then lista; else agregar ipad; fi ;;
  agregar)       [ -n "${2:-}" ] || { echo "Falta el nombre: bash $0 agregar iphone" >&2; exit 2; }; agregar "$2" ;;
  qr)            [ -n "${2:-}" ] || { echo "Falta el nombre: bash $0 qr ipad" >&2; exit 2; }; mostrar_qr "$2" ;;
  quitar)        [ -n "${2:-}" ] || { echo "Falta el nombre." >&2; exit 2; }; quitar "$2" ;;
  lista)         lista ;;
  ssh-solo-vpn)  ssh_solo_vpn ;;
  ssh-abierto)   ssh_abierto ;;
  *) echo "Orden desconocida: $orden (usa agregar, qr, quitar, lista, ssh-solo-vpn o ssh-abierto)" >&2; exit 2 ;;
esac
