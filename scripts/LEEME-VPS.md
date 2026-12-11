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
   - `A  @    85.208.159.174`
   - `A  www  85.208.159.174`
   - Borra los registros de GitHub Pages: los `A` 185.199.108–111.153, los `AAAA` 2606:50c0:… y el `CNAME www → wilsongalan-07.github.io`.

## 2. Reinstalar

Contabo → tu VPS → Reinstall → Ubuntu 24.04 → pega el contenido de `cloud-init.yaml` en «Cloud-Init».

Tarda unos 10 minutos. El registro queda en `/var/log/ikorart/setup.log`.

Si el DNS aún no apuntaba al servidor, la web se ve por `http://85.208.159.174/`. Cuando el DNS propague, entra por SSH y ejecuta:

```
bash /root/ikorart-scripts/setup.sh
```

Esa segunda pasada activa el HTTPS.

## 3. Conectar GitHub (publicación automática)

En GitHub: Ikorart-web → Settings → Secrets and variables → Actions.

**Secrets:**
- `VPS_DEPLOY_KEY`: en el servidor ejecuta `cat /etc/ikorart/deploy_key` y copia todo, incluidas las líneas BEGIN y END. No la pegues en ningún chat.
- `VPS_KNOWN_HOSTS`: la línea que imprime `setup.sh` al final, la que empieza con `85.208.159.174 ssh-ed25519`.

**Variables:**
- `VPS_HOST` = `85.208.159.174`
- `PUBLICAR_EN_VPS` = `true`. Esto apaga GitHub Pages y enciende la publicación en el VPS.

La clave de despliegue solo sirve para `publicar`, `volver` o `estado`. No abre una terminal.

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
| HTTP Injector / apps de túnel SSH | SSH | Host `85.208.159.174`, puerto `22` |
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
```

Seguridad:
- Las cuentas de túnel SSH no tienen terminal ni carpeta. El firewall no las deja llegar a servicios
  internos (base de datos, Studio, Docker); solo salen a internet. fail2ban bloquea a quien prueba
  contraseñas.
- Root sigue entrando solo con tu clave de Termius. El puerto 22 queda abierto porque lo usa HTTP Injector.
- Puertos: 22/tcp, 500 y 4500/udp (IKEv2), 51820/udp (WireGuard). Las reglas de salida a internet las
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
1. En el DNS del dominio, añade un registro **A**: nombre `panel`, valor `85.208.159.174`.
2. Cuando se propague (`getent hosts panel.ikorart.com` muestra la IP), ejecuta en el VPS:
   `cd /opt/ikorart && sudo -u ikorart git fetch -q origin main && sudo -u ikorart git reset -q --hard origin/main && bash scripts/setup.sh`
   El script añade panel.ikorart.com al certificado HTTPS y crea su configuración.

## Asistente nocturno de Instagram (IA local)

`bot-vps.sh` instala un bot que responde los mensajes directos de Instagram **solo en su horario**
(por defecto de 10 p. m. a 6 a. m., hora de Venezuela) con una IA que corre en el propio VPS
(**Ollama** con **qwen3:4b**). Sabe lo mismo que la web: catálogo con los cambios del panel, precios,
zonas de delivery, formas de pago y preguntas frecuentes, más el texto que se escriba en
**Panel → Asistente**. No inventa precios ni confirma pedidos: deriva al equipo por WhatsApp.

- Solo responde a quien escribe, nunca inicia conversaciones. Usa la API oficial de Instagram (Meta).
- Si alguien del equipo contesta desde Instagram, el bot se calla en esa conversación.
- Máximo 8 respuestas por cliente en 12 horas.
- Junta los mensajes seguidos del cliente (espera 8 s) y responde una vez.
- Las conversaciones se ven en Panel → Asistente.

```
bash /opt/ikorart/scripts/bot-vps.sh                 # instala o actualiza (swap, Ollama, modelo, tablas, servicio)
bash /opt/ikorart/scripts/bot-vps.sh instagram       # pegar la clave secreta de la app y el token (no se muestran)
bash /opt/ikorart/scripts/bot-vps.sh datos           # URL del webhook y token de verificación para Meta
bash /opt/ikorart/scripts/bot-vps.sh probar "¿Tienen girasoles?"
bash /opt/ikorart/scripts/bot-vps.sh estado | registro
bash /opt/ikorart/scripts/bot-vps.sh modelo qwen3:1.7b   # cambiar de modelo
```

Recursos: Ollama limitado a 4 de 6 núcleos y 7 GB; el modelo se carga al llegar un mensaje y se descarga
a los 5 minutos sin uso. Webhook público: solo `https://ikorart.com/instagram/webhook` (firmado por Meta);
el resto del bot escucha únicamente en 127.0.0.1. Secretos en `/etc/ikorart/bot.env` (root y el bot).
El token de Instagram se renueva solo cada semana. Cuando GitHub trae una versión nueva del bot, se reinicia solo.
