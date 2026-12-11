#!/usr/bin/env bash
# Ikorart · VPN propia en el VPS
#
# Tres formas de conectarse; con cualquiera, todo sale a internet por este servidor (tu IP pasa a ser la del VPS):
#   · VPN de Ajustes (iPhone, iPad, Android, Mac): tipo IKEv2, con servidor, usuario y contraseña.
#   · HTTP Injector y apps de túnel SSH: IP, puerto 22, usuario y contraseña. Es una cuenta solo de
#     túnel: no abre terminal ni puede ver la base de datos ni los servicios internos del servidor.
#   · WireGuard (app): perfil por código QR.
# El mismo usuario y contraseña sirve para IKEv2 y para el túnel SSH, en varios equipos a la vez.
#
# Uso (como root):
#   bash vpn-vps.sh                        instala todo y, si aún no hay usuarios, crea el primero
#   bash vpn-vps.sh usuario NOMBRE         crea un usuario (o le pone contraseña nueva) y la muestra
#   bash vpn-vps.sh quitar-usuario NOMBRE  borra un usuario
#   bash vpn-vps.sh usuarios               lista de usuarios y conexiones
#   bash vpn-vps.sh datos                  cómo se configura cada app (sin contraseñas)
#   bash vpn-vps.sh agregar NOMBRE         perfil WireGuard nuevo (muestra el QR)
#   bash vpn-vps.sh qr NOMBRE              vuelve a mostrar el QR de un perfil WireGuard
#   bash vpn-vps.sh quitar NOMBRE          borra un perfil WireGuard
#   bash vpn-vps.sh lista                  perfiles WireGuard
#   bash vpn-vps.sh ssh-solo-vpn           root (tu clave de Termius) solo entra con la VPN activa
#   bash vpn-vps.sh ssh-abierto            deshace lo anterior
#
# Las contraseñas solo se muestran en tu pantalla al crearlas. Se guardan en archivos que solo lee root;
# nada va al repo ni a los registros.

set -Eeuo pipefail
trap 'echo "ERROR en la línea $LINENO. Revisa el mensaje de arriba." >&2' ERR
[ "$(id -u)" -eq 0 ] || { echo "Ejecútalo como root." >&2; exit 1; }
umask 077

DOMINIO=ikorart.com
USUARIOS=/etc/ikorart/vpn-usuarios      # nombre<TAB>contraseña (solo root)
GRUPO=ikorart-tunel                      # cuentas SSH solo de túnel
POOL_IKE=10.77.77                        # IKEv2: 10.77.77.0/24
WG=/etc/wireguard; CONF=$WG/wg0.conf; CLIENTES=$WG/clientes
RED=10.66.66; PUERTO=51820               # WireGuard: 10.66.66.0/24, el servidor es 10.66.66.1
DNS="1.1.1.1, 9.9.9.9"
SSHD_D=${SSHD_D:-/etc/ssh/sshd_config.d}

dice() { printf '   %s\n' "$*"; }
paso() { printf '\n== %s\n' "$*"; }
ip_publica() { ip -4 route get 1.1.1.1 | awk '{for (i=1;i<=NF;i++) if ($i=="src") print $(i+1)}'; }
interfaz_salida() { ip -4 route get 1.1.1.1 | awk '{for (i=1;i<=NF;i++) if ($i=="dev") print $(i+1)}'; }
nombre_valido() { [[ "$1" =~ ^[a-z][a-z0-9-]{2,19}$ ]] || { echo "Nombre no válido «$1»: de 3 a 20 minúsculas, números o guiones, empezando por letra (ej. wilson, iphone)." >&2; exit 1; }; }
clave_nueva() { python3 -c 'import secrets, string; a = string.ascii_letters + string.digits; print("".join(secrets.choice(a) for _ in range(16)))'; }
recargar_ssh() { systemctl try-reload-or-restart ssh.service 2>/dev/null || systemctl try-reload-or-restart sshd.service 2>/dev/null || true; }
es_de_tunel() { id -nG "$1" 2>/dev/null | tr ' ' '\n' | grep -qx "$GRUPO"; }

# ====================================================================== red: salida a internet por el VPS
red() {
  paso "Red de la VPN"
  printf 'net.ipv4.ip_forward = 1\n' > /etc/sysctl.d/99-ikorart-vpn.conf
  sysctl -q -p /etc/sysctl.d/99-ikorart-vpn.conf
  local dev; dev="$(interfaz_salida)"
  getent group "$GRUPO" >/dev/null || groupadd --system "$GRUPO"
  # las reglas van en un servicio propio: se ponen al arrancar y otra vez cuando Docker reordena el firewall
  cat > /usr/local/sbin/ikorart-vpn-red <<SH
#!/bin/sh
# Ikorart (escrito por vpn-vps.sh): salida a internet de la VPN y límites del túnel SSH. Uso: poner | quitar
dev=$dev
pon()   { t=\$1; shift; c=\$1; shift; iptables -w -t "\$t" -C "\$c" "\$@" 2>/dev/null || iptables -w -t "\$t" -I "\$c" 1 "\$@"; }
quita() { t=\$1; shift; c=\$1; shift; while iptables -w -t "\$t" -D "\$c" "\$@" 2>/dev/null; do :; done; }
if [ "\${1:-poner}" = quitar ]; then f=quita; else f=pon; fi
for r in $POOL_IKE.0/24 $RED.0/24; do
  # solo hacia internet: nada hacia las redes internas de Docker (base de datos)
  \$f nat POSTROUTING -s \$r -o \$dev -j MASQUERADE
  \$f filter FORWARD -s \$r -o \$dev -j ACCEPT
  \$f filter FORWARD -d \$r -i \$dev -m conntrack --ctstate RELATED,ESTABLISHED -j ACCEPT
  \$f mangle FORWARD -s \$r -p tcp --tcp-flags SYN,RST SYN -j TCPMSS --set-mss 1360
done
# cuentas de túnel SSH: sin acceso a servicios internos (base de datos, panel, Docker), salvo el DNS del sistema
for d in 127.0.0.0/8 172.16.0.0/12 10.0.0.0/8 192.168.0.0/16 169.254.0.0/16; do
  \$f filter OUTPUT -d \$d -m owner --gid-owner $GRUPO -j REJECT
done
\$f filter OUTPUT -d 127.0.0.53 -p udp --dport 53 -m owner --gid-owner $GRUPO -j ACCEPT
\$f filter OUTPUT -d 127.0.0.53 -p tcp --dport 53 -m owner --gid-owner $GRUPO -j ACCEPT
exit 0
SH
  chmod 700 /usr/local/sbin/ikorart-vpn-red
  cat > /etc/systemd/system/ikorart-vpn-red.service <<'UNIT'
[Unit]
Description=Ikorart: reglas de red de la VPN
After=network-online.target docker.service ufw.service
Wants=network-online.target

[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=/usr/local/sbin/ikorart-vpn-red poner
ExecStop=/usr/local/sbin/ikorart-vpn-red quitar

[Install]
WantedBy=multi-user.target
UNIT
  mkdir -p /etc/systemd/system/docker.service.d
  printf '[Service]\nExecStartPost=-/usr/local/sbin/ikorart-vpn-red poner\n' > /etc/systemd/system/docker.service.d/ikorart-vpn.conf
  systemctl daemon-reload
  systemctl enable ikorart-vpn-red >/dev/null 2>&1
  /usr/local/sbin/ikorart-vpn-red poner
  dice "Salida a internet por $(ip_publica) ($dev)."
}

# ====================================================================== IKEv2: la VPN de Ajustes
ikev2() {
  paso "VPN IKEv2 (la de Ajustes del teléfono)"
  local le=/etc/letsencrypt/live/$DOMINIO
  [ -f "$le/cert.pem" ] || { echo "Falta el certificado HTTPS de $DOMINIO. Ejecuta antes setup.sh." >&2; exit 1; }
  if ! command -v swanctl >/dev/null || [ ! -x /usr/sbin/charon-systemd ]; then
    apt-get update -qq
    DEBIAN_FRONTEND=noninteractive apt-get install -y -qq charon-systemd strongswan-swanctl libcharon-extra-plugins libstrongswan-extra-plugins >/dev/null
  fi
  # usa el mismo certificado de la web (Let's Encrypt): los teléfonos ya confían en él.
  # Al renovarse (certbot), este gancho copia el nuevo.
  mkdir -p /etc/letsencrypt/renewal-hooks/deploy
  cat > /etc/letsencrypt/renewal-hooks/deploy/ikorart-vpn.sh <<SH
#!/bin/sh
# Ikorart (escrito por vpn-vps.sh): la VPN IKEv2 usa el certificado de la web
install -m 644 $le/cert.pem /etc/swanctl/x509/ikorart.pem
install -m 644 $le/chain.pem /etc/swanctl/x509ca/ikorart-intermedio.pem
install -m 600 $le/privkey.pem /etc/swanctl/private/ikorart.key
swanctl --load-creds --noprompt >/dev/null 2>&1 || true
exit 0
SH
  chmod 755 /etc/letsencrypt/renewal-hooks/deploy/ikorart-vpn.sh
  /etc/letsencrypt/renewal-hooks/deploy/ikorart-vpn.sh

  cat > /etc/swanctl/conf.d/ikorart.conf <<CONF
# Ikorart (escrito por vpn-vps.sh): VPN IKEv2 con usuario y contraseña (EAP-MSCHAPv2)
connections {
  ikorart {
    version = 2
    # primero lo más fuerte; al final, lo que piden iPhone/Android antiguos
    proposals = aes256gcm16-prfsha384-ecp384, aes256-sha384-ecp384, aes256-sha256-modp2048, aes128-sha256-modp2048, aes256-sha256-ecp256, aes256-sha1-modp2048, aes256-sha1-modp1024, default
    pools = ikorart-ike
    send_cert = always
    unique = never
    fragmentation = yes
    dpd_delay = 30s
    rekey_time = 0s
    local {
      auth = pubkey
      certs = ikorart.pem
      id = $DOMINIO
    }
    remote {
      auth = eap-mschapv2
      eap_id = %any
    }
    children {
      ikorart {
        local_ts = 0.0.0.0/0
        esp_proposals = aes256gcm16, aes256-sha256, aes128-sha256, aes256-sha1, aes128-sha1, default
        rekey_time = 0s
        dpd_action = clear
      }
    }
  }
}
pools {
  ikorart-ike {
    addrs = $POOL_IKE.0/24
    dns = ${DNS//, /,}
  }
}
CONF
  escribir_secretos
  ufw allow 500/udp comment 'VPN IKEv2' >/dev/null
  ufw allow 4500/udp comment 'VPN IKEv2' >/dev/null
  systemctl enable strongswan >/dev/null 2>&1 || true
  systemctl restart strongswan
  swanctl --load-all --noprompt >/dev/null
  dice "IKEv2 activa en $DOMINIO (500 y 4500/udp)."
}

escribir_secretos() {
  mkdir -p /etc/ikorart; touch "$USUARIOS"; chmod 600 "$USUARIOS"
  [ -d /etc/swanctl/conf.d ] || return 0
  local n c
  {
    echo "# Ikorart (escrito por vpn-vps.sh): usuarios de la VPN. No editar: vpn-vps.sh usuario NOMBRE"
    echo "secrets {"
    while IFS=$'\t' read -r n c; do
      [ -n "$n" ] || continue
      printf '  eap-%s {\n    id = %s\n    secret = "%s"\n  }\n' "$n" "$n" "$c"
    done < "$USUARIOS"
    echo "}"
  } > /etc/swanctl/conf.d/ikorart-usuarios.conf
  chmod 600 /etc/swanctl/conf.d/ikorart-usuarios.conf
}
recargar_ike() { if systemctl is-active --quiet strongswan 2>/dev/null; then swanctl --load-creds --clear --noprompt >/dev/null; fi; }

# ====================================================================== túnel SSH (HTTP Injector)
tunel_ssh() {
  paso "Túnel SSH con usuario y contraseña (HTTP Injector)"
  local f="${SSHD_D:?}/20-ikorart-tunel.conf"
  cat > "$f" <<CONF
# Ikorart (escrito por vpn-vps.sh): cuentas solo de túnel, con contraseña.
# Sin terminal ni reenvíos hacia el servidor; el firewall (ikorart-vpn-red) les cierra los servicios internos.
Match Group $GRUPO
  PasswordAuthentication yes
  KbdInteractiveAuthentication no
  PubkeyAuthentication no
  AllowTcpForwarding local
  PermitTTY no
  X11Forwarding no
  AllowAgentForwarding no
  AllowStreamLocalForwarding no
  PermitTunnel no
  GatewayPorts no
  PermitListen none
CONF
  chmod 644 "$f"
  install -d -m 0755 /run/sshd
  if ! sshd -t; then rm -f "${SSHD_D:?}/20-ikorart-tunel.conf"; echo "La configuración SSH no es válida; no se cambió nada." >&2; exit 1; fi
  ufw allow 22/tcp comment 'SSH' >/dev/null
  recargar_ssh
  dice "Puerto 22 con usuario y contraseña, solo túnel. Root sigue entrando solo con tu clave de Termius."
}

# ====================================================================== usuarios (IKEv2 + túnel SSH)
usuario() {
  local n="$1" c; nombre_valido "$n"
  if id "$n" >/dev/null 2>&1 && ! es_de_tunel "$n"; then
    echo "«$n» ya es una cuenta del sistema; elige otro nombre." >&2; exit 1
  fi
  getent group "$GRUPO" >/dev/null || groupadd --system "$GRUPO"
  c="$(clave_nueva)"
  mkdir -p /etc/ikorart; touch "$USUARIOS"
  { grep -v "^$n"$'\t' "$USUARIOS" || true; printf '%s\t%s\n' "$n" "$c"; } > "$USUARIOS.tmp"
  mv "$USUARIOS.tmp" "$USUARIOS"; chmod 600 "$USUARIOS"
  # cuenta del sistema solo para el túnel SSH: sin carpeta ni terminal
  id "$n" >/dev/null 2>&1 || useradd --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin -N --gid "$GRUPO" "$n"
  printf '%s:%s\n' "$n" "$c" | chpasswd
  escribir_secretos; recargar_ike
  echo
  echo "   ┌──────────────────────────────────────"
  echo "   │ Usuario:     $n"
  echo "   │ Contraseña:  $c"
  echo "   └──────────────────────────────────────"
  echo "   Apúntala ahora: no se vuelve a mostrar. Si la pierdes: bash $0 usuario $n (te da una nueva)."
  datos
}

quitar_usuario() {
  local n="$1"; nombre_valido "$n"
  grep -q "^$n"$'\t' "$USUARIOS" 2>/dev/null || { echo "No existe el usuario «$n»." >&2; exit 1; }
  { grep -v "^$n"$'\t' "$USUARIOS" || true; } > "$USUARIOS.tmp"; mv "$USUARIOS.tmp" "$USUARIOS"; chmod 600 "$USUARIOS"
  if es_de_tunel "$n"; then pkill -u "$n" 2>/dev/null || true; userdel "$n"; fi
  escribir_secretos; recargar_ike
  # corta sus conexiones IKEv2 abiertas
  swanctl --terminate --ike-id "$n" --force --timeout 5 >/dev/null 2>&1 || true
  dice "Usuario «$n» borrado."
}

usuarios() {
  echo "== Usuarios de la VPN (IKEv2 y túnel SSH)"
  if [ -s "$USUARIOS" ]; then cut -f1 "$USUARIOS" | sed 's/^/   · /'; else dice "(ninguno)"; fi
  if command -v swanctl >/dev/null && systemctl is-active --quiet strongswan 2>/dev/null; then
    echo "== Conectados ahora por IKEv2"
    swanctl --list-sas 2>/dev/null | grep -Eo "EAP: '[^']+' \[[0-9.]+\]" | sed 's/^/   /' || true
  fi
}

datos() {
  cat <<TXT

   ── iPhone / iPad: Ajustes → General → VPN y gestión de dispositivos → VPN → Añadir configuración VPN
        Tipo: IKEv2 · Descripción: Ikorart · Servidor: $DOMINIO · ID remoto: $DOMINIO · ID local: (vacío)
        Autenticación del usuario: Nombre de usuario · Usuario y Contraseña: los tuyos
   ── Android: Ajustes → Conexiones → Más ajustes de conexión → VPN → Añadir
        Tipo: IKEv2/IPSec MSCHAPv2 · Servidor: $DOMINIO · Identificador IPSec: $DOMINIO
        Certificado de CA: «Usar certificados del sistema» (o «No verificar») · Dominio del servidor: $DOMINIO
   ── HTTP Injector (SSH): Host $(ip_publica) · Puerto 22 · tu usuario y contraseña
   ── Con la VPN activa, tu IP en internet es $(ip_publica).
TXT
}

# ====================================================================== WireGuard (app)
instalar_wg() {
  paso "WireGuard (app)"
  if ! command -v wg >/dev/null || ! command -v qrencode >/dev/null; then
    apt-get update -qq
    DEBIAN_FRONTEND=noninteractive apt-get install -y -qq wireguard wireguard-tools qrencode >/dev/null
  fi
  mkdir -p "$CLIENTES"; chmod 700 "$WG" "$CLIENTES"
  [ -f "$WG/servidor.key" ] || wg genkey > "$WG/servidor.key"
  wg pubkey < "$WG/servidor.key" > "$WG/servidor.pub"
  if [ ! -f "$CONF" ]; then
    {
      echo "# Ikorart VPN (escrito por vpn-vps.sh). Los perfiles se agregan con: vpn-vps.sh agregar NOMBRE"
      echo "[Interface]"
      echo "Address = $RED.1/24"
      echo "ListenPort = $PUERTO"
      echo "PrivateKey = $(cat "$WG/servidor.key")"
    } > "$CONF"
  elif grep -q '^PostUp = ' "$CONF"; then
    # la versión anterior ponía aquí sus reglas (más amplias); se quitan y ahora las pone ikorart-vpn-red
    systemctl stop wg-quick@wg0 2>/dev/null || true
    sed -i '/^PostUp = /d; /^PostDown = /d' "$CONF"
  fi
  chmod 600 "$CONF"
  ufw allow "$PUERTO/udp" comment 'WireGuard VPN' >/dev/null
  ufw allow in on wg0 to any port 22 proto tcp comment 'SSH por la VPN' >/dev/null
  systemctl enable wg-quick@wg0 >/dev/null 2>&1 || true
  systemctl restart wg-quick@wg0
  dice "WireGuard activa en $(ip_publica):$PUERTO/udp · servidor dentro de la VPN: $RED.1"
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
  [ -f "$CONF" ] || instalar_wg
  [ -f "$CLIENTES/$n.conf" ] && { dice "El perfil «$n» ya existe."; mostrar_qr "$n"; return; }
  local usado ip=""
  usado="$(grep -ho "$RED\.[0-9]*" "$CONF" | cut -d. -f4 | sort -n)"
  for i in $(seq 2 254); do grep -qx "$i" <<<"$usado" || { ip="$RED.$i"; break; }; done
  [ -n "$ip" ] || { echo "No quedan direcciones libres en la VPN." >&2; exit 1; }
  local priv pub psk
  priv="$(wg genkey)"; pub="$(wg pubkey <<<"$priv")"; psk="$(wg genpsk)"
  printf '\n# perfil: %s\n[Peer]\nPublicKey = %s\nPresharedKey = %s\nAllowedIPs = %s/32\n' "$n" "$pub" "$psk" "$ip" >> "$CONF"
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
  N="$n" python3 - "$CONF" <<'PY'
import os, sys
p = sys.argv[1]; n = os.environ['N']
bloques = open(p).read().split('\n\n')
bloques = [b for b in bloques if not b.strip().startswith(f'# perfil: {n}\n')]
open(p, 'w').write('\n\n'.join(bloques).rstrip('\n') + '\n')
PY
  wg set wg0 peer "$pub" remove 2>/dev/null || true
  rm -f "${CLIENTES:?}/${n:?}.conf"
  aplicar
  dice "Perfil «$n» borrado: ese dispositivo ya no puede conectarse."
}

lista() {
  [ -f "$CONF" ] || { dice "WireGuard aún no está instalado."; return; }
  echo "== Perfiles WireGuard"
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

# ====================================================================== root solo por la VPN
ssh_solo_vpn() {
  local desde="${SSH_CLIENT%% *}"
  if [[ "$desde" != "$RED".* && "$desde" != "$POOL_IKE".* ]]; then
    echo "Por seguridad, esto solo se hace estando conectado POR LA VPN (ahora entras desde ${desde:-?})." >&2
    echo "Activa la VPN, entra por SSH a $RED.1 (WireGuard) o a $(ip_publica) (IKEv2) y repite: bash $0 ssh-solo-vpn" >&2
    exit 1
  fi
  # el puerto 22 sigue abierto (lo usa el túnel de HTTP Injector); lo que cambia es que root
  # solo puede entrar desde las direcciones de la VPN
  local f="${SSHD_D:?}/05-ikorart-root-vpn.conf"
  cat > "$f" <<CONF
# Ikorart (escrito por vpn-vps.sh ssh-solo-vpn): root solo entra con la VPN activa
Match User root Address *,!$RED.0/24,!$POOL_IKE.0/24
  PubkeyAuthentication no
  PasswordAuthentication no
  KbdInteractiveAuthentication no
CONF
  chmod 644 "$f"
  if ! sshd -t; then rm -f "${SSHD_D:?}/05-ikorart-root-vpn.conf"; echo "Configuración SSH no válida; no se cambió nada." >&2; exit 1; fi
  ufw allow 22/tcp comment 'SSH' >/dev/null
  recargar_ssh
  mkdir -p /etc/ikorart; touch /etc/ikorart/ssh-solo-vpn
  dice "Hecho: root (tu clave de Termius) solo entra con la VPN activa."
  dice "Si algún día pierdes la VPN: consola VNC del panel de Contabo → bash $0 ssh-abierto"
}

ssh_abierto() {
  rm -f "${SSHD_D:?}/05-ikorart-root-vpn.conf" /etc/ikorart/ssh-solo-vpn
  ufw allow 22/tcp comment 'SSH' >/dev/null
  recargar_ssh
  dice "Root vuelve a entrar desde cualquier sitio (con tu clave, como antes)."
}

instalar() { red; ikev2; tunel_ssh; instalar_wg; }

orden="${1:-}"
case "$orden" in
  "")
    instalar
    [ -f "$CLIENTES/ipad.conf" ] || agregar ipad
    if [ -s "$USUARIOS" ]; then usuarios; datos
    else
      paso "Tu usuario de la VPN"
      read -r -p "   Elige un nombre de usuario (ej. wilson): " n </dev/tty
      usuario "$n"
    fi ;;
  usuario)         [ -n "${2:-}" ] || { echo "Falta el nombre: bash $0 usuario NOMBRE" >&2; exit 2; }; usuario "$2" ;;
  quitar-usuario)  [ -n "${2:-}" ] || { echo "Falta el nombre." >&2; exit 2; }; quitar_usuario "$2" ;;
  usuarios)        usuarios ;;
  datos)           datos ;;
  agregar)         [ -n "${2:-}" ] || { echo "Falta el nombre: bash $0 agregar iphone" >&2; exit 2; }; agregar "$2" ;;
  qr)              [ -n "${2:-}" ] || { echo "Falta el nombre: bash $0 qr ipad" >&2; exit 2; }; mostrar_qr "$2" ;;
  quitar)          [ -n "${2:-}" ] || { echo "Falta el nombre." >&2; exit 2; }; quitar "$2" ;;
  lista)           lista ;;
  ssh-solo-vpn)    ssh_solo_vpn ;;
  ssh-abierto)     ssh_abierto ;;
  *) echo "Orden desconocida: $orden. Las opciones están al principio de $0" >&2; exit 2 ;;
esac
