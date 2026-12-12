import { useEffect, useState } from 'react'
import IkorartHero from './IkorartHero'
import FloresCrecidas from './FloresCrecidas'
import { MARCA } from './ikorart.config'
import { CATALOGO_URL, FabWhatsApp, Flecha, Pie, makeGrain, useLenis, usePrefersReducedMotion } from './comun'
import { registrar, registrarVista } from './metricas'
import { Menu } from './sitio'

function Casa() {
  return (
    <section id="casa" className="ik-sec ik-casa" aria-labelledby="casa-t">
      <h2 id="casa-t" className="ik-h2">Flores hechas a mano en {MARCA.ciudad}.</h2>
      <div className="ik-cta">
        <a className="ik-btn ik-btn--solid" href={CATALOGO_URL} onClick={() => registrar('catalogo', { desde: 'inicio' })}>
          Ver catálogo <Flecha dir="e" />
        </a>
      </div>
    </section>
  )
}

export default function Inicio() {
  const reduced = usePrefersReducedMotion()
  const lenis = useLenis(reduced)
  const [grain] = useState(makeGrain)
  const [fab, setFab] = useState(false)
  useEffect(() => registrarVista(), [])

  // el botón flotante de WhatsApp aparece al terminar la historia de la flor
  useEffect(() => {
    const target = document.getElementById('casa')
    if (!target) return
    const io = new IntersectionObserver(
      ([e]) => setFab(e.isIntersecting || e.boundingClientRect.top < 0),
      { rootMargin: '0px 0px -40% 0px' },
    )
    io.observe(target)
    return () => io.disconnect()
  }, [])

  return (
    <>
      <Menu actual="inicio" lenis={lenis} flotante />
      <main className="rs-root" style={{ ['--rs-grain' as string]: grain }}>
        <IkorartHero reduced={reduced} />
        <FloresCrecidas />
        <Casa />
      </main>
      <Pie pagina="inicio" />
      <FabWhatsApp visible={fab} />
    </>
  )
}
