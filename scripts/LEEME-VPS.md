# Ikorart en el VPS (Contabo)

Todo lo del servidor está en esta carpeta. Ninguna clave ni contraseña va en el repo.

| Archivo | Qué hace |
|---|---|
| `cloud-init.yaml` | Se pega en Contabo al reinstalar. Carga tu clave SSH y ejecuta `setup.sh`. |
| `setup.sh` | Prepara el servidor: firewall, fail2ban, SSH solo con clave, Nginx, Node 22, la web y HTTPS. Se puede repetir sin miedo. |
| `deploy.sh` | Publica la web: baja `main`, construye y cambia de versión sin cortes. Guarda las 5 últimas. |
| `../.github/workflows/deploy-vps.yml` | Al hacer push a `main`, entra al VPS con una clave limitada y ejecuta `deploy.sh`. |

## 1. Antes de reinstalar

1. **Clave SSH en el móvil.** En Termius: Keychain → Generate key → tipo ed25519. Copia la clave **pública** (empieza por `ssh-ed25519`).
2. Abre `cloud-init.yaml` y cambia la línea `ssh-ed25519 AAAA_PEGA_AQUI...` por tu clave pública.
3. Si quieres avisos de Let's Encrypt, pon tu correo en `CERTBOT_EMAIL=`; es opcional.
4. En el panel de Contabo cambia la contraseña de root.
5. **DNS** (donde compraste ikorart.com):
   - `A  @    IP-DEL-VPS`
   - `A  www  IP-DEL-VPS`
   - Borra los registros de GitHub Pages: los `A` 185.199.108–111.153, los `AAAA` 2606:50c0:… y el `CNAME www → wilsongalan-07.github.io`.

## 2. Reinstalar

Contabo → tu VPS → Reinstall → Ubuntu 24.04 → pega el contenido de `cloud-init.yaml` en «Cloud-Init».

Tarda unos 10 minutos. El registro queda en `/var/log/ikorart/setup.log`.

Si el DNS aún no apuntaba al servidor, la web se ve por `http://IP-DEL-VPS/`. Cuando el DNS propague, entra por SSH y ejecuta:

```
bash /root/ikorart-scripts/setup.sh
```

Esa segunda pasada activa el HTTPS.

## 3. Conectar GitHub (publicación automática)

En GitHub: Ikorart-web → Settings → Secrets and variables → Actions.

**Secrets:**
- `VPS_DEPLOY_KEY`: en el servidor ejecuta `cat /etc/ikorart/deploy_key` y copia todo, incluidas las líneas BEGIN y END. No la pegues en ningún chat.
- `VPS_KNOWN_HOSTS`: la línea que imprime `setup.sh` al final, la que empieza con `IP-DEL-VPS ssh-ed25519`.

**Variables:**
- `VPS_HOST` = `IP-DEL-VPS`
- `PUBLICAR_EN_VPS` = `true`. Esto apaga GitHub Pages y enciende la publicación en el VPS.

La clave de despliegue solo sirve para `publicar`, `volver` o `estado`. No abre una terminal.

## Si el repositorio de GitHub es privado

El servidor baja el código de GitHub. Con el repositorio privado necesita una **clave de solo lectura** (si no, `git`
pregunta «Username for https://github.com» y se queda esperando). Una sola vez, como root:

```bash
sudo -u ikorart ssh-keygen -q -t ed25519 -N '' -C vps-lectura -f /home/ikorart/.ssh/github_lectura
printf 'Host github.com\n  IdentityFile /home/ikorart/.ssh/github_lectura\n  IdentitiesOnly yes\n' | sudo -u ikorart tee -a /home/ikorart/.ssh/config >/dev/null
sudo -u ikorart sh -c 'ssh-keyscan -t ed25519 github.com >> /home/ikorart/.ssh/known_hosts 2>/dev/null'
cat /home/ikorart/.ssh/github_lectura.pub
```

En GitHub: Ikorart-web → Settings → **Deploy keys** → Add deploy key. Pega la línea que empieza con `ssh-ed25519`,
**sin** marcar «Allow write access». Luego:

```bash
sudo -u ikorart git -C /opt/ikorart remote set-url origin git@github.com:wilsongalan-07/Ikorart-web.git
sudo -u ikorart -H /usr/local/bin/ikorart-deploy publicar
```

## Órdenes útiles en el servidor

```
sudo -u ikorart ikorart-deploy estado     # versión publicada y guardadas
sudo -u ikorart ikorart-deploy volver     # vuelve a la versión anterior
sudo -u ikorart ikorart-deploy publicar   # publica main ahora
```

Si cambias `deploy.sh` en el repo, vuelve a ejecutar `setup.sh` para instalar la nueva versión.

## Después de cambiar el dominio

- Supabase → Authentication → URL Configuration:
  - Site URL: `https://ikorart.com/cuenta.html` (la web no indica otra dirección, así que los correos de confirmación vuelven aquí)
  - Redirect URLs: `https://ikorart.com/cuenta.html`
- Las direcciones de la web (config, sitemap, robots, canonical y og) ya usan `https://ikorart.com/`.

## Base de datos propia en el VPS (sin supabase.com)

`supabase-vps.sh` instala Supabase (software libre, self-hosted) en `/opt/supabase` y empieza **desde cero**:
carga todos los SQL de `supabase/` (tablas vacías, reglas y permisos), crea tu usuario administrador
(te pide correo y contraseña) y conecta la web. No usa supabase.com para nada. Un solo comando, como root:

```
cd /opt/ikorart && sudo -u ikorart git fetch -q origin main && sudo -u ikorart git reset -q --hard origin/main && bash scripts/supabase-vps.sh
```

- **Nada queda abierto a internet**: la base de datos y su panel solo escuchan en 127.0.0.1.
  La web usa `https://ikorart.com/rest/v1`, `/auth/v1` y `/storage/v1` a través de Nginx.
- **Panel de la base de datos (SQL Editor, tablas, usuarios)**: `cat /root/supabase-acceso.txt` dice el usuario,
  la contraseña y cómo abrir el túnel en Termius (Port Forwarding → Local, 8000 → 127.0.0.1:8000;
  luego `http://localhost:8000`).
- **Copias**: cada día a las 3:40 en `/var/backups/ikorart` (base de datos + fotos, 14 días).
  Para hacer una ahora: `/usr/local/sbin/ikorart-copia`.
- **Estado**: `cd /opt/supabase && docker compose ps` · registros: `docker compose logs --tail 50`.
- Se puede repetir el script: lo ya hecho no se rehace (no borra datos ni vuelve a pedir el usuario).

## Publicación automática

Cada 5 minutos el servidor revisa `main` en GitHub (`ikorart-revisar.timer`) y, si cambió, construye y
publica solo. No necesita los secrets de GitHub Actions. Registro: `/var/log/ikorart/deploy.log`.
Los cambios en `scripts/setup.sh` o `deploy.sh` sí necesitan volver a ejecutar `setup.sh`.

## VPN propia (usuario y contraseña, HTTP Injector y WireGuard)

`vpn-vps.sh` instala una VPN en el VPS. Con ella activa, todo el tráfico del dispositivo sale por el
servidor (tu IP pasa a ser la del VPS). Hay tres formas de conectarse:

| Dónde | Tipo | Datos |
|---|---|---|
| iPhone / iPad (Ajustes → General → VPN y gestión de dispositivos → VPN) | IKEv2 | Servidor `ikorart.com`, ID remoto `ikorart.com`, ID local vacío, autenticación «Nombre de usuario» |
| Android (Ajustes → Conexiones → Más ajustes → VPN) | IKEv2/IPSec MSCHAPv2 | Servidor `ikorart.com`, identificador IPSec `ikorart.com`, certificados del sistema |
| HTTP Injector / apps de túnel SSH | SSH | Host `IP-DEL-VPS`, puerto `22` |
| App WireGuard | WireGuard | Código QR |

El mismo **usuario y contraseña** sirve para IKEv2 y SSH. El script crea la contraseña (16 caracteres al
azar) y la muestra una sola vez en pantalla. En los ajustes del teléfono hay que poner el dominio, no la IP,
porque la VPN usa el mismo certificado de la web.

```
bash /opt/ikorart/scripts/vpn-vps.sh                       # instala todo y crea tu primer usuario
bash /opt/ikorart/scripts/vpn-vps.sh usuario NOMBRE        # otro usuario, o contraseña nueva para uno existente
bash /opt/ikorart/scripts/vpn-vps.sh quitar-usuario NOMBRE
bash /opt/ikorart/scripts/vpn-vps.sh usuarios              # lista y quién está conectado
bash /opt/ikorart/scripts/vpn-vps.sh datos                 # cómo se configura cada app
bash /opt/ikorart/scripts/vpn-vps.sh agregar iphone        # perfil WireGuard (QR)
bash /opt/ikorart/scripts/vpn-vps.sh qr ipad | lista | quitar iphone
bash /opt/ikorart/scripts/vpn-vps.sh ssh-solo-vpn          # root (tu clave) solo entra con la VPN activa
bash /opt/ikorart/scripts/vpn-vps.sh ssh-abierto           # deshace lo anterior
bash /opt/ikorart/scripts/vpn-vps.sh dns                   # estado del DNS sin publicidad (con prueba)
bash /opt/ikorart/scripts/vpn-vps.sh dns-lista             # actualiza ya la lista de bloqueo
bash /opt/ikorart/scripts/vpn-vps.sh permitir ejemplo.com  # deja pasar un dominio que la lista bloquea
bash /opt/ikorart/scripts/vpn-vps.sh quitar-permiso ejemplo.com
```

### DNS sin publicidad y sin bloqueos de la operadora

Con la VPN activa (IKEv2, WireGuard o HTTP Injector) el DNS es el del propio VPS, `10.53.53.53` (unbound):
- **Bloquea publicidad, rastreadores y malware** con la lista **Hagezi Pro** (~230 mil dominios, pocos
  falsos positivos). Se actualiza sola cada domingo; si la descarga falla o viene rara, se queda la anterior.
- **Sin bloqueos de la operadora:** las páginas se piden **cifradas (DNS sobre TLS)** a Quad9 y Cloudflare
  desde el VPS, y todo el tráfico sale por el VPS, así que CANTV, Movistar o Digitel no ven ni filtran qué
  páginas abres.
- Aunque un teléfono tenga otro DNS puesto (8.8.8.8, 1.1.1.1…), el puerto 53 se redirige a este. Los perfiles
  WireGuard viejos siguen sirviendo sin reescanear. El DNS cifrado «por fuera» (DoT en el 853 y DoH a Google,
  Cloudflare, Quad9, OpenDNS, AdGuard…) se corta dentro de la VPN, así el equipo vuelve solo al DNS de la VPN. En HTTP Injector pon DNS `10.53.53.53`.
- Para que el bloqueo funcione en el navegador, desactiva su «DNS seguro» propio (Chrome: Configuración →
  Privacidad → Usar DNS seguro → apagado) y en Android deja «DNS privado» en automático o desactivado.
- Si algo legítimo deja de abrir (un enlace de un anuncio, por ejemplo): `vpn-vps.sh permitir DOMINIO`.
- No guarda registro de lo que se consulta. Usa unos 110 MB de memoria. Solo responde a la VPN: el DNS del
  propio servidor (web, bot, Docker) no cambia.

Seguridad:
- Las cuentas de túnel SSH no tienen terminal ni carpeta. El firewall no las deja llegar a servicios
  internos (base de datos, Studio, Docker); solo salen a internet. fail2ban bloquea a quien prueba
  contraseñas.
- Root sigue entrando solo con tu clave de Termius. El puerto 22 queda abierto porque lo usa HTTP Injector.
- Puertos: 22/tcp, 500 y 4500/udp (IKEv2), 51820/udp (WireGuard). El DNS (53) no se abre a internet. Las reglas de salida a internet las
  pone el servicio `ikorart-vpn-red`.
- Contraseñas en `/etc/ikorart/vpn-usuarios` y `/etc/swanctl/conf.d/ikorart-usuarios.conf`; claves
  WireGuard en `/etc/wireguard`. Todo es solo de root; no se copia en el chat ni en el repo.
- El certificado se renueva solo: certbot lo copia a la VPN con un gancho.
- Si `ssh-solo-vpn` te deja fuera: consola VNC del panel de Contabo → `bash /opt/ikorart/scripts/vpn-vps.sh ssh-abierto`.

## Panel en panel.ikorart.com

El panel ya no está en ikorart.com: solo en **https://panel.ikorart.com** (mismo correo y contraseña).
En ikorart.com, `/panel` da «página no encontrada». El panel habla con la base de datos por su propio
dominio, y las fotos que subes siguen apareciendo en la web con la dirección de ikorart.com.

Para activarlo:
1. En el DNS del dominio, añade un registro **A**: nombre `panel`, valor `IP-DEL-VPS`.
2. Cuando se propague (`getent hosts panel.ikorart.com` muestra la IP), ejecuta en el VPS:
   `cd /opt/ikorart && sudo -u ikorart git fetch -q origin main && sudo -u ikorart git reset -q --hard origin/main && bash scripts/setup.sh`
   El script añade panel.ikorart.com al certificado HTTPS y crea su configuración.

## Asistente de WhatsApp e Instagram (menú, catálogo y comandas)

`bot-vps.sh` instala un bot que atiende **WhatsApp** e **Instagram** en el horario del panel (misma hora en
«Desde» y «Hasta» = todo el día), como el chat de una floristería, **sin IA** (`bot/respuestas.mjs`):

- **Saluda** según la hora («¡Buenas tardes, María! 🌸»), se presenta y muestra un **menú numerado**:
  catálogo, hacer un pedido, delivery, pagos, tasa del día, personalizados, cuidados, estado del pedido y
  hablar con una persona. El cliente responde con el número o escribe normal.
- **Catálogo** con su **tarjeta «Ver catálogo»** (en WhatsApp se toca y abre la web). Al nombrar un ramo
  envía su **foto** (`public/bot/ramos`, se regeneran con `python3 scripts/fotos-bot.py`) con descripción y
  precio en $ y Bs. Recomienda ramos por **ocasión** (amor, cumpleaños, mamá, grado, condolencias) o
  **presupuesto** («tengo $30»).
- **Comandas** paso a paso: ramo → color → pick-up o delivery (zona con su precio, dirección) → fecha →
  tarjeta → a nombre de quién → quién recibe → forma de pago → **resumen con total** ($ y Bs) → confirmar,
  cambiar algo o cancelar. Al confirmar da un **código** (#K7M2) y los datos para pagar; cuando el cliente
  envía la captura o la referencia, queda «pago por verificar». Se ven y se cambian en **Panel → Asistente →
  Comandas** (nueva, pago por verificar, confirmada, entregada, cancelada; con nota del equipo).
- **Lo que no sabe se lo pasa a una persona**: le dice al cliente que el equipo le escribe (en unos minutos
  si es horario de atención; si no, al abrir), lo pone en **«Esperan a una persona»** del panel y no insiste.
- **Avisos al equipo**: cada comanda nueva, comprobante o pedido de hablar con una persona llega al chat
  **«Tú»** (mensajes a ti mismo) del WhatsApp del negocio. Se apagan con `WA_AVISOS=0` en `/etc/ikorart/bot.env`.
- Delivery por zona, formas de pago con sus datos, **tasa euro del BCV del día** (DolarAPI, bcv.today,
  AllRatesToday o la página del BCV), horario, cuidados por flor y preguntas frecuentes, todo con los datos
  exactos de la web y los cambios del panel. Lo que el equipo escribe en **Panel → Asistente**
  («palabras: respuesta») tiene prioridad.

Los **botones** de verdad (los que muestran algunas empresas) solo existen en la API oficial de WhatsApp
Business (Meta); con la conexión de «dispositivo vinculado» se usan el menú numerado y la tarjeta de enlace.

**No usa la API de Meta.** Se conecta como lo haría una persona:

- **WhatsApp**: como un «dispositivo vinculado» (igual que WhatsApp Web), escaneando un QR desde el teléfono
  del negocio. El teléfono sigue funcionando normal y recibiendo notificaciones.
- **Instagram**: entra con usuario y contraseña una sola vez; la contraseña **no se guarda**, solo la sesión.

> **Aviso.** Las dos son conexiones **no oficiales**. WhatsApp e Instagram no las permiten en sus normas y
> pueden pedir verificación, cerrar la sesión o limitar la cuenta si la detectan como robot. Por eso el bot
> va despacio a propósito (abajo). Si te preocupa, las alternativas oficiales y sin riesgo son el **mensaje
> de ausencia** de WhatsApp Business (con horario) y las **respuestas automáticas** de Instagram.

Cómo evita parecer un robot:

- Solo trabaja en el horario del panel. Fuera de él no lee, no marca como leído y (Instagram) no hace
  ninguna petición.
- Solo responde a quien le escribe, en chats de una persona (nunca grupos, estados ni canales). Nunca
  inicia conversaciones ni envía nada masivo.
- Espera a que el cliente termine de escribir (2 a 4 s en WhatsApp), junta sus mensajes y responde una
  vez (unos 5 a 9 s en total en WhatsApp): marca como leído, espera unos segundos, aparece «escribiendo…» un rato acorde al largo y envía.
- Deja al menos 8 s entre respuestas, con un máximo de 60 (WhatsApp) y 40 (Instagram) por hora.
- Instagram se revisa cada 15 a 22 s (al azar), solo chats sin leer y solicitudes de mensaje, para responder
  en unos 20 s; mientras hay una conversación en curso (un pedido), cada 10 a 15 s. Si Instagram pide ir más
  despacio, el conector hace una pausa de 45 a 90 min solo. Para volver a ir despacio, en /etc/ikorart/bot.env:
  IG_REVISAR_MIN_S=120 e IG_REVISAR_MAX_S=300.
- No contesta mensajes viejos (de antes del horario) ni más de 60 veces al mismo cliente en 12 horas.
- Si alguien del equipo escribe en un chat desde el teléfono, el bot se calla ahí 12 horas.
- Si Instagram pide verificación o que vaya más despacio, se detiene solo y lo avisa en el panel.

```
bash /opt/ikorart/scripts/bot-vps.sh                   # instala o actualiza (tablas, conectores, servicios; quita la IA vieja)
bash /opt/ikorart/scripts/bot-vps.sh whatsapp          # vincular WhatsApp con un QR en la terminal
bash /opt/ikorart/scripts/bot-vps.sh whatsapp 58412…   # …o con un código de 8 letras (si el QR no se ve bien)
bash /opt/ikorart/scripts/bot-vps.sh instagram         # vincular Instagram (usuario, contraseña y código)
bash /opt/ikorart/scripts/bot-vps.sh desvincular whatsapp|instagram
bash /opt/ikorart/scripts/bot-vps.sh proxy-instagram   # opcional: proxy residencial/móvil para Instagram
bash /opt/ikorart/scripts/bot-vps.sh probar "hola" "1" "marquesa" "pedir"   # una charla de prueba
bash /opt/ikorart/scripts/bot-vps.sh estado | registro
bash /opt/ikorart/scripts/bot-vps.sh quitar-swap       # opcional: quita el swap de 4 GB que se creó para la IA
```

**Vincular WhatsApp:** en el teléfono del negocio, WhatsApp → Ajustes → Dispositivos vinculados →
Vincular un dispositivo, y escanea el QR de la terminal (en Termius, agranda la ventana o baja la letra).
Con el código: en la misma pantalla toca «Vincular con el número de teléfono» y escribe el código.

**Vincular Instagram:** la primera vez Instagram suele avisar en el teléfono de un inicio de sesión desde
otro lugar: toca **«Fui yo»**. Si pide un código por SMS o correo, la terminal lo pregunta. Si se repite
mucho, un proxy residencial o móvil de Venezuela (`proxy-instagram`) hace que la conexión parezca local.

Partes: el **núcleo** (`bot/ikorart-bot.mjs`, servicio `ikorart-bot`) decide qué responder; los
**conectores** (`bot/whatsapp`, servicio `ikorart-bot-whatsapp`; `bot/instagram`, servicio
`ikorart-bot-instagram`) hablan con cada red. Todo escucha solo en 127.0.0.1; nada se publica en internet.
Sesiones en `/var/lib/ikorart-bot`, claves en `/etc/ikorart/bot.env` (solo root y el bot); las
dependencias en `/opt/ikorart-bot`. Recursos: unos 200 MB de memoria en total y casi nada de procesador. Cuando GitHub trae una versión nueva del bot,
se reinicia solo. En el panel se ve si cada red está vinculada, y se puede apagar cada una por separado.

### Grupo de registro «Bot Registro Ikorart»

El bot manda al grupo de WhatsApp **Bot Registro Ikorart** cada comanda nueva (ordenada, con emojis), cada
pago por verificar, cada **venta realizada** y cada paso después (en preparación, en camino, entregado), y los
cancelados que ya se habían pagado. Quién pide una persona también sale.

**El equipo maneja los pedidos desde el grupo:** respondiendo al mensaje de la comanda con *pagado*,
*preparando*, *en camino*, *entregado* o *cancelado* (o escribiendo la palabra con el código: `pagado #AB12`).
El bot lo pasa al sistema, reacciona con ✅ y anuncia el nuevo estado. Lo demás que se escriba en el grupo lo
ignora. Cualquiera que esté en el grupo puede hacerlo: que sea solo del equipo.

**Al cliente** (a cualquier hora, si ese cliente nos escribió por WhatsApp): cuando el pedido queda pagado, la
confirmación (día y entrega); cuando se marca entregado, el agradecimiento («estuvimos y estaremos siempre a tu
orden») con el enlace para dejar su reseña. Estos dos salen aunque alguien del equipo haya escrito en ese
chat (son las únicas excepciones a la pausa de 12 horas). Para apagar ambos: `RESENA_AL_PAGAR=0`.
**Bienvenida:** a quien escribe por primera vez, aunque el bot esté fuera de su horario, le manda un saludo
con el enlace de la web (una sola vez). Para apagarlo: `BIENVENIDA=0`. Ambas en `/etc/ikorart/bot.env`.

**Consultas del panel (solo en el grupo, a cualquier hora):** escriban en el grupo *bot* (o *menú*) para ver
la lista. Entiende cosas como *resumen*, *ventas de hoy*, *ventas del mes pasado*, *¿cuántas personas han
entrado a la página?*, *inventario*, *¿cuántas rosas hay?*, *finanzas*, *pedidos* o *clientes*. Responde citando
la pregunta, con emojis y barras. Por privado, con los clientes, nunca da esta información. Si dice que no
tiene permiso para las visitas, corre `bash /opt/ikorart/scripts/negocio-vps.sh`. Para apagarlo:
`CONSULTAS_GRUPO=0`.

**Notas de voz (gratis, en el servidor):** `bash /opt/ikorart/scripts/voz-vps.sh` instala whisper.cpp con el modelo
«base» en español (cuantizado, unos 57 MB) y ffmpeg. Las notas de voz de los clientes se transcriben en el propio
VPS, sin servicios de pago ni enviar el audio a nadie, y el bot responde al texto como si lo hubieran escrito.
Si la nota tarda, el bot avisa «🎧 Estoy escuchando tu nota de voz». Si no está instalado, la nota se pasa al equipo
como antes. Para apagarlo: `bash /opt/ikorart/scripts/voz-vps.sh quitar`. En el grupo también se escuchan las notas del equipo: una nota de «pagado» o «cuánto es 35 dólares» se trata como si la hubieran escrito. Mientras transcribe usa unos 500 MB de
memoria como máximo, por eso el conector de WhatsApp pasa a un límite de 700 MB.
También contesta en el grupo lo que se le diría a un cliente: *precio del Granate*, *precios de rosas*,
*catálogo*, *delivery a Mañongo*, *zonas de delivery*, *datos de pago*, *pásame el pago móvil*, *tasa*, *cuánto es
25$ en bs*. **Calculadora:** *¿cuánto es 25$?*, *20$ + 3$*, *2 x 15$* responde el monto en bolívares a la
tasa euro BCV del día (la misma fuente que usa con los clientes) junto con los datos del Pago Móvil y el monto;
*1000 bs en $* calcula al revés. Y con *mándame la comanda* manda la planilla de pedido (sin citar) para reenviársela a un cliente.

Lo más seguro es darle el **enlace de invitación** del grupo: `bash /opt/ikorart/scripts/bot-vps.sh grupo`
y pegarlo (si el número del negocio no está en el grupo, entra solo con ese enlace). También sirve el
nombre exacto del grupo (no importan mayúsculas ni acentos); si no lo encuentra, el registro del bot
lista los grupos que ve ese número. En el grupo el bot solo escribe: no lee ni contesta. Si no encuentra el grupo, los avisos van
al chat «Tú». Para usar otro grupo: `WA_GRUPO_REGISTRO=Nombre del grupo` en `/etc/ikorart/bot.env`
(vacío = chat «Tú»); para no avisar cambios de pedidos: `REGISTRO_PEDIDOS=0`. Luego
`systemctl restart ikorart-bot ikorart-bot-whatsapp`.

## Negocio: pedidos, clientes, inventario y finanzas

`negocio-vps.sh` instala en la base de datos lo que usa **Panel → Negocio** (`supabase/negocio.sql`). Es seguro
repetirlo: no borra nada.

```bash
bash /opt/ikorart/scripts/negocio-vps.sh            # instala o actualiza (tablas, web y servicio de la copia)
bash /opt/ikorart/scripts/negocio-vps.sh estado     # cómo va la copia en Drive
```

- **Pedidos**: cada pedido con su código (#K7M2), cliente, ramo, color, cantidad, entrega (pick-up o delivery,
  zona, lo cobrado y lo pagado al motorizado), para qué día y hora, forma de pago (Pago Móvil, Zelle, Binance,
  efectivo en $ o Bs), monto en Bs y tasa, referencia, fecha del pedido, del pago y de la entrega, y su estado:
  pendiente, pago por verificar, pagado, preparando, en camino, entregado o cancelado (con el motivo).
  **Las comandas del bot entran solas** y los cambios de estado se reflejan en las dos partes.
- **Clientes**: se arman solos con los pedidos (por teléfono): compras, gastado, ramo favorito, último pedido.
  Las cuentas de clientes en la web siguen apagadas: esto es solo para el equipo.
- **Inventario**: cada flor tiene un **código** (ROS-ROJ = rosa roja, GIR-AMA = girasol…) con su stock, mínimo
  y costo. Cada ramo tiene una **receta** (Granate = 6 rosas). Cuando un pedido pasa a **pagado** (o más
  adelante), el inventario descuenta solo lo que lleva el ramo, del color pedido; si se cancela o se borra,
  lo devuelve. Compras, mermas y conteos se anotan en «Registrar en el inventario».
- **Finanzas**: semana, mes, año o un rango; ventas por día y por forma de pago, gastos por categoría,
  ganancia y su %, «en tablas» (punto de equilibrio), saldo de cada cuenta y el cierre de cada mes.

Todo se puede descargar en CSV (se abre en Excel o Google Sheets).

## Copia en Google Drive

Una **Hoja de cálculo en tu Drive** recibe cada 2 minutos pedidos, clientes, inventario, movimientos,
recetas, gastos y cuentas, y una pestaña **Resumen** que calcula cada mes con fórmulas de la propia hoja
(funciona aunque el servidor esté apagado). Si la página falla, anota en **«Pedidos sin web»** o **«Gastos sin
web»**: cuando el servidor vuelve, lo pasa solo a la web (descontando inventario) y marca la columna «Pasado a la
web». Las demás pestañas se reescriben completas en cada copia: no escribas en ellas.

Se instala una sola vez (desde el iPad sirve):

1. En Google Drive: **Nuevo → Hojas de cálculo de Google**. Nómbrala «Ikorart · Negocio».
2. **Extensiones → Apps Script**. Borra lo que haya y pega el script: en **Panel → Negocio → Finanzas →
   Copia en Google Drive → «Copiar el script»** (es el archivo `drive/ikorart-drive.gs`). Guarda.
3. Arriba elige la función **instalar** y pulsa **Ejecutar**. Google pide permiso: acepta (es tu propia hoja).
   El registro de abajo muestra la **CLAVE**. No la mandes por chat ni en capturas.
4. **Implementar → Nueva implementación → Aplicación web**. Ejecutar como: **Yo**. Quién tiene acceso:
   **Cualquier usuario**. Implementar y copia la URL (termina en `/exec`).
5. En el servidor:

```bash
bash /opt/ikorart/scripts/negocio-vps.sh drive          # pega la URL y la CLAVE (la clave no se ve al escribir)
bash /opt/ikorart/scripts/negocio-vps.sh drive-ahora    # copia ya y muestra el resultado
bash /opt/ikorart/scripts/negocio-vps.sh drive-quitar   # desconecta (la Hoja queda en tu Drive)
```

La URL y la clave quedan en `/etc/ikorart/negocio.env` (solo root y el servicio `ikorart-drive`). Si vuelves a
ejecutar «instalar» en la Hoja, la clave no cambia. «Cualquier usuario» solo permite **llamar** al script con la
clave; la Hoja sigue siendo privada de tu cuenta.

## La flor de la portada

La flor ya no recibe frases de visitantes: **crece con el negocio**. Cada pedido (de la web, del bot o del panel)
y cada cliente nuevo que escribe al bot siembra una palabra. Empieza como semilla, le sale el tallo, las hojas, el
capullo y se abre; al llegar a la meta (500 palabras) estalla, se guarda en **«Flores que crecieron»** (en el
inicio y en Panel → Jardín) y nace otra. Cada 12 flores forman un ramo: un nuevo comienzo para la floristería.
La meta, las flores por ramo y las palabras (sembrar a mano o borrar una) se cambian en **Panel → Jardín**.
Las palabras no llevan datos de clientes: de un pedido se siembra el nombre del ramo; de un mensaje, una
palabra cálida al azar.

## Ver los recursos de la VPS

Panel de colores con CPU, memoria, disco (y qué carpetas ocupan más), red,
servicios de Ikorart, contenedores, tamaño de la base de datos y procesos.
Solo lee, no cambia nada.

```
curl -fsSL https://raw.githubusercontent.com/wilsongalan-07/Ikorart-web/main/scripts/recursos.sh | sudo tee /usr/local/bin/recursos >/dev/null && sudo chmod +x /usr/local/bin/recursos
sudo recursos        # una vez
sudo recursos -w     # se actualiza cada 5 segundos (Ctrl+C para salir)
```
