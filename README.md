# Ikorart — Estudio Floral

Página web de Ikorart, floristería en Valencia, Carabobo (Venezuela).

- Portada con la flor de palabras y dedicatorias ("Sembrar").
- Colección de 15 ramos, de menor a mayor precio, con ficha de pedido por WhatsApp.
- Pagos: Binance Pay, bolívares (Pago Móvil) y Zelle.
- Calculadora en bolívares a tasa euro del BCV (consultada automáticamente).

## Publicación

Página publicada: https://wilsongalan-07.github.io/Ikorart-web/

Cada cambio que se sube a la rama `main` se compila solo y se copia a la rama `gh-pages`,
que es la que publica GitHub Pages (ver `.github/workflows/pages.yml`).

## Editar datos

Precios, nombres, descripciones, contacto y datos de pago están en `src/ikorart.config.ts`.
Las fotos de los ramos están en `src/assets/ramos/`.

## Trabajar en la computadora

```bash
npm install
npm run dev      # vista de desarrollo
npm run build    # genera la carpeta dist/
```
