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
