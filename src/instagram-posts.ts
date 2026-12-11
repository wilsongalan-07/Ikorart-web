/**
 * Últimas publicaciones de @ikorart, guardadas dentro de la página (sin servicios externos).
 * Se actualizan leyendo la cuenta con Composio: las fotos se recortan a 640x640 en webp y se
 * reemplazan aquí y en src/assets/instagram/. Última actualización: 2026-12-10.
 */
import ig1 from './assets/instagram/ig-1.webp'
import ig2 from './assets/instagram/ig-2.webp'
import ig3 from './assets/instagram/ig-3.webp'
import ig4 from './assets/instagram/ig-4.webp'
import ig5 from './assets/instagram/ig-5.webp'
import ig6 from './assets/instagram/ig-6.webp'

export type PostIG = { id: string; img: string; enlace: string; video: boolean; texto: string; fecha: string }

export const POSTS_INSTAGRAM: PostIG[] = [
  { id: '1', img: ig1, enlace: "https://www.instagram.com/p/Dgx3mL1lHfy/", video: false, texto: "Hay momentos que se recuerdan por las flores que los acompañaron. Diseñamos cada ramo con rosas y girasoles seleccionados, un empaque cuidado al detalle y una dedicatoria hecha par", fecha: "2026-12-10" },
  { id: '2', img: ig2, enlace: "https://www.instagram.com/p/DfnxSHvOs7g/", video: false, texto: "No todas las flores dicen lo mismo.🌷 ¿Cuál de todas conecta más con lo que quieres transmitir hoy?✨", fecha: "2026-11-12" },
  { id: '3', img: ig3, enlace: "https://www.instagram.com/reel/DfiV4NBumYP/", video: true, texto: "En la oficina, en casa o donde sea que vayas... Las rosas de Ikorart siempre te acompañan. 🌸✨", fecha: "2026-11-09" },
  { id: '4', img: ig4, enlace: "https://www.instagram.com/p/DfiO2-POcav/", video: false, texto: "Listado de precios - ikorart", fecha: "2026-11-09" },
  { id: '5', img: ig5, enlace: "https://www.instagram.com/reel/DfIuMHep8VG/", video: true, texto: "Alguna vez te has preguntado por qué nos da tanta felicidad recibir flores de la nada? 🌸✨ No es solo por lo hermosas que son, es una reacción natural del cuerpo🫢 Las flores no nece", fecha: "2026-10-30" },
  { id: '6', img: ig6, enlace: "https://www.instagram.com/p/DfDOPlihlTu/", video: false, texto: "Agenda hoy", fecha: "2026-10-28" },
]
