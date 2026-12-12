/* Piezas compartidas por todas las páginas del sitio. */
import { useEffect, useRef, useState } from 'react'
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import Lenis from 'lenis'
import { ANTICIPACION_DIAS, MARCA, horarioTexto, igLink, waLink, type Ramo } from './ikorart.config'
import { registrar } from './metricas'
import { aBs, fechaTasa, formatoBs, useTasa } from './tasa'
import isotipoCrema from './assets/isotipo-crema.png'
import logoCrema from './assets/logo-crema.png'

gsap.registerPlugin(ScrollTrigger)

export const CATALOGO_URL = './catalogo'
export const INICIO_URL = './'

export type PaginaId = 'inicio' | 'catalogo' | 'pagos' | 'cuidados' | 'resenas' | 'preguntas' | 'cuenta'

export const PAGINAS: { id: PaginaId; nombre: string; href: string; nota: string }[] = [
  { id: 'inicio', nombre: 'Inicio', href: INICIO_URL, nota: 'La flor de palabras' },
  { id: 'catalogo', nombre: 'Catálogo', href: CATALOGO_URL, nota: 'Ramos desde $5' },
  { id: 'pagos', nombre: 'Pagos y entrega', href: './pagos', nota: 'Binance, bolívares o Zelle' },
  { id: 'cuidados', nombre: 'Cuidados', href: './cuidados', nota: 'Cómo hacer durar tu ramo' },
  { id: 'resenas', nombre: 'Reseñas', href: './resenas', nota: 'Lo que cuentan de nosotros' },
  { id: 'preguntas', nombre: 'Preguntas', href: './preguntas', nota: 'Horario, delivery y más' },
]

export function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  )
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const onChange = () => setReduced(mq.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])
  return reduced
}

/** Desplazamiento suave (Lenis) enlazado a ScrollTrigger; se apaga con movimiento reducido. */
export function useLenis(reduced: boolean) {
  const ref = useRef<Lenis | null>(null)
  useEffect(() => {
    if (reduced) return
    const lenis = new Lenis({ lerp: 0.085, anchors: { offset: -72 } })
    ref.current = lenis
    lenis.on('scroll', ScrollTrigger.update)
    const tick = (t: number) => lenis.raf(t * 1000)
    gsap.ticker.add(tick)
    gsap.ticker.lagSmoothing(0)
    return () => {
      gsap.ticker.remove(tick)
      lenis.destroy()
      ref.current = null
    }
  }, [reduced])
  return ref
}

/** Pequeña textura de grano generada (sin imagen). */
export function makeGrain(): string {
  try {
    const c = document.createElement('canvas')
    c.width = c.height = 160
    const g = c.getContext('2d')!
    const img = g.createImageData(160, 160)
    for (let i = 0; i < img.data.length; i += 4) {
      const v = Math.random() > 0.5 ? 255 : 0
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v
      img.data[i + 3] = Math.random() * 22
    }
    g.putImageData(img, 0, 0)
    return `url(${c.toDataURL('image/png')})`
  } catch {
    return 'none'
  }
}

/** Flecha dibujada (trazo fino, hereda el color del texto). */
export function Flecha({ dir = 'ne' }: { dir?: 'ne' | 'e' | 's' }) {
  const rot = dir === 'e' ? 45 : dir === 's' ? 135 : 0
  return (
    <svg className="ik-ico" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" style={{ transform: `rotate(${rot}deg)` }}>
      <path d="M4.5 11.5 11.5 4.5M5.5 4.5h6v6" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

/** Fecha local de hoy en formato yyyy-mm-dd (mínimo para los selectores de fecha). */
export const hoyISO = () => {
  const d = new Date()
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}
/** Primer día que se puede pedir: hoy + la anticipación mínima (yyyy-mm-dd). */
export const minimoISO = () => {
  const d = new Date()
  d.setDate(d.getDate() + ANTICIPACION_DIAS)
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}
export const AVISO_ANTICIPACION = `Pedidos con mínimo ${ANTICIPACION_DIAS === 1 ? 'un día' : `${ANTICIPACION_DIAS} días`} de anticipación.`

/** Las escenas nuevas aparecen con un fundido suave al entrar en pantalla (solo CSS, sin coste de scroll).
 *  Un único observador compartido; funciona también con bloques que llegan después (ej. Instagram). */
let observador: IntersectionObserver | null = null
let sinMovimiento = false
const mostrar = (el: Element) => el.classList.add('is-in')
function vigilar(el: Element) {
  if (sinMovimiento || typeof IntersectionObserver === 'undefined') return mostrar(el)
  observador ??= new IntersectionObserver((entries) => {
    entries.forEach((e) => {
      if (e.isIntersecting) {
        mostrar(e.target)
        observador?.unobserve(e.target)
      }
    })
  }, { rootMargin: '0px 0px -10% 0px' })
  observador.observe(el)
}
export function useRevelar(reduced: boolean) {
  useEffect(() => {
    sinMovimiento = reduced
    document.querySelectorAll('.ik-escena:not(.is-in)').forEach(vigilar)
    const mo = new MutationObserver((muts) => {
      muts.forEach((m) => m.addedNodes.forEach((n) => {
        if (!(n instanceof Element)) return
        if (n.matches('.ik-escena')) vigilar(n)
        n.querySelectorAll('.ik-escena:not(.is-in)').forEach(vigilar)
      }))
    })
    mo.observe(document.body, { childList: true, subtree: true })
    return () => mo.disconnect()
  }, [reduced])
}
export const fechaLarga = (iso: string) => iso.split('-').reverse().join('/')

/** Abre WhatsApp en una pestaña nueva; si el navegador la bloquea, navega en la misma. */
export function abrirWhatsApp(texto: string) {
  const url = waLink(texto)
  const w = window.open(url, '_blank', 'noopener')
  if (!w) window.location.href = url
}

/** Equivalente en bolívares a tasa euro BCV; no muestra nada mientras no haya tasa. */
export function EnBs({ usd, className, conFecha }: { usd: number; className?: string; conFecha?: boolean }) {
  const { tasa } = useTasa()
  if (!tasa) return null
  return (
    <p className={className}>
      {formatoBs(aBs(usd, tasa))}
      {conFecha && <span> · tasa euro BCV del {fechaTasa(tasa)}</span>}
    </p>
  )
}

/** Foto del ramo; sin foto, el isotipo sobre vino con la cantidad de flores. */
export function FotoRamo({ r, className, eager, sizes }: { r: Ramo; className?: string; eager?: boolean; sizes?: string }) {
  if (r.foto) {
    return (
      <img className={className} src={r.foto} alt={r.alt ?? `Ramo ${r.nombre}: ${r.flores}`} width={1000} height={1250}
        sizes={sizes} loading={eager ? 'eager' : 'lazy'} decoding="async" />
    )
  }
  return (
    <span className={`ik-ph ${className ?? ''}`} role="img" aria-label={`Ramo ${r.nombre}, ${r.flores}`}>
      <img src={isotipoCrema} alt="" width={400} height={400} />
      <span className="ik-ph__n">{r.flores}</span>
    </span>
  )
}

/** Botón flotante de WhatsApp; aparece cuando `visible` es verdadero. */
/** Logos de WhatsApp e Instagram en una sola tinta: toman el color del texto que acompañan. */
export function IconoWhatsApp({ className = 'ik-red' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
      <path fill="currentColor" d="M12.04 2a9.9 9.9 0 0 0-8.5 15l-1.4 5.1 5.24-1.37A9.9 9.9 0 1 0 12.04 2Zm0 18.1a8.2 8.2 0 0 1-4.18-1.14l-.3-.18-3.1.82.83-3.03-.2-.31a8.2 8.2 0 1 1 6.95 3.84Zm4.5-6.14c-.25-.12-1.46-.72-1.69-.8-.23-.08-.39-.12-.56.13-.16.24-.64.8-.78.96-.15.17-.29.19-.54.06a6.7 6.7 0 0 1-3.3-2.88c-.25-.43.25-.4.71-1.33.08-.16.04-.3-.02-.43-.06-.12-.56-1.34-.76-1.84-.2-.48-.4-.41-.56-.42h-.48a.92.92 0 0 0-.66.31 2.79 2.79 0 0 0-.87 2.07 4.84 4.84 0 0 0 1.02 2.57 11.1 11.1 0 0 0 4.24 3.75c1.58.68 2.2.74 2.99.62.48-.07 1.46-.6 1.67-1.18.2-.58.2-1.08.14-1.18-.06-.1-.22-.17-.47-.29Z"/>
    </svg>
  )
}

export function IconoInstagram({ className = 'ik-red' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
      <rect x="3" y="3" width="18" height="18" rx="5.2" fill="none" stroke="currentColor" strokeWidth="1.8"/>
      <circle cx="12" cy="12" r="4.1" fill="none" stroke="currentColor" strokeWidth="1.8"/>
      <circle cx="17.3" cy="6.7" r="1.15" fill="currentColor"/>
    </svg>
  )
}

export function FabWhatsApp({ visible }: { visible: boolean }) {
  return (
    <a
      className={`ik-fab${visible ? ' is-on' : ''}`}
      href={waLink('Hola Ikorart, quiero pedir unas flores.')}
      target="_blank"
      rel="noopener"
      aria-hidden={!visible}
      tabIndex={visible ? 0 : -1}
      onClick={() => registrar('whatsapp', { desde: 'boton flotante' })}
    >
      <IconoWhatsApp className="ik-fab__ico" />
      WhatsApp
    </a>
  )
}

/** Pie de página con los contactos y redes, igual en las dos páginas. */
export function Pie({ pagina }: { pagina: PaginaId }) {
  return (
    <footer className="ik-foot">
      <div className="ik-foot__in">
        <a className="ik-foot__logo" href={INICIO_URL} aria-label={`${MARCA.nombre}, inicio`}>
          <img src={logoCrema} alt={`${MARCA.nombre} — ${MARCA.lema}`} width={1200} height={379} />
        </a>
        <dl className="ik-foot__cols">
          <div>
            <dt>Pedidos</dt>
            <dd><a href={waLink('Hola Ikorart')} target="_blank" rel="noopener" onClick={() => registrar('whatsapp', { desde: 'pie' })}><IconoWhatsApp /><span>WhatsApp {MARCA.whatsappVisible}</span></a></dd>
          </div>
          <div>
            <dt>Síguenos</dt>
            <dd><a href={igLink} target="_blank" rel="noopener" onClick={() => registrar('instagram', { desde: 'pie' })}><IconoInstagram /><span>Instagram @{MARCA.instagram}</span></a></dd>
          </div>
          <div>
            <dt>Estudio</dt>
            <dd>{MARCA.ciudad}, {MARCA.pais}</dd>
          </div>
          <div>
            <dt>Horario</dt>
            <dd>{horarioTexto}<span className="ik-foot__sub">{AVISO_ANTICIPACION}</span></dd>
          </div>
          <div className="ik-foot__nav">
            <dt>Navegar</dt>
            <dd>
              <ul>
                {PAGINAS.filter((p) => p.id !== pagina).map((p) => <li key={p.id}><a href={p.href}>{p.nombre}</a></li>)}
              </ul>
            </dd>
          </div>
        </dl>
      </div>
      <p className="ik-foot__c">© {new Date().getFullYear()} {MARCA.nombre} · {MARCA.lema}</p>
    </footer>
  )
}

export const fmtNota = (n: number) => n.toLocaleString('es-VE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
/* ------------------------------------------------------------ estrellas (reseñas) */
export const PUNTA = 'M8 1.2l1.95 4.2 4.6.5-3.42 3.12.95 4.53L8 11.25 3.92 13.55l.95-4.53L1.45 5.9l4.6-.5z'

export function Estrellas({ valor, tam = 14 }: { valor: number; tam?: number }) {
  return (
    <span className="ik-estrellas" role="img" aria-label={`${fmtNota(valor)} de 5 estrellas`}>
      {[0, 1, 2, 3, 4].map((i) => {
        const lleno = Math.max(0, Math.min(1, valor - i))
        return (
          <svg key={i} viewBox="0 0 16 16" width={tam} height={tam} aria-hidden="true">
            <path d={PUNTA} className="ik-estrellas__v" />
            {lleno > 0 && <path d={PUNTA} className="ik-estrellas__l" style={{ clipPath: `inset(0 ${(1 - lleno) * 100}% 0 0)` }} />}
          </svg>
        )
      })}
    </span>
  )
}
