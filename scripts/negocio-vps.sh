#!/usr/bin/env bash
# Ikorart · negocio (pedidos, inventario, finanzas, la flor de la portada) y su copia en Google Drive
#
# Instala en el VPS:
#   · Las tablas del negocio en la base de datos (supabase/negocio.sql): pedidos, clientes, códigos de
#     flores con su stock, recetas de cada ramo, gastos, cuentas y las semillas de la flor de la portada.
#     Es seguro repetirlo: no borra nada.
#   · La copia en Google Drive: cada 2 minutos manda todo a una Hoja de cálculo y trae lo que el equipo
#     anotó a mano en «Pedidos sin web» y «Gastos sin web» (por si la página falla).
#
# Uso (como root):
#   bash negocio-vps.sh                instala o actualiza (tablas + servicio de la copia)
#   bash negocio-vps.sh drive          conecta la Hoja de Drive (pide la URL y la clave; no se muestran)
#   bash negocio-vps.sh drive-ahora    hace una copia ya y muestra el resultado
#   bash negocio-vps.sh drive-quitar   desconecta la Hoja (la Hoja queda en tu Drive)
#   bash negocio-vps.sh estado         cómo va la copia
#
# La URL y la clave de la Hoja van en /etc/ikorart/negocio.env (solo root y el servicio); nunca en el repo
# ni en el chat.

set -Eeuo pipefail
trap 'echo "ERROR en la línea $LINENO. Revisa el mensaje de arriba." >&2' ERR
[ "$(id -u)" -eq 0 ] || { echo "Ejecútalo como root." >&2; exit 1; }

APP=/opt/ikorart
USUARIO_APP=ikorart
USUARIO=ikorart-negocio
ENV=/etc/ikorart/negocio.env
SUPA=/opt/supabase
ESTADO_DIR=/var/lib/ikorart-negocio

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

actualizar_repo() {
  paso "Código del repositorio"
  sudo -u "$USUARIO_APP" git -C "$APP" fetch -q origin main
  sudo -u "$USUARIO_APP" git -C "$APP" reset -q --hard origin/main
  dice "Versión $(sudo -u "$USUARIO_APP" git -C "$APP" rev-parse --short HEAD)."
  sudo -u "$USUARIO_APP" -H /usr/local/bin/ikorart-deploy publicar >/dev/null 2>&1 || sudo -u "$USUARIO_APP" -H /usr/local/bin/ikorart-deploy publicar
  dice "Web publicada (panel con la pestaña Negocio y la flor nueva)."
}

base_de_datos() {
  paso "Tablas del negocio"
  local pw; pw="$(env_lee POSTGRES_PASSWORD "$SUPA/.env")"
  [ -n "$pw" ] || { echo "No encuentro la base de datos en $SUPA. Ejecuta antes supabase-vps.sh." >&2; exit 1; }
  docker exec -i -e PGPASSWORD="$pw" supabase-db psql -X -q -v ON_ERROR_STOP=1 -h localhost -U postgres < "$APP/supabase/negocio.sql"
  # el panel de floristas (pedidos.DOMINIO): cuentas de floristas, comisión y ramos por florista
  docker exec -i -e PGPASSWORD="$pw" supabase-db psql -X -q -v ON_ERROR_STOP=1 -h localhost -U postgres < "$APP/supabase/floristas.sql"
  docker exec -e PGPASSWORD="$pw" supabase-db psql -X -q -h localhost -U postgres -c "notify pgrst, 'reload schema'" >/dev/null || true
  dice "Pedidos, inventario, gastos, cuentas y semillas listos (solo el administrador los ve)."
  dice "Las comandas del bot pasan solas a Pedidos."
}

configuracion() {
  paso "Configuración de la copia"
  id "$USUARIO" >/dev/null 2>&1 || useradd --system --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin "$USUARIO"
  install -d -m 755 /etc/ikorart
  [ -f "$ENV" ] || { umask 077; : > "$ENV"; }
  chown root:"$USUARIO" "$ENV"; chmod 640 "$ENV"
  env_pon SUPABASE_URL "http://127.0.0.1:8000" "$ENV"
  env_pon SUPABASE_SERVICE_KEY "$(env_lee SERVICE_ROLE_KEY "$SUPA/.env")" "$ENV"
  env_pon ESTADO_DIR "$ESTADO_DIR" "$ENV"
  env_pon DATOS "/var/www/ikorart/actual/.bot/datos.json" "$ENV"
  dice "Datos en $ENV (solo root y el servicio)."
}

servicio() {
  paso "Servicio de la copia (cada 2 minutos)"
  chmod o+rx "$APP" "$APP/scripts"
  cat > /etc/systemd/system/ikorart-drive.service <<UNIT
[Unit]
Description=Ikorart: copia del negocio en Google Drive
After=network-online.target docker.service
Wants=network-online.target

[Service]
Type=oneshot
User=$USUARIO
EnvironmentFile=$ENV
ExecStart=/usr/bin/node $APP/scripts/drive-sync.mjs
TimeoutStartSec=170
StateDirectory=ikorart-negocio
StateDirectoryMode=0700
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
UNIT
  cat > /etc/systemd/system/ikorart-drive.timer <<UNIT
[Unit]
Description=Ikorart: copia del negocio en Google Drive cada 2 minutos

[Timer]
OnBootSec=1min
OnUnitInactiveSec=2min
AccuracySec=15s

[Install]
WantedBy=timers.target
UNIT
  systemctl daemon-reload
  systemctl enable --now ikorart-drive.timer >/dev/null
  if [ -n "$(env_lee DRIVE_URL "$ENV")" ]; then dice "Activo: la Hoja se actualiza cada 2 minutos."
  else dice "Listo, pero falta conectar la Hoja:  bash $0 drive"; fi
}

drive() {
  configuracion
  paso "Conectar la Hoja de Google Drive"
  dice "En la Hoja: Extensiones → Apps Script → Implementar → Gestionar implementaciones → copia la URL"
  dice "de la aplicación web (termina en /exec). La clave está en Ejecuciones → instalar → registro."
  local url clave
  read -r -p "   URL de la aplicación web: " url
  case "$url" in https://script.google.com/macros/s/*/exec) ;; *) echo "Esa URL no parece la de una aplicación web de Apps Script (…/exec)." >&2; exit 1 ;; esac
  read -r -s -p "   Clave (no se ve al escribir): " clave; echo
  [ "${#clave}" -ge 16 ] || { echo "La clave es muy corta: cópiala completa del registro de «instalar»." >&2; exit 1; }
  env_pon DRIVE_URL "$url" "$ENV"
  env_pon DRIVE_CLAVE "$clave" "$ENV"
  unset clave
  if systemd-run --quiet --wait --pipe --collect -p User="$USUARIO" -p EnvironmentFile="$ENV" /usr/bin/node "$APP/scripts/drive-sync.mjs" --probar; then
    dice "Conectada. Primera copia:"; drive_ahora
  else
    dice "La Hoja no respondió bien (arriba el motivo). Revisa la URL y la clave y repite: bash $0 drive"
  fi
}

drive_ahora() {
  [ -n "$(env_lee DRIVE_URL "$ENV")" ] || { echo "Falta conectar la Hoja: bash $0 drive" >&2; exit 1; }
  systemctl start ikorart-drive.service || true
  journalctl -u ikorart-drive -n 4 --no-pager -o cat | sed 's/^/   /'
}

drive_quitar() {
  paso "Desconectar la Hoja"
  sed -i -E '/^(DRIVE_URL|DRIVE_CLAVE)=/d' "$ENV"
  rm -f "$ESTADO_DIR/drive.json"
  dice "Desconectada. La Hoja sigue en tu Drive con la última copia."
}

# Cuenta de florista (pedidos.DOMINIO): crea el usuario en Supabase y lo marca como florista.
# La contraseña se escribe aquí, no se muestra ni se guarda en ningún archivo ni en el registro.
florista_cuenta() {
  paso "Cuenta de florista"
  local email nombre clave clave2 key pw tmp id
  read -rp "   Correo del florista: " email
  [[ "$email" =~ ^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$ ]] || { echo "   El correo no es válido." >&2; exit 1; }
  read -rp "   Nombre que sale en los ramos [Wilson]: " nombre
  nombre="${nombre:-Wilson}"
  [[ "$nombre" =~ ^[A-Za-zÁÉÍÓÚáéíóúÑñ][A-Za-zÁÉÍÓÚáéíóúÑñ\ ]{1,58}$ ]] || { echo "   El nombre solo puede tener letras y espacios." >&2; exit 1; }
  read -rsp "   Contraseña (no se muestra, mínimo 8): " clave; echo
  read -rsp "   Repite la contraseña: " clave2; echo
  [ "$clave" = "$clave2" ] || { echo "   Las contraseñas no coinciden. No se cambió nada." >&2; exit 1; }
  [ "${#clave}" -ge 8 ] || { echo "   La contraseña tiene que tener al menos 8 caracteres." >&2; exit 1; }
  key="$(env_lee SERVICE_ROLE_KEY "$SUPA/.env")"
  pw="$(env_lee POSTGRES_PASSWORD "$SUPA/.env")"
  [ -n "$key" ] && [ -n "$pw" ] || { echo "   No encuentro la base de datos en $SUPA." >&2; exit 1; }
  tmp="$(mktemp -d)"; chmod 700 "$tmp"
  trap 'rm -rf "$tmp"' RETURN
  # la clave de servicio va en un archivo temporal que solo puede leer root
  printf 'header = "apikey: %s"\nheader = "Authorization: Bearer %s"\nheader = "Content-Type: application/json"\n' "$key" "$key" > "$tmp/cab"
  chmod 600 "$tmp/cab"
  CORREO="$email" CLAVE="$clave" python3 -c 'import json,os; print(json.dumps({"email": os.environ["CORREO"], "password": os.environ["CLAVE"], "email_confirm": True}))' > "$tmp/nuevo.json"
  chmod 600 "$tmp/nuevo.json"
  local url="https://ikorart.com/auth/v1/admin/users"
  local codigo
  codigo="$(curl -s -o "$tmp/resp.json" -w '%{http_code}' -K "$tmp/cab" -X POST "$url" --data-binary @"$tmp/nuevo.json")"
  if [ "$codigo" = "422" ] || [ "$codigo" = "400" ]; then
    # ya existe: se cambia su contraseña
    id="$(docker exec -i -e PGPASSWORD="$pw" supabase-db psql -X -A -t -h localhost -U postgres -v correo="$email" 2>/dev/null <<'SQL' | tr -d ' \r\n'
select id from auth.users where email = :'correo';
SQL
)"
    [ -n "$id" ] || { echo "   Supabase no creó la cuenta (código $codigo). Revisa el correo." >&2; exit 1; }
    codigo="$(curl -s -o "$tmp/resp.json" -w '%{http_code}' -K "$tmp/cab" -X PUT "$url/$id" --data-binary @"$tmp/nuevo.json")"
  fi
  case "$codigo" in
    200|201) dice "Cuenta lista en Supabase." ;;
    *) echo "   Supabase respondió $codigo. No se marcó como florista." >&2; exit 1 ;;
  esac
  unset clave clave2
  docker exec -i -e PGPASSWORD="$pw" supabase-db psql -X -q -v ON_ERROR_STOP=1 -h localhost -U postgres -v correo="$email" -v nombre="$nombre" <<'SQL'
insert into public.floristas (id, nombre)
select id, :'nombre' from auth.users where email = :'correo'
on conflict (id) do update set nombre = excluded.nombre;
SQL
  dice "Listo: $nombre ($email) ya puede entrar a pedidos.ikorart.com. La contraseña no se mostró ni se guardó."
  dice "Para que el dominio funcione: DNS «pedidos» y luego bash $0 y bash /opt/ikorart/scripts/setup.sh"
}

estado() {
  printf '== %-22s %s\n' "copia (cada 2 min)" "$(systemctl is-active ikorart-drive.timer || true)"
  [ -n "$(env_lee DRIVE_URL "$ENV")" ] && dice "Hoja conectada." || dice "Hoja sin conectar (bash $0 drive)."
  systemctl list-timers ikorart-drive.timer --no-pager 2>/dev/null | sed -n 2p | sed 's/^/   próxima: /'
  echo "== Últimas vueltas"; journalctl -u ikorart-drive -n 6 --no-pager -o cat | sed 's/^/   /'
}

orden="${1:-}"
case "$orden" in
  "")
    actualizar_repo; base_de_datos; configuracion; servicio
    paso "Siguiente paso"
    dice "Panel → Negocio: pedidos, clientes, inventario y finanzas."
    dice "Revisa en Inventario los códigos y el stock inicial (Conteo) antes de vender."
    [ -n "$(env_lee DRIVE_URL "$ENV")" ] || dice "Copia en Drive: sigue scripts/LEEME-VPS.md («Copia en Google Drive») y luego  bash $0 drive" ;;
  drive)         drive ;;
  drive-ahora)   drive_ahora ;;
  drive-quitar)  drive_quitar ;;
  florista)      florista_cuenta ;;
  estado)        estado ;;
  *) echo "Orden desconocida: $orden. Las opciones están al principio de $0" >&2; exit 2 ;;
esac
