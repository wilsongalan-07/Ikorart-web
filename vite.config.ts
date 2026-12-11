import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

// https://vite.dev/config/
// base './': los enlaces son relativos a la raíz del sitio.
// Páginas públicas: inicio, catálogo, pagos, cuidados, reseñas y preguntas.
// panel.html es privado (métricas, catálogo y reseñas), sin enlaces ni indexación.
const PUBLICAS = ['index', 'catalogo', 'pagos', 'cuidados', 'resenas', 'preguntas']

/* Transición entre páginas: va en el <head> para que el navegador la lea antes del primer dibujo. */
const TRANSICION = `
      @view-transition { navigation: auto; }
      ::view-transition-old(root) { animation: ik-vt-out 0.22s cubic-bezier(0.4, 0, 1, 1) both; }
      ::view-transition-new(root) { animation: ik-vt-in 0.5s cubic-bezier(0.16, 1, 0.3, 1) 0.06s both; }
      @keyframes ik-vt-out { to { opacity: 0; transform: scale(0.985); filter: blur(4px); } }
      @keyframes ik-vt-in { from { opacity: 0; transform: translateY(22px); filter: blur(6px); } }
      @media (max-width: 700px) {
        @keyframes ik-vt-out { to { opacity: 0; transform: scale(0.99); } }
        @keyframes ik-vt-in { from { opacity: 0; transform: translateY(16px); } }
      }
      @media (prefers-reduced-motion: reduce) {
        ::view-transition-old(root) { animation: ik-vt-fade-out 0.15s ease both; }
        ::view-transition-new(root) { animation: ik-vt-fade-in 0.2s ease both; }
      }
      @keyframes ik-vt-fade-out { to { opacity: 0; } }
      @keyframes ik-vt-fade-in { from { opacity: 0; } }
      html { background: #2a0011; }`

/* Pantalla de carga: el isotipo se abre como una flor y aparece la frase letra por letra.
   Solo en la primera página de cada visita; sin JavaScript no aparece. */
const isotipo = `data:image/webp;base64,${readFileSync(resolve(import.meta.dirname, 'src/assets/isotipo-carga.webp')).toString('base64')}`
const FRASE = 'Preparando tus flores'
const letrasDe = (frase: string) => [...frase].map((c, i) => (c === ' ' ? ' ' : `<span style="--i:${i}">${c}</span>`)).join('')

const CARGA_CSS = `
      #ik-carga { display: none; }
      @property --ikc-a { syntax: '<angle>'; inherits: false; initial-value: 0deg; }
      @property --ikc-r { syntax: '<length-percentage>'; inherits: false; initial-value: 0%; }
      @font-face { font-family: 'Instrument Serif'; font-style: italic; font-weight: 400; font-display: swap;
        src: url(./fonts/instrument-serif-latin-400-italic.woff2) format('woff2'); }
      .ik-cargando, .ik-cargando body { overflow: hidden; }
      .ik-cargando #ik-carga {
        display: grid; place-items: center; position: fixed; inset: 0; z-index: 2147483000;
        background: radial-gradient(70% 55% at 50% 44%, #4b0b24 0%, #2a0011 58%, #1a000a 100%);
        color: #f8e6d2; touch-action: none;
      }
      .ikc-in { display: grid; justify-items: center; gap: 30px; transform: translateY(-2vh); }
      .ikc-flor { position: relative; width: min(128px, 30vw); aspect-ratio: 1; }
      .ikc-flor::before { content: ''; position: absolute; inset: -60%; border-radius: 50%;
        background: radial-gradient(closest-side, rgba(230, 207, 160, 0.22), transparent);
        animation: ikc-halo 1.6s cubic-bezier(0.16, 1, 0.3, 1) both, ikc-late 2.4s ease-in-out 1.6s infinite; }
      .ikc-flor img { position: relative; display: block; width: 100%; height: 100%;
        -webkit-mask: conic-gradient(from -90deg, #000 calc(var(--ikc-a) - 50deg), transparent var(--ikc-a));
        mask: conic-gradient(from -90deg, #000 calc(var(--ikc-a) - 50deg), transparent var(--ikc-a));
        animation: ikc-abre 1.15s cubic-bezier(0.16, 1, 0.3, 1) 0.05s both; }
      .ikc-aro { position: absolute; inset: -22%; width: 144%; height: 144%; overflow: visible; }
      .ikc-aro circle { fill: none; stroke: #e6cfa0; stroke-width: 0.6; stroke-opacity: 0.55; stroke-dasharray: 302;
        stroke-dashoffset: 302; transform: rotate(-90deg); transform-origin: 50% 50%;
        animation: ikc-aro 1.3s cubic-bezier(0.65, 0, 0.35, 1) 0.15s both; }
      .ikc-frase { margin: 0; font: italic 400 clamp(22px, 4.4vw, 30px)/1.1 'Instrument Serif', 'Times New Roman', serif;
        letter-spacing: 0.01em; white-space: nowrap; }
      .ikc-frase span { display: inline-block; animation: ikc-letra 0.7s cubic-bezier(0.16, 1, 0.3, 1) both;
        animation-delay: calc(0.42s + var(--i) * 26ms); }
      .ikc-frase b { font-weight: 400; display: inline-block; animation: ikc-punto 1.2s ease-in-out infinite both; }
      .ikc-frase b:nth-child(2) { animation-delay: 0.15s; } .ikc-frase b:nth-child(3) { animation-delay: 0.3s; }
      .ikc-marca { margin: 0; font: 500 10px/1 system-ui, sans-serif; letter-spacing: 0.32em; text-transform: uppercase;
        color: #e6cfa0; opacity: 0.7; animation: ikc-sube 0.8s cubic-bezier(0.16, 1, 0.3, 1) 0.95s both; }
      @keyframes ikc-abre { from { --ikc-a: 0deg; transform: rotate(-80deg) scale(0.72); filter: blur(6px); opacity: 0.3; }
        65% { filter: blur(0); opacity: 1; } to { --ikc-a: 420deg; transform: none; } }
      @keyframes ikc-halo { from { opacity: 0; transform: scale(0.6); } }
      @keyframes ikc-late { 50% { opacity: 0.6; transform: scale(1.06); } }
      @keyframes ikc-aro { to { stroke-dashoffset: 0; } }
      @keyframes ikc-letra { from { opacity: 0; transform: translateY(0.45em); filter: blur(4px); } }
      @keyframes ikc-punto { 0%, 100% { opacity: 0.25; } 50% { opacity: 1; } }
      @keyframes ikc-sube { from { opacity: 0; transform: translateY(6px); } }
      /* salida: la flor crece y se abre un círculo desde el centro que deja ver la página */
      .ik-carga-sale #ik-carga {
        -webkit-mask: radial-gradient(circle at 50% 44%, transparent var(--ikc-r), #000 calc(var(--ikc-r) + 1px));
        mask: radial-gradient(circle at 50% 44%, transparent var(--ikc-r), #000 calc(var(--ikc-r) + 1px));
        animation: ikc-iris 0.7s cubic-bezier(0.7, 0, 0.3, 1) 0.12s both; }
      .ik-carga-sale .ikc-in { animation: ikc-va 0.45s cubic-bezier(0.4, 0, 1, 1) both; }
      @keyframes ikc-iris { to { --ikc-r: 75%; } }
      @keyframes ikc-va { to { opacity: 0; transform: translateY(-2vh) scale(1.12); filter: blur(6px); } }
      @media (max-width: 700px) {
        .ik-carga-sale #ik-carga { -webkit-mask: none; mask: none; animation: ikc-fuera 0.5s ease 0.15s both; }
        @keyframes ikc-va { to { opacity: 0; transform: translateY(-2vh) scale(1.08); } }
      }
      @keyframes ikc-fuera { to { opacity: 0; } }
      @media (prefers-reduced-motion: reduce) {
        .ikc-flor img, .ikc-flor::before, .ikc-aro circle, .ikc-frase span, .ikc-frase b, .ikc-marca { animation: ikc-fade 0.3s ease both; }
        .ikc-flor img { -webkit-mask: none; mask: none; } .ikc-aro circle { stroke-dashoffset: 0; }
        .ik-carga-sale #ik-carga { -webkit-mask: none; mask: none; animation: ikc-fuera 0.25s ease both; }
        .ik-carga-sale .ikc-in { animation: none; }
      }
      @keyframes ikc-fade { from { opacity: 0; } }`

/* Mi cuenta muestra la flor en cada visita y espera a tener los datos del cliente (evento ik:cuenta-lista). */
type Carga = { frase: string; siempre?: boolean; esperar?: string; min?: number; max?: number }
const CARGA: Record<string, Carga> = {
  cuenta: { frase: 'Abriendo tu cuenta', siempre: true, esperar: 'ik:cuenta-lista', min: 1300, max: 5000 },
}
const cargaDe = (pagina: string): Carga => CARGA[pagina] ?? { frase: FRASE }

const cargaJs = ({ siempre = false, esperar = '', min = 1500, max = 3000 }: Carga) => `(function () {
  var d = document.documentElement, k = 'ikorart:carga';
  try { if (sessionStorage.getItem(k) && !${siempre}) return; sessionStorage.setItem(k, '1'); } catch (e) { return; }
  d.classList.add('ik-cargando');
  var t0 = Date.now(), r = matchMedia('(prefers-reduced-motion: reduce)').matches, min = r ? 500 : ${min}, hecho = false;
  var falta = ${esperar ? 2 : 1};
  function fin() {
    if (hecho) return; hecho = true;
    d.classList.add('ik-carga-sale');
    window.dispatchEvent(new Event('ik:listo'));
    setTimeout(function () { d.classList.remove('ik-cargando', 'ik-carga-sale'); var el = document.getElementById('ik-carga'); if (el) el.remove(); }, r ? 260 : 860);
  }
  function listo() { if (--falta > 0) return; setTimeout(fin, Math.max(0, min - (Date.now() - t0))); }
  ${esperar ? `addEventListener('${esperar}', listo, { once: true });` : ''}
  if (document.readyState === 'complete') listo(); else addEventListener('load', listo);
  setTimeout(fin, ${max});
})();`

const cargaHtml = (frase: string) => `
    <div id="ik-carga" aria-hidden="true">
      <div class="ikc-in">
        <div class="ikc-flor">
          <svg class="ikc-aro" viewBox="0 0 100 100"><circle cx="50" cy="50" r="48" /></svg>
          <img src="${isotipo}" alt="" width="220" height="216" />
        </div>
        <p class="ikc-frase">${letrasDe(frase)}<b>.</b><b>.</b><b>.</b></p>
        <p class="ikc-marca">Ikorart · Estudio floral</p>
      </div>
    </div>`

function cabeza(): Plugin {
  return {
    name: 'ikorart-cabeza',
    transformIndexHtml: {
      order: 'pre',
      handler(html, ctx) {
        const nombre = ctx.filename.split(/[\\/]/).pop()!.replace(/\.html$/, '')
        const publica = PUBLICAS.includes(nombre)
        const estilo = `    <style>${TRANSICION}${publica ? CARGA_CSS : ''}\n    </style>\n`
        const script = publica ? `    <script>${cargaJs(cargaDe(nombre))}</script>\n` : ''
        html = html.replace('</head>', `${estilo}${script}  </head>`)
        if (publica) html = html.replace(/<body([^>]*)>/, `<body$1>${cargaHtml(cargaDe(nombre).frase)}`)
        return html
      },
    },
  }
}

/** Direcciones limpias también en local (npm run dev / preview): /catalogo sirve catalogo.html, como Nginx. */
function limpias(): Plugin {
  const reescribir = (raiz: string) => (req: { url?: string }, _res: unknown, next: () => void) => {
    const m = req.url?.match(/^\/([a-z0-9-]+)(\?.*)?$/)
    if (m && existsSync(resolve(raiz, `${m[1]}.html`))) req.url = `/${m[1]}.html${m[2] ?? ''}`
    next()
  }
  return {
    name: 'ikorart-limpias',
    configureServer: (s) => { s.middlewares.use(reescribir(s.config.root)) },
    configurePreviewServer: (s) => { s.middlewares.use(reescribir(resolve(s.config.root, s.config.build.outDir))) },
  }
}

export default defineConfig({
  base: './',
  plugins: [react(), cabeza(), limpias()],
  build: {
    rollupOptions: {
      input: Object.fromEntries(
        [...PUBLICAS, 'panel'].map((n) => [n === 'index' ? 'inicio' : n, resolve(import.meta.dirname, `${n}.html`)]),
      ),
    },
  },
})
