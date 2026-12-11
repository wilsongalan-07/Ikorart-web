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

Página publicada: https://ikorart.com/

La web vive en el VPS. Cada cambio que llega a `main` se publica solo en unos 5 minutos
(temporizador `ikorart-revisar` en el servidor). Detalles en `scripts/LEEME-VPS.md`.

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

- `panel.html`: panel privado, servido solo en https://panel.ikorart.com (en ikorart.com da 404). Sin indexar y con contraseña.
- `404.html`: página de error con enlaces al inicio y al catálogo.
- Últimas publicaciones de Instagram: guardadas en `src/instagram-posts.ts` y `src/assets/instagram/`.
