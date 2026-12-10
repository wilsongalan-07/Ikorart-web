/* Piezas compartidas por las dos páginas: inicio (index.html) y catálogo (catalogo.html). */
import { useEffect, useRef, useState } from 'react'
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import Lenis from 'lenis'
import { MARCA, igLink, waLink, type Ramo } from './ikorart.config'
import { aBs, fechaTasa, formatoBs, useTasa } from './tasa'
import isotipoCrema from './assets/isotipo-crema.png'
import logoCrema from './assets/logo-crema.png'

gsap.registerPlugin(ScrollTrigger)

export const CATALOGO_URL = './catalogo.html'
export const INICIO_URL = './'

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
export function FabWhatsApp({ visible }: { visible: boolean }) {
  return (
    <a
      className={`ik-fab${visible ? ' is-on' : ''}`}
      href={waLink('Hola Ikorart, quiero pedir unas flores.')}
      target="_blank"
      rel="noopener"
      aria-hidden={!visible}
      tabIndex={visible ? 0 : -1}
    >
      <span className="ik-fab__dot" aria-hidden="true" />
      WhatsApp
    </a>
  )
}

/** Pie de página con los contactos y redes, igual en las dos páginas. */
export function Pie({ pagina }: { pagina: 'inicio' | 'catalogo' }) {
  return (
    <footer className="ik-foot">
      <div className="ik-foot__in">
        <a className="ik-foot__logo" href={INICIO_URL} aria-label={`${MARCA.nombre}, inicio`}>
          <img src={logoCrema} alt={`${MARCA.nombre} — ${MARCA.lema}`} width={1200} height={379} />
        </a>
        <dl className="ik-foot__cols">
          <div>
            <dt>Pedidos</dt>
            <dd><a href={waLink('Hola Ikorart')} target="_blank" rel="noopener">WhatsApp {MARCA.whatsappVisible}</a></dd>
          </div>
          <div>
            <dt>Síguenos</dt>
            <dd><a href={igLink} target="_blank" rel="noopener">Instagram @{MARCA.instagram}</a></dd>
          </div>
          <div>
            <dt>Estudio</dt>
            <dd>{MARCA.ciudad}, {MARCA.pais}</dd>
          </div>
          <div>
            <dt>Navegar</dt>
            <dd>
              {pagina === 'inicio'
                ? <a href={CATALOGO_URL}>Ver el catálogo</a>
                : <a href={INICIO_URL}>Volver al inicio</a>}
            </dd>
          </div>
        </dl>
      </div>
      <p className="ik-foot__c">© {new Date().getFullYear()} {MARCA.nombre} · {MARCA.lema}</p>
    </footer>
  )
}
