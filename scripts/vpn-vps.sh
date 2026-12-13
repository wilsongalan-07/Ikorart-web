#!/usr/bin/env bash
# Ikorart · VPN propia en el VPS
#
# Tres formas de conectarse; con cualquiera, todo sale a internet por este servidor (tu IP pasa a ser la del VPS):
#   · VPN de Ajustes (iPhone, iPad, Android, Mac): tipo IKEv2, con servidor, usuario y contraseña.
#   · HTTP Injector y apps de túnel SSH: IP, puerto 22, usuario y contraseña. Es una cuenta solo de
#     túnel: no abre terminal ni puede ver la base de datos ni los servicios internos del servidor.
#   · WireGuard (app): perfil por código QR.
# Con las tres, el DNS es el del propio VPS (10.53.53.53): bloquea publicidad, rastreadores y malware, y
# pregunta cifrado (DNS sobre TLS) a Quad9 y Cloudflare, así que la operadora no ve ni filtra las páginas.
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
#   bash vpn-vps.sh dns                    estado del DNS con bloqueo de publicidad (y prueba)
#   bash vpn-vps.sh dns-lista              actualiza ya la lista de bloqueo (se actualiza sola cada semana)
#   bash vpn-vps.sh permitir DOMINIO       deja pasar un dominio que la lista bloquea (ej. un enlace que no abre)
#   bash vpn-vps.sh quitar-permiso DOMINIO lo vuelve a bloquear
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
DNS_IP=10.53.53.53                       # DNS propio con bloqueo de publicidad (unbound)
DNS="$DNS_IP"
DNS_LISTA_URL=https://raw.githubusercontent.com/hagezi/dns-blocklists/main/wildcard/pro-onlydomains.txt
DNS_PERMITIDOS=/etc/ikorart/dns-permitidos   # un dominio por línea que nunca se bloquea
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
# el DNS de la VPN vive en una dirección fija del propio servidor
ip link show ikdns >/dev/null 2>&1 || ip link add ikdns type dummy
ip addr replace $DNS_IP/32 dev ikdns
ip link set ikdns up
for r in $POOL_IKE.0/24 $RED.0/24; do
  # todo el DNS normal (puerto 53) de los dispositivos va al DNS con bloqueo, aunque tengan otro puesto
  \$f nat PREROUTING -s \$r -p udp --dport 53 -j DNAT --to-destination $DNS_IP
  \$f nat PREROUTING -s \$r -p tcp --dport 53 -j DNAT --to-destination $DNS_IP
  \$f filter INPUT -s \$r -d $DNS_IP -p udp --dport 53 -j ACCEPT
  \$f filter INPUT -s \$r -d $DNS_IP -p tcp --dport 53 -j ACCEPT
  # solo hacia internet: nada hacia las redes internas de Docker (base de datos)
  \$f nat POSTROUTING -s \$r -o \$dev -j MASQUERADE
  \$f filter FORWARD -s \$r -o \$dev -j ACCEPT
  \$f filter FORWARD -d \$r -i \$dev -m conntrack --ctstate RELATED,ESTABLISHED -j ACCEPT
  \$f mangle FORWARD -s \$r -p tcp --tcp-flags SYN,RST SYN -j TCPMSS --set-mss 1360
  # DNS cifrado por fuera (DoT, y DoH a los DNS públicos conocidos): se corta para que el equipo use el de la VPN
  \$f filter FORWARD -s \$r -p tcp --dport 853 -j REJECT --reject-with tcp-reset
  \$f filter FORWARD -s \$r -p udp --dport 853 -j REJECT
  for d in 8.8.8.8 8.8.4.4 1.1.1.1 1.0.0.1 1.1.1.2 1.0.0.2 1.1.1.3 1.0.0.3 9.9.9.9 149.112.112.112 9.9.9.11 149.112.112.11 208.67.222.222 208.67.220.220 94.140.14.14 94.140.15.15 76.76.2.0 76.76.10.0 185.228.168.9 185.228.169.9; do
    \$f filter FORWARD -s \$r -d \$d -p tcp --dport 443 -j REJECT --reject-with tcp-reset
    \$f filter FORWARD -s \$r -d \$d -p udp --dport 443 -j REJECT
  done
done
# cuentas de túnel SSH: sin acceso a servicios internos (base de datos, panel, Docker), salvo el DNS del sistema
for d in 127.0.0.0/8 172.16.0.0/12 10.0.0.0/8 192.168.0.0/16 169.254.0.0/16; do
  \$f filter OUTPUT -d \$d -m owner --gid-owner $GRUPO -j REJECT
done
\$f filter OUTPUT -d 127.0.0.53 -p udp --dport 53 -m owner --gid-owner $GRUPO -j ACCEPT
\$f filter OUTPUT -d 127.0.0.53 -p tcp --dport 53 -m owner --gid-owner $GRUPO -j ACCEPT
\$f filter OUTPUT -d $DNS_IP -p udp --dport 53 -m owner --gid-owner $GRUPO -j ACCEPT
\$f filter OUTPUT -d $DNS_IP -p tcp --dport 53 -m owner --gid-owner $GRUPO -j ACCEPT
# el túnel SSH también usa el DNS sin publicidad: su DNS normal se redirige y el DNS cifrado externo se corta
\$f nat OUTPUT -p tcp --dport 53 -m owner --gid-owner $GRUPO -j DNAT --to-destination $DNS_IP
\$f nat OUTPUT -p udp --dport 53 -m owner --gid-owner $GRUPO -j DNAT --to-destination $DNS_IP
\$f filter OUTPUT -p tcp --dport 853 -m owner --gid-owner $GRUPO -j REJECT --reject-with tcp-reset
for d in 8.8.8.8 8.8.4.4 1.1.1.1 1.0.0.1 1.1.1.2 1.0.0.2 1.1.1.3 1.0.0.3 9.9.9.9 149.112.112.112 9.9.9.11 149.112.112.11 208.67.222.222 208.67.220.220 94.140.14.14 94.140.15.15 76.76.2.0 76.76.10.0 185.228.168.9 185.228.169.9; do
  \$f filter OUTPUT -d \$d -p tcp --dport 443 -m owner --gid-owner $GRUPO -j REJECT --reject-with tcp-reset
done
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

# ====================================================================== DNS con bloqueo de publicidad
dns_filtro() {
  paso "DNS de la VPN: sin publicidad y sin bloqueos de la operadora"
  if ! command -v unbound >/dev/null || ! command -v dig >/dev/null; then
    apt-get update -qq
    DEBIAN_FRONTEND=noninteractive apt-get install -y -qq unbound dnsutils ca-certificates curl >/dev/null
  fi
  # unbound es solo para la VPN: el DNS del propio servidor (Docker, web, bot) no se toca
  systemctl disable --now unbound-resolvconf.service >/dev/null 2>&1 || true
  [ -f /etc/default/unbound ] && sed -i 's/^RESOLVCONF=.*/RESOLVCONF=false/' /etc/default/unbound
  mkdir -p /etc/ikorart; touch "$DNS_PERMITIDOS"; chmod 644 "$DNS_PERMITIDOS"
  [ -f /etc/unbound/ikorart-bloqueo.conf ] || : > /etc/unbound/ikorart-bloqueo.conf
  [ -f /etc/unbound/ikorart-permitidos.conf ] || : > /etc/unbound/ikorart-permitidos.conf
  chmod 644 /etc/unbound/ikorart-bloqueo.conf /etc/unbound/ikorart-permitidos.conf
  cat > /etc/unbound/unbound.conf.d/ikorart-vpn.conf <<CONF
# Ikorart (escrito por vpn-vps.sh): DNS de la VPN. Bloquea publicidad, rastreadores y malware
# (lista Hagezi Pro, se actualiza cada semana) y resuelve cifrado (DNS sobre TLS) con Quad9 y Cloudflare.
server:
  interface: $DNS_IP
  port: 53
  ip-freebind: yes
  do-ip6: no
  access-control: 0.0.0.0/0 refuse
  access-control: 127.0.0.0/8 allow
  access-control: $DNS_IP/32 allow
  # el túnel SSH llega redirigido desde el propio servidor, con la IP pública como origen
  access-control: $(ip_publica)/32 allow
  access-control: $RED.0/24 allow
  access-control: $POOL_IKE.0/24 allow
  hide-identity: yes
  hide-version: yes
  qname-minimisation: yes
  prefetch: yes
  num-threads: 1
  msg-cache-size: 32m
  rrset-cache-size: 64m
  verbosity: 0
  log-queries: no
  tls-cert-bundle: /etc/ssl/certs/ca-certificates.crt
  include: /etc/unbound/ikorart-permitidos.conf
  include: /etc/unbound/ikorart-bloqueo.conf

forward-zone:
  name: "."
  forward-tls-upstream: yes
  forward-addr: 9.9.9.9@853#dns.quad9.net
  forward-addr: 149.112.112.112@853#dns.quad9.net
  forward-addr: 1.1.1.2@853#security.cloudflare-dns.com
  forward-addr: 1.0.0.2@853#security.cloudflare-dns.com
CONF
  mkdir -p /etc/systemd/system/unbound.service.d
  printf '[Unit]\nAfter=ikorart-vpn-red.service\nWants=ikorart-vpn-red.service\n' > /etc/systemd/system/unbound.service.d/ikorart.conf

  # actualizador de la lista (descarga, revisa y solo entonces cambia; si algo falla queda la anterior)
  cat > /usr/local/sbin/ikorart-dns-lista <<SH
#!/bin/sh
# Ikorart (escrito por vpn-vps.sh): lista de bloqueo del DNS de la VPN
set -eu
t=\$(mktemp -d); trap 'rm -rf "\$t"' EXIT
curl -fsSL --max-time 180 --retry 3 "$DNS_LISTA_URL" -o "\$t/lista.txt"
# solo nombres de dominio limpios; nada que pueda colarse en la configuración
tr 'A-Z' 'a-z' < "\$t/lista.txt" | tr -d '\r' | grep -E '^[a-z0-9_-]+(\.[a-z0-9_-]+)+\$' | sort -u > "\$t/dominios.txt" || true
grep -E '^[a-z0-9_-]+(\.[a-z0-9_-]+)+\$' "$DNS_PERMITIDOS" 2>/dev/null | sort -u > "\$t/permitidos.txt" || true
n=\$(wc -l < "\$t/dominios.txt")
[ "\$n" -ge 50000 ] || { echo "La lista descargada parece incompleta (\$n dominios); se deja la anterior." >&2; exit 1; }
grep -vxFf "\$t/permitidos.txt" "\$t/dominios.txt" | awk '{printf "local-zone: \"%s.\" always_nxdomain\n", \$0}' > "\$t/bloqueo.conf" || true
awk '{printf "local-zone: \"%s.\" transparent\n", \$0}' "\$t/permitidos.txt" > "\$t/permitidos.conf"
cp /etc/unbound/ikorart-bloqueo.conf "\$t/antes.conf" 2>/dev/null || : > "\$t/antes.conf"
cp /etc/unbound/ikorart-permitidos.conf "\$t/antes-p.conf" 2>/dev/null || : > "\$t/antes-p.conf"
install -m 644 "\$t/bloqueo.conf" /etc/unbound/ikorart-bloqueo.conf
install -m 644 "\$t/permitidos.conf" /etc/unbound/ikorart-permitidos.conf
if ! unbound-checkconf >/dev/null 2>&1; then
  install -m 644 "\$t/antes.conf" /etc/unbound/ikorart-bloqueo.conf
  install -m 644 "\$t/antes-p.conf" /etc/unbound/ikorart-permitidos.conf
  echo "La lista nueva no pasó la revisión; se deja la anterior." >&2; exit 1
fi
systemctl restart unbound
echo "Lista de bloqueo: \$n dominios."
SH
  chmod 755 /usr/local/sbin/ikorart-dns-lista
  cat > /etc/systemd/system/ikorart-dns-lista.service <<'UNIT'
[Unit]
Description=Ikorart: actualiza la lista de bloqueo del DNS de la VPN
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
ExecStart=/usr/local/sbin/ikorart-dns-lista
UNIT
  cat > /etc/systemd/system/ikorart-dns-lista.timer <<'UNIT'
[Unit]
Description=Ikorart: lista de bloqueo del DNS cada semana

[Timer]
OnCalendar=Sun 04:20
RandomizedDelaySec=1h
Persistent=true

[Install]
WantedBy=timers.target
UNIT
  systemctl daemon-reload
  systemctl enable --now ikorart-dns-lista.timer >/dev/null 2>&1
  # llave raíz de DNSSEC (unbound-anchor devuelve 1 cuando la acaba de crear: no es error)
  if [ ! -s /var/lib/unbound/root.key ]; then
    install -d -o unbound -g unbound /var/lib/unbound
    if [ -s /usr/share/dns/root.key ]; then cp /usr/share/dns/root.key /var/lib/unbound/root.key
    else unbound-anchor -a /var/lib/unbound/root.key >/dev/null 2>&1 || true; fi
    chown unbound:unbound /var/lib/unbound/root.key 2>/dev/null || true
  fi
  unbound-checkconf >/dev/null
  systemctl enable unbound >/dev/null 2>&1 || true
  systemctl restart unbound
  if [ ! -s /etc/unbound/ikorart-bloqueo.conf ]; then
    /usr/local/sbin/ikorart-dns-lista | sed 's/^/   /' || dice "No se pudo bajar la lista ahora; se intenta sola cada semana (o: bash $0 dns-lista)."
  fi
  # los perfiles WireGuard ya creados pasan a usar este DNS (y aunque no se reescaneen, el puerto 53 se redirige)
  local c; for c in "$CLIENTES"/*.conf; do [ -e "$c" ] && sed -i "s/^DNS = .*/DNS = $DNS/" "$c"; done
  dice "DNS activo en $DNS_IP para todos los que usan la VPN."
}

dns_estado() {
  echo "== DNS de la VPN ($DNS_IP)"
  systemctl is-active --quiet unbound && dice "Servicio: activo" || dice "Servicio: APAGADO (instálalo con: bash $0)"
  local nb np
  nb="$(grep -c always_nxdomain /etc/unbound/ikorart-bloqueo.conf 2>/dev/null || true)"
  np="$(grep -c . "$DNS_PERMITIDOS" 2>/dev/null || true)"
  dice "Dominios bloqueados: ${nb:-0}"
  dice "Lista actualizada: $(date -r /etc/unbound/ikorart-bloqueo.conf '+%Y-%m-%d %H:%M' 2>/dev/null || echo nunca)"
  dice "Permitidos a mano: ${np:-0}"
  local a b c
  a="$(dig +short +time=3 +tries=1 @"$DNS_IP" ad-emea.doubleclick.net A 2>/dev/null | head -1)"
  b="$(dig +short +time=5 +tries=1 @"$DNS_IP" ikorart.com A 2>/dev/null | tail -1)"
  dice "Prueba publicidad (ad-emea.doubleclick.net): ${a:-bloqueado ✓}"
  dice "Prueba normal (ikorart.com): ${b:-sin respuesta ✗}"
  if getent group "$GRUPO" >/dev/null; then
    c="$(runuser -u nobody -g "$GRUPO" -- dig +short +time=5 +tries=1 @8.8.8.8 ikorart.com A 2>/dev/null | tail -1)"
    dice "Prueba túnel SSH (como HTTP Injector): ${c:-sin respuesta ✗}"
  fi
}

dominio_valido() { [[ "$1" =~ ^[a-z0-9_-]+(\.[a-z0-9_-]+)+$ ]] || { echo "Dominio no válido «$1» (ej. ejemplo.com, sin https:// ni rutas)." >&2; exit 1; }; }
permitir() {
  local d="${1,,}"; d="${d#http*://}"; d="${d%%/*}"; dominio_valido "$d"
  touch "$DNS_PERMITIDOS"; grep -qx "$d" "$DNS_PERMITIDOS" || echo "$d" >> "$DNS_PERMITIDOS"
  /usr/local/sbin/ikorart-dns-lista >/dev/null && dice "«$d» ya no se bloquea."
}
quitar_permiso() {
  local d="${1,,}"; dominio_valido "$d"
  { grep -vx "$d" "$DNS_PERMITIDOS" || true; } > "$DNS_PERMITIDOS.tmp"; mv "$DNS_PERMITIDOS.tmp" "$DNS_PERMITIDOS"; chmod 644 "$DNS_PERMITIDOS"
  /usr/local/sbin/ikorart-dns-lista >/dev/null && dice "«$d» vuelve a bloquearse si está en la lista."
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
   ── HTTP Injector: en DNS personalizado pon $DNS_IP (sin publicidad).
   ── Con la VPN activa, tu IP en internet es $(ip_publica) y el DNS es $DNS_IP: sin publicidad
      y sin los bloqueos de páginas de la operadora. Si un enlace no abre: bash $0 permitir DOMINIO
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

instalar() { red; dns_filtro; ikev2; tunel_ssh; instalar_wg; dns_estado; }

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
  dns)             dns_estado ;;
  dns-lista)       /usr/local/sbin/ikorart-dns-lista ;;
  permitir)        [ -n "${2:-}" ] || { echo "Falta el dominio: bash $0 permitir ejemplo.com" >&2; exit 2; }; permitir "$2" ;;
  quitar-permiso)  [ -n "${2:-}" ] || { echo "Falta el dominio." >&2; exit 2; }; quitar_permiso "$2" ;;
  *) echo "Orden desconocida: $orden. Las opciones están al principio de $0" >&2; exit 2 ;;
esac
