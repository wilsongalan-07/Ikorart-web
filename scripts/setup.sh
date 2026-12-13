#!/usr/bin/env bash
# Ikorart · prepara un VPS Ubuntu (22.04 o 24.04) para servir ikorart.com.
#
# Se puede ejecutar las veces que haga falta: cada paso revisa lo que ya está hecho.
# Uso (como root):
#   bash setup.sh
# Ajustes opcionales (variables de entorno o el archivo /etc/ikorart/setup.env):
#   DOMINIO=ikorart.com      dominio principal (www.DOMINIO redirige a él)
#   RAMA=main                rama del repo que se publica
#   CERTBOT_EMAIL=...        correo para avisos de Let's Encrypt (opcional)
#   REPO=https://github.com/wilsongalan-07/Ikorart-web.git
#
# Qué hace:
#   1. Actualiza el sistema y activa las actualizaciones de seguridad automáticas.
#   2. Firewall (UFW): solo 22, 80 y 443. fail2ban para SSH.
#   3. SSH solo con clave (y solo si ya hay una clave cargada, para no dejarte fuera).
#   4. Nginx, Node 22 y certbot.
#   5. Usuario «ikorart», clona el repo en /opt/ikorart, construye y publica en /var/www/ikorart.
#   6. Nginx para DOMINIO y www con HTTPS de Let's Encrypt (cuando el DNS ya apunta a este servidor).
#   7. Clave de despliegue para GitHub Actions, que solo puede ejecutar la publicación.
# No imprime ni guarda contraseñas ni claves privadas.
set -Eeuo pipefail
trap 'echo "ERROR en la línea $LINENO. Revisa el mensaje de arriba." >&2' ERR

[ "$(id -u)" -eq 0 ] || { echo "Ejecuta este script como root." >&2; exit 1; }
# shellcheck disable=SC1091
. /etc/os-release
[ "${ID:-}" = ubuntu ] || { echo "Este script es para Ubuntu (encontré: ${ID:-desconocido})." >&2; exit 1; }

install -d -m 700 /etc/ikorart
if [ -r /etc/ikorart/setup.env ]; then
  # shellcheck disable=SC1091
  set -a; . /etc/ikorart/setup.env; set +a
fi
DOMINIO="${DOMINIO:-ikorart.com}"
RAMA="${RAMA:-main}"
REPO="${REPO:-https://github.com/wilsongalan-07/Ikorart-web.git}"
CERTBOT_EMAIL="${CERTBOT_EMAIL:-}"
USUARIO=ikorart
APP=/opt/ikorart
RELEASES=/var/www/ikorart-releases
SITIO=/var/www/ikorart
WEB=$SITIO/actual   # enlace que cambia deploy.sh; vive en una carpeta del usuario ikorart
ACME=/var/www/acme
AQUI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SCRIPTS_RAW="${SCRIPTS_RAW:-https://raw.githubusercontent.com/wilsongalan-07/Ikorart-web/${SCRIPTS_REF:-main}/scripts}"

paso() { printf '\n== %s\n' "$*"; }
export DEBIAN_FRONTEND=noninteractive
APT=(apt-get -y -o Dpkg::Options::=--force-confdef -o Dpkg::Options::=--force-confold)

# --------------------------------------------------------------- 1. sistema
paso "1/8 Actualizando el sistema"
"${APT[@]}" update -q
"${APT[@]}" upgrade -q
"${APT[@]}" install -q ca-certificates curl gnupg git rsync ufw fail2ban python3-systemd \
  nginx certbot unattended-upgrades
cat > /etc/apt/apt.conf.d/20auto-upgrades <<'EOF'
APT::Periodic::Update-Package-Lists "1";
APT::Periodic::Unattended-Upgrade "1";
APT::Periodic::AutocleanInterval "7";
EOF

# --------------------------------------------------------------- 2. firewall y fail2ban
paso "2/8 Firewall (22, 80, 443) y fail2ban"
ufw default deny incoming >/dev/null
ufw default allow outgoing >/dev/null
# el 22 queda abierto (lo usan también las cuentas de túnel de la VPN);
# «vpn-vps.sh ssh-solo-vpn» limita a root dentro del propio SSH, no en el firewall
ufw allow 22/tcp comment 'SSH' >/dev/null
ufw allow 80/tcp comment 'HTTP' >/dev/null
ufw allow 443/tcp comment 'HTTPS' >/dev/null
ufw --force enable >/dev/null
ufw status verbose | sed -n '1,20p'

cat > /etc/fail2ban/jail.d/ikorart.local <<'EOF'
[sshd]
enabled  = true
backend  = systemd
maxretry = 5
findtime = 10m
bantime  = 1h
EOF
systemctl enable --now fail2ban >/dev/null
systemctl restart fail2ban

# --------------------------------------------------------------- 3. SSH solo con clave
paso "3/8 SSH"
hay_clave=no
for f in /root/.ssh/authorized_keys /home/*/.ssh/authorized_keys; do
  [ -f "$f" ] || continue
  [ "$f" = "/home/$USUARIO/.ssh/authorized_keys" ] && continue   # la clave de despliegue no sirve para entrar
  if grep -qE '^(ssh-(ed25519|rsa)|ecdsa-sha2-|sk-)' "$f"; then hay_clave=si; fi
done
if [ "$hay_clave" = si ]; then
  cat > /etc/ssh/sshd_config.d/10-ikorart.conf <<'EOF'
# Ikorart: solo se entra con clave SSH (escrito por setup.sh)
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin prohibit-password
PubkeyAuthentication yes
MaxAuthTries 4
EOF
  # Ubuntu 24.04 (ssh por socket) no crea /run/sshd hasta la primera conexión y sshd -t lo exige
  install -d -m 0755 /run/sshd
  if ! sshd -t; then
    rm -f /etc/ssh/sshd_config.d/10-ikorart.conf
    echo "ERROR: la configuración de SSH no es válida; se deja como estaba." >&2
    exit 1
  fi
  # Ubuntu 24.04 arranca ssh por socket: reiniciar no corta la sesión abierta
  systemctl try-reload-or-restart ssh.service 2>/dev/null || systemctl try-reload-or-restart sshd.service 2>/dev/null || true
  echo "SSH: contraseñas desactivadas; solo clave."
else
  echo "AVISO: no hay ninguna clave SSH en /root/.ssh/authorized_keys."
  echo "       NO se desactivan las contraseñas para no dejarte fuera. Carga tu clave y vuelve a ejecutar."
fi

# --------------------------------------------------------------- 4. Node 22
paso "4/8 Node 22"
if ! node -v 2>/dev/null | grep -q '^v22\.'; then
  install -d -m 755 /etc/apt/keyrings
  curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key | gpg --dearmor --yes -o /etc/apt/keyrings/nodesource.gpg
  echo "deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_22.x nodistro main" \
    > /etc/apt/sources.list.d/nodesource.list
  "${APT[@]}" update -q
  "${APT[@]}" install -q nodejs
fi
node -v

# --------------------------------------------------------------- 5. usuario, carpetas y repo
paso "5/8 Usuario $USUARIO y repo"
id -u "$USUARIO" >/dev/null 2>&1 || useradd --system --create-home --home-dir "/home/$USUARIO" --shell /bin/bash "$USUARIO"
install -d -o "$USUARIO" -g "$USUARIO" -m 755 "$APP" "$RELEASES"
install -d -m 755 "$ACME" /var/www
# versiones anteriores de este script dejaban $SITIO como enlace; ahora es una carpeta
if [ -L "$SITIO" ]; then rm -f "$SITIO"; fi
install -d -o "$USUARIO" -g "$USUARIO" -m 755 "$SITIO"
install -d -o "$USUARIO" -g "$USUARIO" -m 750 /var/log/ikorart
printf 'RAMA=%s\n' "$RAMA" > /etc/ikorart/deploy.env
chmod 644 /etc/ikorart/deploy.env
chmod 711 /etc/ikorart   # el usuario ikorart puede leer deploy.env, pero no listar ni leer lo demás

# deploy.sh: el que viene junto a este script; si no está, se descarga del repo
if [ -f "$AQUI/deploy.sh" ]; then
  install -o root -g root -m 755 "$AQUI/deploy.sh" /usr/local/bin/ikorart-deploy
else
  curl -fsSL "$SCRIPTS_RAW/deploy.sh" -o /tmp/ikorart-deploy.sh
  install -o root -g root -m 755 /tmp/ikorart-deploy.sh /usr/local/bin/ikorart-deploy
  rm -f /tmp/ikorart-deploy.sh
fi

if [ ! -d "$APP/.git" ]; then
  sudo -u "$USUARIO" git clone --quiet --branch "$RAMA" "$REPO" "$APP"
else
  sudo -u "$USUARIO" git -C "$APP" remote set-url origin "$REPO"
fi

# --------------------------------------------------------------- 6. primera publicación
paso "6/8 Construyendo y publicando la web"
sudo -u "$USUARIO" -H /usr/local/bin/ikorart-deploy publicar 2>&1 | tee -a /var/log/ikorart/deploy.log

# --------------------------------------------------------------- 7. Nginx y HTTPS
paso "7/8 Nginx y HTTPS para $DOMINIO"
cat > /etc/nginx/snippets/ikorart-cabeceras.conf <<'EOF'
# Cabeceras de seguridad (se repiten en cada location que agregue cabeceras propias)
add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
add_header X-Content-Type-Options "nosniff" always;
add_header X-Frame-Options "SAMEORIGIN" always;
add_header Referrer-Policy "strict-origin-when-cross-origin" always;
add_header Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=(), usb=()" always;
EOF
# Política de contenido: la página solo carga código propio y solo habla con este servidor y las fuentes
# de la tasa del BCV. Si se activa un feed de Instagram (INSTAGRAM_FEED), hay que añadir su dominio a connect-src.
cat >> /etc/nginx/snippets/ikorart-cabeceras.conf <<EOF
add_header Content-Security-Policy "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self' https://$DOMINIO https://ve.dolarapi.com https://bcv.today https://allratestoday.com; media-src 'self' blob:; frame-src 'none'; frame-ancestors 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; upgrade-insecure-requests" always;
EOF
# lo común a la web y al panel: archivos, API de la base de datos y certificados
cat > /etc/nginx/snippets/ikorart-base.conf <<EOF
root $WEB;
index index.html;
charset utf-8;
server_tokens off;

gzip on;
gzip_vary on;
gzip_min_length 1024;
gzip_types text/css application/javascript application/json image/svg+xml application/manifest+json text/plain text/xml application/xml;

# API de la base de datos (Supabase en este servidor); la escribe supabase-vps.sh
include /etc/nginx/snippets/ikorart-api*.conf;

location ^~ /.well-known/acme-challenge/ { root $ACME; default_type text/plain; }
location ~ /\\.(?!well-known) { deny all; }

# archivos con huella en el nombre: se guardan un año
location ^~ /assets/ {
  include snippets/ikorart-cabeceras.conf;
  add_header Cache-Control "public, max-age=31536000, immutable" always;
  try_files \$uri =404;
}
location ^~ /fonts/ {
  include snippets/ikorart-cabeceras.conf;
  add_header Cache-Control "public, max-age=2592000" always;
  try_files \$uri =404;
}
EOF
# la web pública (ikorart.com): el panel NO está aquí
cat > /etc/nginx/snippets/ikorart-sitio.conf <<EOF
include snippets/ikorart-base.conf;
error_page 404 /404.html;
# la página de error se sirve tal cual (sin pasar por las redirecciones de abajo)
location = /404.html {
  internal;
  include snippets/ikorart-cabeceras.conf;
  add_header Cache-Control "no-cache" always;
}

# el panel vive solo en panel.$DOMINIO: aquí no existe
location ~ ^/panel(\\.html)?/?\$ { return 404; }
# direcciones limpias: /catalogo.html → /catalogo (y /index.html → /). Se mira la dirección que pidió
# el visitante (\$request_uri), así la página 404 interna sigue funcionando.
location ~ \\.html\$ {
  include snippets/ikorart-cabeceras.conf;
  add_header Cache-Control "no-cache" always;
  if (\$request_uri ~ "^/index\\.html(\\?.*)?\$") { return 301 /\$1; }
  if (\$request_uri ~ "^/([^?]+)\\.html(\\?.*)?\$") { return 301 /\$1\$2; }
  try_files \$uri =404;
}
# páginas: siempre se revisa si hay versión nueva
location / {
  include snippets/ikorart-cabeceras.conf;
  add_header Cache-Control "no-cache" always;
  try_files \$uri \$uri.html \$uri/ =404;
}
EOF
# el panel privado (panel.$DOMINIO): solo el panel, fuera de los buscadores
cat > /etc/nginx/snippets/ikorart-panel.conf <<EOF
include snippets/ikorart-base.conf;

location = /robots.txt {
  default_type text/plain;
  add_header X-Robots-Tag "noindex, nofollow" always;
  return 200 "User-agent: *\\nDisallow: /\\n";
}
location = / {
  include snippets/ikorart-cabeceras.conf;
  add_header Cache-Control "no-cache" always;
  add_header X-Robots-Tag "noindex, nofollow, noarchive" always;
  try_files /panel.html =404;
}
# las páginas de la web pública no se sirven aquí; /panel o /panel.html llevan a la portada del panel
location ~ ^/panel(\\.html)?/?\$ { return 301 /; }
location ~ \\.html\$ { return 404; }
# íconos y demás archivos sueltos
location / {
  include snippets/ikorart-cabeceras.conf;
  add_header X-Robots-Tag "noindex, nofollow" always;
  try_files \$uri =404;
}
EOF

cert="/etc/letsencrypt/live/$DOMINIO/fullchain.pem"
# escucha también en IPv6 solo si el servidor lo tiene (si no, Nginx no arrancaría)
v6() { [ -s /proc/net/if_inet6 ] && echo "  listen [::]:$1;"; return 0; }
conf=/etc/nginx/sites-available/ikorart.conf
PANEL="panel.$DOMINIO"
PEDIDOS="pedidos.$DOMINIO"
cert_tiene() { [ -f "$cert" ] && openssl x509 -in "$cert" -noout -ext subjectAltName 2>/dev/null | grep -Eq "DNS:$1(,|\$| )"; }

escribir_http() {
  cat > "$conf" <<EOF
# Ikorart (escrito por setup.sh): solo HTTP mientras no hay certificado
server {
  listen 80 default_server;
$(v6 "80 default_server")
  server_name $DOMINIO www.$DOMINIO _;
  include snippets/ikorart-sitio.conf;
}
EOF
}
escribir_https() {
  cat > "$conf" <<EOF
# Ikorart (escrito por setup.sh)
server {
  listen 80 default_server;
$(v6 "80 default_server")
  server_name $DOMINIO www.$DOMINIO _;
  server_tokens off;
  location ^~ /.well-known/acme-challenge/ { root $ACME; default_type text/plain; }
  location / { return 301 https://$DOMINIO\$request_uri; }
}
server {
  listen 443 ssl http2;
$(v6 "443 ssl http2")
  server_name www.$DOMINIO;
  ssl_certificate     /etc/letsencrypt/live/$DOMINIO/fullchain.pem;
  ssl_certificate_key /etc/letsencrypt/live/$DOMINIO/privkey.pem;
  include snippets/ikorart-tls.conf;
  server_tokens off;
  return 301 https://$DOMINIO\$request_uri;
}
server {
  listen 443 ssl http2 default_server;
$(v6 "443 ssl http2 default_server")
  server_name $DOMINIO;
  ssl_certificate     /etc/letsencrypt/live/$DOMINIO/fullchain.pem;
  ssl_certificate_key /etc/letsencrypt/live/$DOMINIO/privkey.pem;
  include snippets/ikorart-tls.conf;
  include snippets/ikorart-sitio.conf;
}
EOF
  # el panel, solo si el certificado ya incluye panel.DOMINIO (si no, el navegador daría error)
  if cert_tiene "$PANEL"; then
    cat >> "$conf" <<EOF
server {
  listen 80;
$(v6 "80")
  server_name $PANEL;
  server_tokens off;
  location ^~ /.well-known/acme-challenge/ { root $ACME; default_type text/plain; }
  location / { return 301 https://$PANEL\$request_uri; }
}
server {
  listen 443 ssl http2;
$(v6 "443 ssl http2")
  server_name $PANEL;
  ssl_certificate     /etc/letsencrypt/live/$DOMINIO/fullchain.pem;
  ssl_certificate_key /etc/letsencrypt/live/$DOMINIO/privkey.pem;
  include snippets/ikorart-tls.conf;
  include snippets/ikorart-panel.conf;
}
EOF
  fi
  if cert_tiene "$PEDIDOS"; then
    cat >> "$conf" <<EOF
server {
  listen 80;
$(v6 "80")
  server_name $PEDIDOS;
  server_tokens off;
  location ^~ /.well-known/acme-challenge/ { root $ACME; default_type text/plain; }
  location / { return 301 https://$PEDIDOS\$request_uri; }
}
server {
  listen 443 ssl http2;
$(v6 "443 ssl http2")
  server_name $PEDIDOS;
  ssl_certificate     /etc/letsencrypt/live/$DOMINIO/fullchain.pem;
  ssl_certificate_key /etc/letsencrypt/live/$DOMINIO/privkey.pem;
  include snippets/ikorart-tls.conf;
  include snippets/ikorart-pedidos.conf;
}
EOF
  fi
}
# pedidos.$DOMINIO: el panel de los floristas (su propia página, igual de privada que el panel)
cat > /etc/nginx/snippets/ikorart-pedidos.conf <<EOF
include snippets/ikorart-base.conf;

location = /robots.txt {
  default_type text/plain;
  add_header X-Robots-Tag "noindex, nofollow" always;
  return 200 "User-agent: *\\nDisallow: /\\n";
}
location = / {
  include snippets/ikorart-cabeceras.conf;
  add_header Cache-Control "no-cache" always;
  add_header X-Robots-Tag "noindex, nofollow, noarchive" always;
  try_files /pedidos.html =404;
}
location ~ \.html$ { return 404; }
location / {
  include snippets/ikorart-cabeceras.conf;
  add_header X-Robots-Tag "noindex, nofollow" always;
  try_files \$uri =404;
}
EOF
cat > /etc/nginx/snippets/ikorart-tls.conf <<'EOF'
ssl_protocols TLSv1.2 TLSv1.3;
ssl_prefer_server_ciphers off;
ssl_session_cache shared:ikorart:10m;
ssl_session_timeout 1d;
ssl_session_tickets off;
EOF

rm -f /etc/nginx/sites-enabled/default
if [ -f "$cert" ]; then escribir_https; else escribir_http; fi
ln -sfn "$conf" /etc/nginx/sites-enabled/ikorart.conf
nginx -t
systemctl enable --now nginx >/dev/null
systemctl reload nginx

# certificado: solo si ikorart.com y www ya apuntan a esta IP (si no, Let's Encrypt fallaría)
mi_ip="$(ip -4 route get 1.1.1.1 2>/dev/null | awk '{for (i=1;i<=NF;i++) if ($i=="src") print $(i+1)}' || true)"
# sin registro DNS, getent falla: no debe parar el script (se pregunta de nuevo en la siguiente ejecución)
ip_de() { getent ahostsv4 "$1" 2>/dev/null | awk 'NR==1{print $1}' || true; }
if [ ! -f "$cert" ]; then
  a="$(ip_de "$DOMINIO")"; w="$(ip_de "www.$DOMINIO")"
  if [ -n "$mi_ip" ] && [ "$a" = "$mi_ip" ] && [ "$w" = "$mi_ip" ]; then
    correo=(--register-unsafely-without-email)
    [ -n "$CERTBOT_EMAIL" ] && correo=(--email "$CERTBOT_EMAIL" --no-eff-email)
    extra=(); [ "$(ip_de "$PANEL")" = "$mi_ip" ] && extra=(-d "$PANEL")
    certbot certonly --webroot -w "$ACME" -d "$DOMINIO" -d "www.$DOMINIO" "${extra[@]}" \
      --agree-tos --non-interactive "${correo[@]}" \
      --deploy-hook "systemctl reload nginx"
    escribir_https
    nginx -t && systemctl reload nginx
    echo "HTTPS activo para $DOMINIO y www.$DOMINIO."
  else
    echo "AVISO: el DNS todavía no apunta aquí ($DOMINIO → ${a:-nada}, www → ${w:-nada}, este servidor → ${mi_ip:-?})."
    echo "       La web ya se ve por HTTP en http://${mi_ip:-IP-del-servidor}/ ."
    echo "       Cuando el DNS apunte a ${mi_ip:-este servidor}, vuelve a ejecutar este script para activar HTTPS."
  fi
fi
# panel.DOMINIO: se añade al certificado en cuanto su DNS apunta a este servidor
if [ -f "$cert" ] && ! cert_tiene "$PANEL"; then
  p="$(ip_de "$PANEL")"
  if [ -n "$mi_ip" ] && [ "$p" = "$mi_ip" ]; then
    correo=(--register-unsafely-without-email)
    [ -n "$CERTBOT_EMAIL" ] && correo=(--email "$CERTBOT_EMAIL" --no-eff-email)
    certbot certonly --webroot -w "$ACME" --cert-name "$DOMINIO" --expand \
      -d "$DOMINIO" -d "www.$DOMINIO" -d "$PANEL" \
      --agree-tos --non-interactive "${correo[@]}" \
      --deploy-hook "systemctl reload nginx"
    # la VPN IKEv2 usa el mismo certificado
    [ -x /etc/letsencrypt/renewal-hooks/deploy/ikorart-vpn.sh ] && /etc/letsencrypt/renewal-hooks/deploy/ikorart-vpn.sh
    escribir_https
    nginx -t && systemctl reload nginx
  else
    echo "AVISO: el panel aún no está en https://$PANEL : falta en el DNS un registro A «panel» → ${mi_ip:-IP-del-servidor} (ahora: ${p:-nada})."
    echo "       Cuando lo pongas, vuelve a ejecutar este script."
  fi
fi
# pedidos.DOMINIO (panel de los floristas): mismo certificado, en cuanto su DNS apunta a este servidor
if [ -f "$cert" ] && ! cert_tiene "$PEDIDOS"; then
  pe="$(ip_de "$PEDIDOS")"
  if [ -n "$mi_ip" ] && [ "$pe" = "$mi_ip" ]; then
    correo=(--register-unsafely-without-email)
    [ -n "$CERTBOT_EMAIL" ] && correo=(--email "$CERTBOT_EMAIL" --no-eff-email)
    certbot certonly --webroot -w "$ACME" --cert-name "$DOMINIO" --expand \
      -d "$DOMINIO" -d "www.$DOMINIO" -d "$PANEL" -d "$PEDIDOS" \
      --agree-tos --non-interactive "${correo[@]}" \
      --deploy-hook "systemctl reload nginx"
    [ -x /etc/letsencrypt/renewal-hooks/deploy/ikorart-vpn.sh ] && /etc/letsencrypt/renewal-hooks/deploy/ikorart-vpn.sh
    escribir_https
    nginx -t && systemctl reload nginx
  else
    echo "AVISO: el panel de floristas aún no está en https://$PEDIDOS : falta en el DNS un registro A «pedidos» → ${mi_ip:-IP-del-servidor} (ahora: ${pe:-nada})."
  fi
fi
cert_tiene "$PEDIDOS" && echo "Floristas: https://$PEDIDOS"
cert_tiene "$PANEL" && echo "Panel: https://$PANEL"
systemctl enable --now certbot.timer >/dev/null 2>&1 || true

# --------------------------------------------------------------- 8. clave de despliegue
paso "8/8 Clave de despliegue para GitHub Actions"
if [ ! -f /etc/ikorart/deploy_key ]; then
  ssh-keygen -q -t ed25519 -N '' -C "github-actions-ikorart" -f /etc/ikorart/deploy_key
fi
chmod 600 /etc/ikorart/deploy_key
install -d -o "$USUARIO" -g "$USUARIO" -m 700 "/home/$USUARIO/.ssh"
# «restrict» quita reenvíos y terminal; command= hace que esta clave SOLO pueda publicar, volver o ver el estado
printf 'command="/usr/local/bin/ikorart-deploy",restrict %s\n' "$(cat /etc/ikorart/deploy_key.pub)" \
  > "/home/$USUARIO/.ssh/authorized_keys"
chown "$USUARIO:$USUARIO" "/home/$USUARIO/.ssh/authorized_keys"
chmod 600 "/home/$USUARIO/.ssh/authorized_keys"

# --------------------------------------------------------------- publicación automática
# Cada 5 minutos el servidor mira GitHub: si main cambió, construye y publica solo.
# Funciona aunque GitHub Actions no tenga los secrets.
cat > /etc/systemd/system/ikorart-revisar.service <<EOF
[Unit]
Description=Ikorart: publicar si main cambió en GitHub
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
User=$USUARIO
Environment=HOME=/home/$USUARIO
ExecStart=/usr/local/bin/ikorart-deploy revisar
StandardOutput=append:/var/log/ikorart/deploy.log
StandardError=append:/var/log/ikorart/deploy.log
EOF
cat > /etc/systemd/system/ikorart-revisar.timer <<'EOF'
[Unit]
Description=Ikorart: revisar GitHub cada 5 minutos

[Timer]
OnBootSec=2min
OnUnitActiveSec=5min
RandomizedDelaySec=20s

[Install]
WantedBy=timers.target
EOF
systemctl daemon-reload
systemctl enable --now ikorart-revisar.timer >/dev/null
echo "Publicación automática: cada 5 minutos se revisa la rama $RAMA en GitHub."

# --------------------------------------------------------------- resumen
paso "Listo"
echo "Web publicada en: $(readlink -f "$WEB")"
echo
echo "Para GitHub Actions (Settings → Secrets and variables → Actions):"
echo "  · Secret VPS_DEPLOY_KEY: copia la clave privada con:  cat /etc/ikorart/deploy_key"
echo "    (hazlo tú en tu sesión SSH; este script no la muestra)."
echo "  · Secret VPS_KNOWN_HOSTS: esta línea (es pública):"
echo "      ${mi_ip:-IP} $(cut -d' ' -f1,2 /etc/ssh/ssh_host_ed25519_key.pub)"
echo "  · Variable VPS_HOST: ${mi_ip:-IP-del-servidor}"
echo "  · Variable PUBLICAR_EN_VPS: true   (apaga GitHub Pages y publica aquí)"
