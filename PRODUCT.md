# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
Personas en Valencia, Carabobo (Venezuela) que quieren regalar flores: cumpleaños, aniversarios,
San Valentín, Día de la Madre, bodas y eventos. Llegan sobre todo desde el teléfono (Instagram y
WhatsApp), eligen un ramo, ven el precio en dólares y en bolívares, y cierran el pedido por WhatsApp.

## Product Purpose
Página de Ikorart — Estudio Floral: mostrar el catálogo de ramos hechos a mano, dar el precio en $ y su
equivalente en Bs a tasa euro del BCV, explicar las formas de pago y llevar al cliente a WhatsApp con el
mensaje del pedido ya escrito. El éxito es un pedido confirmado por WhatsApp.

## Positioning
Una floristería que escribe la tarjeta por ti: la portada es una flor hecha de las palabras que la gente
dedica con flores, y cualquier visitante puede sembrar la suya en una flor compartida.

## Operating Context
- Pedidos y confirmación de disponibilidad por WhatsApp (+58 422-643 5674); Instagram @ikorart.
- Pagos: Binance Pay (USDT), bolívares por Pago Móvil (BDV) y Zelle (USD).
- Precios fijados en dólares; el monto en bolívares se calcula con la tasa euro del BCV del día.
- Publicada en GitHub Pages (repo Ikorart-web) y también entregada como .zip para cualquier hosting.

## Capabilities and Constraints
- Dos páginas: `index.html` (inicio con la flor de palabras) y `catalogo.html` (catálogo, encargos, pagos,
  calculadora y formulario de pedido).
- Catálogo de 15 ramos ordenados de menor a mayor precio; datos en `src/ikorart.config.ts`.
- Tasa euro BCV consultada en el navegador (DolarAPI, con respaldos) y guardada 30 minutos.
- La flor de palabras de la portada crece con el negocio: cada pedido y cada cliente nuevo que escribe siembra
  una palabra; a las 500 se completa, pasa a «Flores que crecieron» y nace otra. Los visitantes solo miran.
- Panel privado (panel.ikorart.com): pedidos, clientes, inventario por códigos con recetas, finanzas, y copia
  de todo en una Hoja de Google Drive.
- Sitio estático: sin servidor propio ni pagos en línea; todo pedido termina en WhatsApp.
- Idioma: español (Venezuela).

## Brand Commitments
- Nombre: Ikorart — Estudio Floral. Logos e isotipo en crema en `src/assets/`.
- Arquetipo romántico (Amante): voz cálida, serena, que ayuda a decir lo que se siente.
- Color de marca: vino/burdeos. La dueña eligió mantener el tema oscuro y un estilo de floristería parisina.
- Las palabras sembradas se muestran en color champán.
- Fotos de los ramos: las originales de la dueña, sin retoques que alteren la escena (se rechazó quitar las manos).
- Zelle se muestra solo con Zelle Tag y titular.

## Evidence on Hand
- 15 fotos reales de ramos en `src/assets/ramos/`.
- Sin testimonios, reseñas ni cifras de clientes: no inventarlos.

## Product Principles
1. Todo camino termina en un pedido por WhatsApp con el mensaje ya escrito.
2. El precio siempre claro: dólares primero, bolívares a tasa euro BCV al lado.
3. Las fotos reales mandan; la interfaz se aparta.
4. Lo romántico vive en la flor de palabras; el catálogo es sobrio y fácil de usar en el teléfono.
