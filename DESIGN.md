---
name: Ikorart — Estudio Floral
description: Floristería de noche parisina en vino profundo y champán, con una flor hecha de palabras.
colors:
  vino-fondo: "#2a0011"
  vino-profundo: "#1f000c"
  vino-marca: "#360016"
  vino-escena: "#2a0011"
  crema: "#f8e6d2"
  champan: "#e6cfa0"
  hoja-whatsapp: "#1f7a4a"
  dato-dorado: "#c4904a"
typography:
  display:
    fontFamily: "Instrument Serif, Times New Roman, serif"
    fontSize: "clamp(64px, 10.5vw, 160px)"
    fontWeight: 400
    lineHeight: 0.86
    letterSpacing: "-0.035em"
  headline:
    fontFamily: "Instrument Serif, Times New Roman, serif"
    fontSize: "clamp(40px, 5.4vw, 80px)"
    fontWeight: 400
    lineHeight: 0.98
    letterSpacing: "-0.025em"
  title:
    fontFamily: "Instrument Serif, Times New Roman, serif"
    fontSize: "clamp(28px, 2.4vw, 36px)"
    fontWeight: 400
    lineHeight: 1
  body:
    fontFamily: "Inter Variable, Inter, system-ui, sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.55
  label:
    fontFamily: "Inter Variable, Inter, system-ui, sans-serif"
    fontSize: "11px"
    fontWeight: 500
    lineHeight: 1.3
    letterSpacing: "0.18em"
rounded:
  base: "2px"
  none: "0px"
spacing:
  pad: "clamp(20px, 5vw, 72px)"
  section: "clamp(80px, 11vw, 160px)"
  max: "1320px"
components:
  button-primary:
    backgroundColor: "{colors.crema}"
    textColor: "{colors.vino-fondo}"
    typography: "{typography.label}"
    rounded: "{rounded.base}"
    padding: "0 22px"
    height: "48px"
  button-primary-hover:
    backgroundColor: "{colors.champan}"
    textColor: "{colors.vino-fondo}"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.crema}"
    typography: "{typography.label}"
    rounded: "{rounded.base}"
    padding: "0 22px"
    height: "48px"
  panel:
    backgroundColor: "{colors.vino-profundo}"
    textColor: "{colors.crema}"
    rounded: "{rounded.none}"
    padding: "clamp(22px, 2.6vw, 36px)"
  input-line:
    backgroundColor: "transparent"
    textColor: "{colors.crema}"
    typography: "{typography.body}"
    rounded: "{rounded.none}"
    height: "48px"
---

# Design System: Ikorart — Estudio Floral

## Overview

**Creative North Star: "Une boutique de nuit"**

Una floristería de barrio parisino vista de noche: vitrina en vino de marca, papel crema, filetes finos
y un solo detalle dorado en champán. Las fotos reales de los ramos son lo que se mira; la interfaz es
tipografía, aire y líneas de un píxel. Lo romántico vive en la portada, donde una flor hecha de palabras
se convierte en el isotipo de Ikorart, y en el champán de las palabras que siembra cada pedido o mensaje.

El catálogo es sobrio y funcional: nombre en serif, precio en champán, equivalente en bolívares en letra
pequeña y un enlace para pedir. Nada de cajas ni sombras alrededor de los ramos.

**Key Characteristics:**
- Tema oscuro siempre: vino de marca como fondo, crema para el texto, champán como único acento.
- Instrument Serif para la voz; Inter en versalitas espaciadas para rótulos y botones.
- Botones rectos y filetes de 1px; sin tarjetas con fondo ni bordes redondeados grandes.
- Mucho aire alrededor de fotos grandes en 4:5.

## Colors

Una noche de vino con un solo destello de champán.

### Primary
- **Champán** (#e6cfa0): precios, filtro y pestaña activos, rótulos del pie, palabras sembradas en la flor,
  hover de botones y selección de texto. Es el único acento.

### Neutral
- **Vino de fondo** (#160408): fondo de todas las páginas.
- **Vino profundo** (#1e060c): paneles de formulario (pedido, calculadora) y fondo de fotos al cargar.
- **Vino de marca** (#360016) y **vino de escena** (#2a0011): solo en la escena de la flor de la portada,
  con manchas difuminadas en #7a1838, #6b1a33 y #4d0a26.
- **Crema** (#f8e6d2): texto principal y botón primario. Texto secundario en crema al 68%;
  filetes en crema al 16% (normal) y al 32% (campos y botones fantasma).
- **Hoja WhatsApp** (#1f7a4a): solo el logo del botón flotante de WhatsApp.
- **Dorado de datos** (#c4904a): solo las marcas de las gráficas del panel privado (validado sobre el fondo vino; el champán se lee gris como dato).

### Named Rules
**The One Gold Rule.** El champán es el único color de acento. El rosa y el morado quedaron retirados:
las palabras sembradas son champán, nunca rosa.

## Typography

**Display Font:** Instrument Serif (con Times New Roman)
**Body Font:** Inter Variable (con system-ui)

**Character:** Una serif alta y estrecha con cursiva romántica, sobre un sans neutro que, en versalitas
espaciadas, da el aire de etiqueta de boutique.

### Hierarchy
- **Display** (400, clamp(64px, 10.5vw, 160px), 0.86): el título "El catálogo" y el titular de la portada.
- **Headline** (400, clamp(40px, 5.4vw, 80px), 0.98): títulos de sección (Por encargo, Formas de pago).
- **Title** (400, clamp(28px, 2.4vw, 36px), 1): nombres de ramo, pestañas de pago, filtros.
- **Body** (400, 16–18px, 1.55–1.65): textos de apoyo, máximo unos 54ch.
- **Label** (500, 10.5–11.5px, 0.16–0.18em, mayúsculas): botones, navegación, rótulos de campos, cantidad de flores.

### Named Rules
**The No Eyebrow Rule.** Ningún rótulo pequeño encima de un título: el título habla solo.
**The Tabular Price Rule.** Montos y tasas con cifras tabulares (`font-variant-numeric: tabular-nums`).

## Layout

Contenedor de 1320px con margen lateral clamp(20px, 5vw, 72px) y secciones separadas por
clamp(80px, 11vw, 160px). Encabezados de sección en dos columnas (título 4–7 partes, texto 5–8 partes)
que pasan a una columna bajo 900px. Catálogo en 3 columnas, 2 bajo 1080px y 1 bajo 560px.
La portada no muestra ramos: solo el titular y el botón Ver catálogo. La cabecera del catálogo es fija
(72px, 60px en móvil) con la tasa euro BCV siempre visible; la navegación se oculta bajo 900px.

## Elevation & Depth

Plano por defecto: la profundidad viene del tono (vino de marca → vino profundo) y de filetes de 1px, no de sombras.
Solo dos sombras: la ficha del ramo y el botón flotante, ambas difusas y desplazadas hacia abajo.

### Shadow Vocabulary
- **Ficha** (`box-shadow: 0 40px 80px -20px rgba(0, 0, 0, 0.6)`): el diálogo del ramo.
- **Flotante** (`box-shadow: 0 12px 28px -8px rgba(0, 0, 0, 0.55)`): botón de WhatsApp.

## Shapes

Esquinas casi rectas: 2px en botones, campos y botones de copiar; 0 en fotos, paneles y la ficha.
El único círculo es el botón de cerrar la ficha. Las fotos de los ramos siempre en 4:5 con `object-fit: cover`.

## Components

### Buttons
- **Shape:** casi rectos (2px), 48px de alto.
- **Primary:** fondo crema, texto vino de marca, versalitas Inter 11.5px con 0.18em.
- **Hover / Focus:** el fondo pasa a champán; la flecha SVG se desplaza 3px; foco con contorno champán de 1px.
- **Ghost:** borde crema al 45%, fondo transparente (en la escena de la flor, con un leve desenfoque).
- **Enlace de texto:** versalitas con subrayado de 1px que se dibuja al pasar el cursor.

### Cards / Containers
- **Escena:** todo bloque nuevo (preguntas frecuentes, Instagram, panel, página 404) va enmarcado como las tarjetas: filete de 1px, esquinas de 22px, fondo `rgba(31, 0, 12, 0.5)`, y aparece con un fundido corto al entrar en pantalla (desactivado con movimiento reducido).
- **Botón flotante de WhatsApp:** píldora (radio 999px) crema con el logo de WhatsApp en verde hoja; es la única píldora del sitio público además del precio de los ramos (el panel privado usa píldoras en sus filtros).
- **Ramo:** con marco de 1px y esquinas de 22px. Foto 4:5 con el precio en píldora vino con letra champán, abajo a la derecha de la foto, fila con nombre (serif), fila con flores y monto en Bs
  separada por un filete, y el enlace "Pedir este ramo".
- **Panel:** vino profundo con filete de 1px, sin esquinas; para el pedido y la calculadora.

### Inputs / Fields
- **Style:** solo una línea inferior en crema al 32%, fondo transparente, sin esquinas.
- **Focus:** la línea pasa a champán.
- **Disabled:** opacidad 40% (la calculadora sin tasa).

### Navigation
- Filtros del catálogo y pestañas de pago: texto serif con un subrayado champán que crece de izquierda
  a derecha en el elemento activo, con un contador pequeño en champán.

### Flor de palabras (signature)
Lienzo con cientos de palabras que forman una flor y, al bajar, el isotipo de Ikorart. La flor crece con el
negocio (semilla → tallo → hojas → capullo → flor) según las palabras sembradas sobre la meta; al completarse
estalla en polen y vuelve a semilla. Palabras base en crema; las sembradas por pedidos y mensajes en champán
(233, 207, 158). Abajo a la izquierda, una línea explica cómo crece; a la derecha, el contador «236/500».
Debajo de la portada, «Flores que crecieron»: un ramo de 12 lugares por fila (isotipo = flor completa,
aro de avance = la que crece, círculo punteado = por venir).

## Do's and Don'ts

### Do:
- **Do** usar champán (#e6cfa0) como único acento y crema (#f8e6d2) para el texto.
- **Do** mostrar siempre el precio en $ y, cuando haya tasa, su equivalente en Bs a tasa euro BCV.
- **Do** dejar que las fotos originales de la dueña ocupen el espacio, en 4:5 y sin marcos.
- **Do** usar flechas SVG de trazo fino, no caracteres ni emojis.

### Don't:
- **Don't** volver al rosa o morado en acentos ni en las palabras sembradas.
- **Don't** usar fondos claros: la dueña eligió el tema oscuro.
- **Don't** poner rótulos pequeños encima de los títulos ni numerar secciones.
- **Don't** quitar el marco de los ramos ni poner sombras sobre las fotos.
- **Don't** retocar las fotos para quitar manos u objetos.

## Sitio por páginas, menú y carga
- Páginas públicas: Inicio, Catálogo, Pagos y entrega, Cuidados, Reseñas, Preguntas. Todas comparten cabecera (`sitio.tsx`) con menú de tres rayas a pantalla completa (círculo que nace del botón, renglones escalonados 45 ms).
- Pantalla de carga solo en la primera página de cada visita: el isotipo se abre en barrido cónico con un aro champán, la frase «Preparando tus flores…» entra letra por letra y la salida abre un círculo que deja ver la página (en celular, fundido). Mínimo 1,5 s, máximo 3 s. La inyecta `vite.config.ts` en cada HTML.
- Reseñas: solo reales y moderadas desde el panel; estrellas en champán.
