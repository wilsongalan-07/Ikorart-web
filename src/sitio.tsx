/**
 * Estructura común de las páginas interiores: cabecera con menú de tres rayas, pie y botón de WhatsApp.
 * Páginas: inicio (la flor), catálogo, pagos y entrega, cuidados, reseñas y preguntas.
 */
import { createContext, useContext, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import type Lenis from 'lenis'
import { MARCA, horarioTexto, igLink, waLink } from './ikorart.config'
import { registrar, registrarVista } from './metricas'
import { TasaProvider } from './tasa'
import { TasaCorta } from './pedido'
import { leerSesion } from './cliente-api'
import { FabWhatsApp, Flecha, INICIO_URL, PAGINAS, Pie, useLenis, usePrefersReducedMotion, useRevelar, type PaginaId } from './comun'
export { PAGINAS, type PaginaId }
import logoCrema from './assets/logo-crema.png'
import isotipoCrema from './assets/isotipo-crema.png'

export const urlDe = (id: PaginaId) => PAGINAS.find((p) => p.id === id)!.href

/* -------------------------------------------------------------- menú */
function Rayas({ abierto }: { abierto?: boolean }) {
  return (
    <span className={`ik-rayas${abierto ? ' is-x' : ''}`} aria-hidden="true">
      <i /><i /><i />
    </span>
  )
}

/** Botón de tres rayas y menú a pantalla completa. */
export function Menu({ actual, lenis, flotante }: { actual: PaginaId; lenis?: RefObject<Lenis | null>; flotante?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null)
  const boton = useRef<HTMLButtonElement>(null)
  const [abierto, setAbierto] = useState(false)
  const cierre = useRef<number | undefined>(undefined)

  useEffect(() => {
    const d = ref.current
    if (!d) return
    window.clearTimeout(cierre.current)
    d.classList.remove('is-closing')
    if (abierto) {
      if (!d.open) d.showModal()
      lenis?.current?.stop()
    } else if (d.open) {
      lenis?.current?.start()
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { d.close(); return }
      d.classList.add('is-closing')
      cierre.current = window.setTimeout(() => {
        d.classList.remove('is-closing')
        d.close()
        boton.current?.focus()
      }, 260)
    }
  }, [abierto, lenis])

  return (
    <>
      <button ref={boton} type="button" className={`ik-menu-btn${flotante ? ' ik-menu-btn--flota' : ''}`}
        aria-haspopup="dialog" aria-expanded={abierto} onClick={() => setAbierto(true)}>
        <Rayas />
        <span className="ik-menu-btn__t">Menú</span>
      </button>
      <dialog ref={ref} className="ik-menu" aria-label="Menú del sitio" data-lenis-prevent
        onCancel={(e) => { e.preventDefault(); setAbierto(false) }}
        onClose={() => setAbierto(false)}>
        <div className="ik-menu__top">
          <a className="ik-menu__logo" href={INICIO_URL} aria-label={`${MARCA.nombre}, inicio`}>
            <img src={logoCrema} alt="" width={1200} height={379} />
          </a>
          <button type="button" className="ik-menu-btn ik-menu-btn--x" onClick={() => setAbierto(false)} autoFocus>
            <Rayas abierto />
            <span className="ik-menu-btn__t">Cerrar</span>
          </button>
        </div>
        <nav className="ik-menu__nav" aria-label="Páginas">
          <ol>
            {PAGINAS.map((p, i) => (
              <li key={p.id} style={{ ['--i' as string]: i }}>
                <a href={p.href} aria-current={p.id === actual ? 'page' : undefined}
                  onClick={(e) => { if (p.id === actual) { e.preventDefault(); setAbierto(false) } }}>
                  <span className="ik-menu__n">{String(i + 1).padStart(2, '0')}</span>
                  <span className="ik-menu__t">{p.nombre}</span>
                  <span className="ik-menu__nota">{p.nota}</span>
                </a>
              </li>
            ))}
          </ol>
        </nav>
        <div className="ik-menu__pie">
          <a href={waLink('Hola Ikorart')} target="_blank" rel="noopener" onClick={() => registrar('whatsapp', { desde: 'menu' })}>
            WhatsApp {MARCA.whatsappVisible} <Flecha />
          </a>
          <a href={igLink} target="_blank" rel="noopener" onClick={() => registrar('instagram', { desde: 'menu' })}>
            Instagram @{MARCA.instagram} <Flecha />
          </a>
          <p>Atendemos de {horarioTexto}</p>
        </div>
        <img className="ik-menu__flor" src={isotipoCrema} alt="" width={640} height={628} aria-hidden="true" />
      </dialog>
    </>
  )
}

/* ---------------------------------------------------------- cabecera */
/** Acceso a la cuenta del cliente; con sesión iniciada lleva un punto champán. */
function BotonCuenta({ actual }: { actual: boolean }) {
  const [dentro, setDentro] = useState(() => leerSesion() != null)
  useEffect(() => {
    const ver = () => setDentro(leerSesion() != null)
    window.addEventListener('ik:cuenta', ver)
    window.addEventListener('storage', ver)
    return () => { window.removeEventListener('ik:cuenta', ver); window.removeEventListener('storage', ver) }
  }, [])
  return (
    <a className={`ik-cuenta-btn${dentro ? ' is-dentro' : ''}`} href={urlDe('cuenta')} aria-current={actual ? 'page' : undefined}
      aria-label={dentro ? 'Mi cuenta (sesión iniciada)' : 'Mi cuenta: iniciar sesión o registrarte'}>
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
        <circle cx="12" cy="8.5" r="3.6" fill="none" stroke="currentColor" strokeWidth="1.3" />
        <path d="M4.8 19.5c1.2-3.4 4-5.2 7.2-5.2s6 1.8 7.2 5.2" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
      </svg>
      <span className="ik-cuenta-btn__t">{dentro ? 'Mi cuenta' : 'Entrar'}</span>
    </a>
  )
}

function Cabecera({ actual, conTasa, lenis }: { actual: PaginaId; conTasa?: boolean; lenis: RefObject<Lenis | null> }) {
  return (
    <header className="ik-top">
      <a className="ik-top__logo" href={INICIO_URL} aria-label={`${MARCA.nombre}, inicio`}>
        <img src={logoCrema} alt={`${MARCA.nombre} — ${MARCA.lema}`} width={1200} height={379} />
      </a>
      <nav className="ik-top__nav" aria-label="Páginas">
        {PAGINAS.filter((p) => p.id !== 'inicio' && p.id !== 'cuenta').map((p) => (
          <a key={p.id} href={p.href} aria-current={p.id === actual ? 'page' : undefined}>{p.nombre}</a>
        ))}
      </nav>
      <div className="ik-top__r">
        {conTasa && <TasaCorta />}
        <BotonCuenta actual={actual === 'cuenta'} />
        <Menu actual={actual} lenis={lenis} />
      </div>
    </header>
  )
}

/* ------------------------------------------------------------ página */
const LenisCtx = createContext<RefObject<Lenis | null> | null>(null)
/** Desplazamiento suave de la página (para detenerlo detrás de una ficha abierta). */
export const useLenisPagina = () => useContext(LenisCtx)

export function Pagina({ id, conTasa, children }: { id: PaginaId; conTasa?: boolean; children: ReactNode }) {
  const reduced = usePrefersReducedMotion()
  const lenis = useLenis(reduced)
  const [fab, setFab] = useState(false)
  useRevelar(reduced)
  useEffect(() => registrarVista(), [])
  useEffect(() => {
    const onScroll = () => setFab(window.scrollY > 480)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  const cuerpo = (
    <LenisCtx.Provider value={lenis}>
      <Cabecera actual={id} conTasa={conTasa} lenis={lenis} />
      <main className="ik-page">{children}</main>
      <Pie pagina={id} />
      <FabWhatsApp visible={fab} />
    </LenisCtx.Provider>
  )
  return conTasa ? <TasaProvider>{cuerpo}</TasaProvider> : cuerpo
}

/** Encabezado de página: título grande y texto de entrada. */
export function Portada({ titulo, children, extra }: { titulo: ReactNode; children?: ReactNode; extra?: ReactNode }) {
  return (
    <div className="ik-intro">
      <h1>{titulo}</h1>
      <div className="ik-intro__txt">
        {children}
        {extra}
      </div>
    </div>
  )
}
