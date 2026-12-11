#!/usr/bin/env python3
"""Ikorart · fotos que envía el asistente por WhatsApp (JPG, que WhatsApp muestra en todos los teléfonos).

Lee las fotos del catálogo (src/assets/ramos/*.webp) y la imagen para compartir (public/og-ikorart.jpg) y
escribe en public/bot/:
  ramos/<id>.jpg        foto del ramo (máx. 900 px) que el bot envía con su descripción
  ramos/<id>-mini.jpg   miniatura (96 px) que WhatsApp muestra mientras carga
  catalogo-mini.jpg     miniatura de la tarjeta «Ver catálogo»
Vuelve a ejecutarlo si cambias una foto: python3 scripts/fotos-bot.py  (necesita Pillow)
"""
from pathlib import Path
from PIL import Image

raiz = Path(__file__).resolve().parent.parent
destino = raiz / "public" / "bot"
(destino / "ramos").mkdir(parents=True, exist_ok=True)


def guardar(img, ruta, lado, calidad):
    img = img.convert("RGB")
    img.thumbnail((lado, lado), Image.LANCZOS)
    img.save(ruta, "JPEG", quality=calidad, optimize=True, progressive=True)


for f in sorted((raiz / "src" / "assets" / "ramos").glob("*.webp")):
    with Image.open(f) as img:
        guardar(img, destino / "ramos" / f"{f.stem}.jpg", 900, 82)
        guardar(img, destino / "ramos" / f"{f.stem}-mini.jpg", 96, 60)
with Image.open(raiz / "public" / "og-ikorart.jpg") as img:
    guardar(img, destino / "catalogo-mini.jpg", 300, 70)
print("listo:", ", ".join(sorted(p.name for p in (destino / "ramos").glob("*.jpg") if "-mini" not in p.name)))
