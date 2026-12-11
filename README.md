# Ikorart — Estudio Floral

Página web de Ikorart, floristería en Valencia, Carabobo (Venezuela).

Dos páginas:

- `index.html` — inicio: la flor de palabras, el botón **Ver catálogo**, redes y contacto.
  Las palabras sembradas se ven en champán y, con Supabase activado, se suman a una flor
  compartida por todos los visitantes que se reinicia al llegar a 1000 (ver `supabase/LEEME.md`).
- `catalogo.html` — catálogo de 15 ramos (de menor a mayor precio) con su equivalente en
  bolívares a tasa euro del BCV, encargos, formas de pago (Binance Pay, bolívares, Zelle),
  calculadora y formulario de pedido por WhatsApp.

## Publicación

Página publicada: https://wilsongalan-07.github.io/Ikorart-web/

Para que cada cambio en `main` se publique solo, en Settings → Pages → Source debe estar
seleccionado **GitHub Actions** (ver `.github/workflows/pages.yml`). La rama `gh-pages`
contiene una copia compilada que se usa si Source está en "Deploy from a branch".

## Editar datos

Precios, nombres, descripciones, contacto y datos de pago están en `src/ikorart.config.ts`.
Las fotos de los ramos están en `src/assets/ramos/`.

## Trabajar en la computadora

```bash
npm install
npm run dev      # vista de desarrollo
npm run build    # genera la carpeta dist/
```

## Extras

- `panel.html`: métricas privadas (no enlazado, sin indexar, con contraseña). Ver `supabase/LEEME.md`.
- `404.html`: página de error con enlaces al inicio y al catálogo.
- Últimas publicaciones de Instagram: pega la URL del feed de Behold en `INSTAGRAM_FEED` (`src/ikorart.config.ts`).
