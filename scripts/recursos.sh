#!/usr/bin/env bash
# recursos: panel de colores con el uso de la VPS (CPU, memoria, disco, red,
# contenedores, base de datos, servicios de Ikorart y procesos).
#   sudo recursos        una vez
#   sudo recursos -w     se actualiza cada 5 segundos (Ctrl+C para salir)
#   sudo recursos -w 10  cada 10 segundos
# Solo lee: no cambia nada ni muestra contraseñas.

set -u
export LC_ALL=C

R=$'\e[0m'; B=$'\e[1m'; D=$'\e[2m'
ROJO=$'\e[38;5;203m'; AMAR=$'\e[38;5;221m'; VERDE=$'\e[38;5;114m'
CIAN=$'\e[38;5;117m'; ROSA=$'\e[38;5;211m'; LILA=$'\e[38;5;141m'
CREMA=$'\e[38;5;223m'; GRIS=$'\e[38;5;245m'; VINO=$'\e[48;5;52m'

ANCHO=$(tput cols 2>/dev/null || echo 80); [ "$ANCHO" -gt 100 ] && ANCHO=100
BARRA=$(( ANCHO > 70 ? 26 : 16 ))

tiene() { command -v "$1" >/dev/null 2>&1; }

humano() { # bytes -> 1.2G
  awk -v b="${1:-0}" 'BEGIN{ split("B K M G T",u," "); i=1; while (b>=1024 && i<5){b/=1024;i++} printf (i==1?"%d%s":"%.1f%s"), b, u[i] }'
}

color_pct() { # % -> color
  local p=${1%.*}; p=${p:-0}
  if [ "$p" -ge 85 ]; then printf '%s' "$ROJO"; elif [ "$p" -ge 60 ]; then printf '%s' "$AMAR"; else printf '%s' "$VERDE"; fi
}

barra() { # porcentaje [ancho]
  local p=${1%.*} w=${2:-$BARRA} lleno vacio c
  p=${p:-0}; [ "$p" -gt 100 ] && p=100; [ "$p" -lt 0 ] && p=0
  lleno=$(( p * w / 100 )); vacio=$(( w - lleno )); c=$(color_pct "$p")
  printf '%s' "$c"; [ "$lleno" -gt 0 ] && printf '█%.0s' $(seq 1 $lleno)
  printf '%s' "$D$GRIS"; [ "$vacio" -gt 0 ] && printf '░%.0s' $(seq 1 $vacio); printf '%s' "$R"
}

titulo() { # icono texto color
  printf '\n%s%s %s %s%s\n' "$B" "$3" "$1" "$2" "$R"
  printf '%s' "$D$GRIS"; printf '─%.0s' $(seq 1 $(( ANCHO < 60 ? ANCHO : 60 ))); printf '%s\n' "$R"
}

fila() { # etiqueta porcentaje detalle
  printf '  %-9s %s %s%5s%%%s  %s%s%s\n' "$1" "$(barra "$2")" "$(color_pct "$2")$B" "$2" "$R" "$GRIS" "$3" "$R"
}

cabecera() {
  local host so up
  host=$(hostname 2>/dev/null)
  so=$( (. /etc/os-release 2>/dev/null && echo "$PRETTY_NAME") || uname -s)
  up=$(uptime -p 2>/dev/null | sed 's/^up //; s/weeks\?/sem/; s/days\?/d/; s/hours\?/h/; s/minutes\?/min/g')
  printf '%s%s  ✿ IKORART · recursos de la VPS  %s\n' "$VINO$B$CREMA" "" "$R"
  printf '  %s%s%s  %s·%s %s  %s·%s encendida %s  %s·%s %s\n' "$B$CREMA" "$host" "$R" "$GRIS" "$R" "$so" "$GRIS" "$R" "${up:-?}" "$GRIS" "$R" "$(date '+%d/%m %H:%M:%S')"
}

# ---------------------------------------------------------------- CPU
leer_cpu() { awk '/^cpu /{ t=0; for(i=2;i<=NF;i++) t+=$i; print t, $5+$6 }' /proc/stat; }

seccion_cpu() {
  local t1 i1 t2 i2 uso nucleos c1 c5 c15 modelo pc
  read -r t1 i1 < <(leer_cpu); sleep 0.6; read -r t2 i2 < <(leer_cpu)
  uso=$(( (100 * ( (t2-t1) - (i2-i1) )) / ( (t2-t1) > 0 ? (t2-t1) : 1 ) ))
  nucleos=$(nproc 2>/dev/null || echo 1)
  read -r c1 c5 c15 _ < /proc/loadavg
  modelo=$(awk -F': ' '/model name/{print $2; exit}' /proc/cpuinfo | sed 's/  */ /g' | cut -c1-40)
  titulo "⚡" "Procesador" "$AMAR"
  fila "Uso" "$uso" "$nucleos núcleos · ${modelo:-?}"
  pc=$(awk -v c="$c1" -v n="$nucleos" 'BEGIN{printf "%d", c*100/n}')
  fila "Carga" "$pc" "1 min $c1 · 5 min $c5 · 15 min $c15"
  if [ -r /sys/class/thermal/thermal_zone0/temp ]; then
    printf '  %-9s %s%s °C%s\n' "Temp." "$CIAN" "$(( $(cat /sys/class/thermal/thermal_zone0/temp) / 1000 ))" "$R"
  fi
}

# ---------------------------------------------------------------- memoria
seccion_memoria() {
  local tot dis st sf usado p ps cache
  eval "$(awk '/^MemTotal/{print "tot="$2} /^MemAvailable/{print "dis="$2} /^SwapTotal/{print "st="$2} /^SwapFree/{print "sf="$2} /^Cached/{print "cache="$2}' /proc/meminfo)"
  usado=$(( (tot - dis) * 1024 )); p=$(( (tot - dis) * 100 / tot ))
  titulo "🧠" "Memoria" "$LILA"
  fila "RAM" "$p" "$(humano $usado) de $(humano $((tot*1024))) · caché $(humano $((cache*1024)))"
  if [ "${st:-0}" -gt 0 ]; then
    ps=$(( (st - sf) * 100 / st ))
    fila "Swap" "$ps" "$(humano $(( (st-sf)*1024 ))) de $(humano $((st*1024)))"
  else
    printf '  %-9s %ssin swap%s\n' "Swap" "$GRIS" "$R"
  fi
}

# ---------------------------------------------------------------- disco
seccion_disco() {
  titulo "💾" "Disco" "$CIAN"
  df -P -B1 -x tmpfs -x devtmpfs -x squashfs -x overlay -x efivarfs 2>/dev/null | awk 'NR>1' | sort -u -k6,6 | while read -r _ total usado libre pct punto; do
    [ "$total" -lt 1073741824 ] && continue   # menos de 1 GB: no interesa
    fila "$(echo "$punto" | cut -c1-9)" "${pct%\%}" "$(humano "$usado") usados · $(humano "$libre") libres de $(humano "$total")"
  done

  if [ "$(id -u)" -eq 0 ]; then
    printf '\n  %s¿Qué ocupa espacio?%s\n' "$B$CREMA" "$R"
    local d tam max=1 lineas=()
    for d in /var/lib/docker /var/lib/postgresql /var/www /srv /opt /home /root /var/log /var/backups /var/cache /tmp; do
      [ -d "$d" ] || continue
      tam=$(timeout 8 du -sb "$d" 2>/dev/null | awk '{print $1}')
      [ -n "$tam" ] && [ "$tam" -gt 1048576 ] && lineas+=("$tam $d")
    done
    if [ ${#lineas[@]} -gt 0 ]; then
      max=$(printf '%s\n' "${lineas[@]}" | sort -rn | head -1 | awk '{print $1}')
      printf '%s\n' "${lineas[@]}" | sort -rn | while read -r tam d; do
        local p=$(( tam * 100 / max )) n=$(( tam * 18 / max ))
        [ "$n" -lt 1 ] && n=1
        printf '  %s%-20s%s %s' "$GRIS" "$d" "$R" "$ROSA"; printf '▬%.0s' $(seq 1 $n); printf '%s %s\n' "$R" "$(humano "$tam")"
      done
    fi
    if tiene journalctl; then
      local j; j=$(journalctl --disk-usage 2>/dev/null | grep -oE '[0-9.]+[KMGT]' | head -1)
      [ -n "$j" ] && printf '  %s%-20s%s %s\n' "$GRIS" "registros (journal)" "$R" "$j"
    fi
  else
    printf '  %s(corre con sudo para ver qué carpetas ocupan más)%s\n' "$GRIS" "$R"
  fi
}

# ---------------------------------------------------------------- red
seccion_red() {
  titulo "🌐" "Red" "$VERDE"
  local a b
  a=$(sed 1,2d /proc/net/dev | tr ':' ' ' | awk '$1!="lo" && $1!~/^(veth|br-|docker)/ {print $1, $2, $10}')
  sleep 1
  b=$(sed 1,2d /proc/net/dev | tr ':' ' ' | awk '$1!="lo" && $1!~/^(veth|br-|docker)/ {print $1, $2, $10}')
  join <(echo "$a" | sort) <(echo "$b" | sort) | while read -r iface rx1 tx1 rx2 tx2; do
    [ "$rx2" -eq 0 ] && [ "$tx2" -eq 0 ] && continue
    printf '  %s%-9s%s %s↓ %8s/s%s  %s↑ %8s/s%s   %stotal ↓ %s · ↑ %s%s\n' "$B" "$iface" "$R" \
      "$CIAN" "$(humano $((rx2-rx1)))" "$R" "$ROSA" "$(humano $((tx2-tx1)))" "$R" \
      "$GRIS" "$(humano "$rx2")" "$(humano "$tx2")" "$R"
  done
  if tiene ss; then
    local conex
    conex=$(ss -Htn state established 2>/dev/null | wc -l)
    printf '  %s%-9s%s %s%s conexiones abiertas%s · puertos públicos: %s%s%s\n' "$B" "TCP" "$R" "$VERDE" "$conex" "$R" "$AMAR" \
      "$(ss -Htln 2>/dev/null | awk '{print $4}' | grep -vE '^(127\.|\[::1\]|\[::ffff:127)' | sed 's/.*://' | sort -n | uniq | tr '\n' ' ')" "$R"
  fi
}

# ---------------------------------------------------------------- docker
seccion_docker() {
  tiene docker || return
  docker info >/dev/null 2>&1 || return
  titulo "🐳" "Contenedores (Supabase y otros)" "$CIAN"
  local tot_mem; tot_mem=$(awk '/^MemTotal/{print $2*1024}' /proc/meminfo)
  printf '  %s%-24s %-10s %8s %7s%s\n' "$GRIS" "CONTENEDOR" "" "RAM" "CPU" "$R"
  docker stats --no-stream --format '{{.Name}}|{{.CPUPerc}}|{{.MemUsage}}' 2>/dev/null | while IFS='|' read -r n cpu mem; do
    local m=${mem%% /*} b
    b=$(awk -v m="$m" 'BEGIN{ n=m+0; u=m; gsub(/[0-9.]/,"",u); f=1; if(u~/^K/)f=1024; if(u~/^M/)f=1048576; if(u~/^G/)f=1073741824; printf "%d", n*f }')
    echo "$b|$n|$cpu"
  done | sort -t'|' -k1 -rn | while IFS='|' read -r b n cpu; do
    local p=$(( b * 100 / tot_mem )) rel=$(( b * 100 / ${max_b:=$b} ))
    local ll=$(( rel / 10 )); [ "$ll" -lt 1 ] && ll=1
    printf '  %-24s %s%s%s%s%s' "$(echo "$n" | cut -c1-24)" "$LILA" "$(printf '█%.0s' $(seq 1 $ll))" "$D$GRIS" "$( [ $ll -lt 10 ] && printf '░%.0s' $(seq 1 $((10-ll))) )" "$R"
    printf ' %s%8s%s %s%7s%s\n' "$CREMA" "$(humano "$b")" "$R" "$(color_pct "${cpu%.*}")" "$cpu" "$R"
  done
  local paradas
  paradas=$(docker ps -a --filter status=exited --format '{{.Names}}' 2>/dev/null | tr '\n' ' ')
  [ -n "$paradas" ] && printf '  %s✗ detenidos:%s %s\n' "$ROJO" "$R" "$paradas"
  docker system df --format '{{.Type}}|{{.Size}}|{{.Reclaimable}}' 2>/dev/null | awk -F'|' -v g="$GRIS" -v r="$R" '
    { t=$1; sub(/Images/,"imágenes",t); sub(/Containers/,"contenedores",t); sub(/Local Volumes/,"volúmenes",t); sub(/Build Cache/,"caché",t)
      split($3,x," "); s = s (s?"  ·  ":"") t " " $2 (x[1]!="0B" ? " (se pueden liberar " x[1] ")" : "") }
    END { if (s) printf "  %sdisco de Docker: %s%s\n", g, s, r }'
}

# ---------------------------------------------------------------- base de datos
seccion_bd() {
  tiene docker || return
  local c
  c=$(docker ps --format '{{.Names}}' 2>/dev/null | grep -E '(^|-)db$|supabase-db' | head -1)
  [ -n "$c" ] || return
  local sql="select pg_database_size(current_database());
select n.nspname||'.'||c.relname, pg_total_relation_size(c.oid), coalesce(s.n_live_tup,0)
  from pg_class c join pg_namespace n on n.oid=c.relnamespace left join pg_stat_user_tables s on s.relid=c.oid
 where c.relkind='r' and n.nspname in ('public','storage','auth')
 order by 2 desc limit 8;
select count(*) from pg_stat_activity where state is not null;"
  local out
  out=$(docker exec -i "$c" psql -U postgres -d postgres -AtF'|' -q 2>/dev/null <<<"$sql") || return
  [ -n "$out" ] || return
  titulo "🗄 " "Base de datos (datos del negocio)" "$ROSA"
  local total conex
  total=$(echo "$out" | sed -n 1p); conex=$(echo "$out" | tail -1)
  printf '  %sTamaño total%s %s%s%s   %sconexiones activas%s %s\n' "$GRIS" "$R" "$B$CREMA" "$(humano "$total")" "$R" "$GRIS" "$R" "$conex"
  echo "$out" | sed '1d;$d' | while IFS='|' read -r t tam filas; do
    local n=$(( tam * 16 / (total > 0 ? total : 1) )); [ "$n" -lt 1 ] && n=1
    printf '  %-28s %s' "$(echo "$t" | sed 's/^public\.//' | cut -c1-28)" "$LILA"; printf '▬%.0s' $(seq 1 $n)
    printf '%s %s %s· %s filas%s\n' "$R" "$(humano "$tam")" "$GRIS" "$filas" "$R"
  done
}

# ---------------------------------------------------------------- servicios
seccion_servicios() {
  tiene systemctl || return
  local u estado unidades
  unidades=$(systemctl list-units --all --no-legend --plain 'ikorart*' nginx.service caddy.service docker.service 2>/dev/null | awk '$1 ~ /\./ {print $1}' | sort -u)
  [ -n "$unidades" ] || return
  titulo "🌸" "Servicios de Ikorart" "$ROSA"
  for u in $unidades; do
    estado=$(systemctl is-active "$u" 2>/dev/null)
    case "$estado" in
      active) printf '  %s●%s %-34s %sfuncionando%s' "$VERDE" "$R" "$u" "$VERDE" "$R" ;;
      inactive) if [[ "$u" == *.service ]] && echo "$unidades" | grep -qx "${u%.service}.timer"; then
                  printf '  %s◷%s %-34s %sespera su turno%s' "$CIAN" "$R" "$u" "$CIAN" "$R"
                else printf '  %s○%s %-34s %sapagado%s' "$GRIS" "$R" "$u" "$GRIS" "$R"; fi ;;
      failed) printf '  %s✗%s %-34s %sFALLÓ%s' "$ROJO" "$R" "$u" "$ROJO$B" "$R" ;;
      *) printf '  %s◐%s %-34s %s%s%s' "$AMAR" "$R" "$u" "$AMAR" "$estado" "$R" ;;
    esac
    if [[ "$u" == *.service ]] && [ "$estado" = active ]; then
      local mem; mem=$(systemctl show -p MemoryCurrent --value "$u" 2>/dev/null)
      [[ "$mem" =~ ^[0-9]+$ ]] && printf ' %s%s%s' "$GRIS" "$(humano "$mem")" "$R"
    fi
    echo
  done
  local timers
  timers=$(systemctl list-timers --all --no-legend 'ikorart*' 2>/dev/null | awk '{for(i=1;i<=NF;i++) if($i ~ /\.timer$/) print $i}')
  [ -n "$timers" ] && printf '  %srelojes: %s%s\n' "$GRIS" "$(echo "$timers" | tr '\n' ' ')" "$R"
  local fallidos; fallidos=$(systemctl --failed --no-legend --plain 2>/dev/null | awk '{print $1}' | tr '\n' ' ')
  [ -n "$fallidos" ] && printf '  %s⚠ con fallas en el sistema: %s%s%s\n    %sver por qué: journalctl -u NOMBRE -n 30%s\n' "$ROJO" "$B" "$fallidos" "$R" "$GRIS" "$R"
}

# ---------------------------------------------------------------- procesos
seccion_procesos() {
  titulo "🔥" "Lo que más consume ahora" "$AMAR"
  local n; n=$(nproc 2>/dev/null || echo 1)
  printf '  %s%-22s %6s %6s %8s%s\n' "$GRIS" "PROGRAMA" "CPU%" "MEM%" "RAM" "$R"
  top -b -n 2 -d 0.7 -w 200 2>/dev/null | awk -v n="$n" '
    /^top -/ { vuelta++ } vuelta==2 && $1 ~ /^[0-9]+$/ {
      res=$6; f=1; if (res ~ /m$/) f=1024; if (res ~ /g$/) f=1048576; r=res+0
      c[$12]+=$9/n; m[$12]+=$10; k[$12]+=r*f }
    END { for (x in m) printf "%s %.1f %.1f %d\n", x, c[x], m[x], k[x] }' | sort -k3 -rn | head -8 |
    while read -r p c m r; do
      printf '  %-22s %s%6s%s %s%6s%s %8s\n' "$(echo "$p" | cut -c1-22)" "$(color_pct "$c")" "$c" "$R" "$(color_pct "$m")" "$m" "$R" "$(humano $((r*1024)))"
    done
  printf '  %sCPU%% = parte de toda la máquina (%s núcleos), medida en este momento%s\n' "$GRIS" "$n" "$R"
}

pie() {
  printf '\n%s  verde: tranquilo · %samarillo: atento%s · %srojo: revisar%s' "$VERDE" "$AMAR" "$VERDE" "$ROJO" "$R"
  [ "${MIRAR:-0}" -gt 0 ] && printf '   %s(se actualiza cada %ss · Ctrl+C para salir)%s' "$GRIS" "$MIRAR" "$R"
  echo
}

todo() {
  cabecera; seccion_cpu; seccion_memoria; seccion_disco; seccion_red
  seccion_servicios; seccion_docker; seccion_bd; seccion_procesos; pie
}

MIRAR=0
if [ "${1:-}" = "-w" ]; then MIRAR=${2:-5}; fi

if [ "$MIRAR" -gt 0 ]; then
  trap 'tput cnorm 2>/dev/null; echo; exit 0' INT TERM
  tput civis 2>/dev/null
  while :; do
    salida=$(todo)
    printf '\e[H\e[2J%s\n' "$salida"
    sleep "$MIRAR"
  done
else
  todo
fi
