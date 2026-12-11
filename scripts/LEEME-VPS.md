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

## VPN propia (WireGuard)

`vpn-vps.sh` instala una VPN en el VPS. Con ella activa, todo el tráfico del dispositivo sale por el
servidor (tu IP pasa a ser la del VPS) y entras por SSH a `10.66.66.1`. Cada dispositivo tiene su perfil
(una clave, no una contraseña) que se carga escaneando un código QR con la app **WireGuard**.

```
bash /opt/ikorart/scripts/vpn-vps.sh                 # instala y crea el perfil «ipad»
bash /opt/ikorart/scripts/vpn-vps.sh agregar iphone  # otro dispositivo
bash /opt/ikorart/scripts/vpn-vps.sh qr ipad         # volver a ver un QR
bash /opt/ikorart/scripts/vpn-vps.sh lista           # perfiles y última conexión
bash /opt/ikorart/scripts/vpn-vps.sh quitar iphone   # dar de baja un dispositivo
bash /opt/ikorart/scripts/vpn-vps.sh ssh-solo-vpn    # SSH solo por la VPN (hay que estar conectado por la VPN)
bash /opt/ikorart/scripts/vpn-vps.sh ssh-abierto     # volver a abrir el SSH público
```

Puerto: 51820/udp. Claves en `/etc/wireguard` (solo root). Si pierdes la VPN con el SSH cerrado:
consola VNC del panel de Contabo → `bash /opt/ikorart/scripts/vpn-vps.sh ssh-abierto`.
