import { useEffect, useState } from 'react'
import IkorartHero from './IkorartHero'
import { MARCA, RAMOS, precio, waLink } from './ikorart.config'
import { CATALOGO_URL, FabWhatsApp, Flecha, FotoRamo, Pie, makeGrain, useLenis, usePrefersReducedMotion } from './comun'

/* Tres ramos de la colección para la portada: uno grande y dos que lo acompañan. */
const DESTACADOS = ['majestad', 'lis-imperial', 'sol-de-oro']
  .map((id) => RAMOS.find((r) => r.id === id))
  .filter((r): r is (typeof RAMOS)[number] => Boolean(r))

function Casa() {
  return (
    <section id="casa" className="ik-sec ik-casa" aria-labelledby="casa-t">
      <div className="ik-casa__txt">
        <h2 id="casa-t" className="ik-h2">Flores hechas a mano en {MARCA.ciudad}.</h2>
        <div>
          <p className="ik-lead">
            Rosas, girasoles, gerberas y lirios, armados uno a uno con follaje fresco y el color que prefieras.
            Desde un tallo para decirlo en voz baja hasta cincuenta rosas para decirlo todo.
          </p>
          <div className="ik-cta">
            <a className="ik-btn ik-btn--solid" href={CATALOGO_URL}>
              Ver catálogo <Flecha dir="e" />
            </a>
            <a className="ik-btn" href={waLink('Hola Ikorart, quiero pedir unas flores.')} target="_blank" rel="noopener">
              Pedir por WhatsApp <Flecha />
            </a>
          </div>
        </div>
      </div>
      <ul className="ik-casa__fotos">
        {DESTACADOS.map((r) => (
          <li key={r.id}>
            <a href={`${CATALOGO_URL}#coleccion`} aria-label={`${r.nombre}, ${precio(r.precio)}: ver en el catálogo`}>
              <span className="ik-casa__img"><FotoRamo r={r} sizes="(max-width: 560px) 50vw, 33vw" /></span>
              <span className="ik-casa__cap">{r.nombre} <span>{precio(r.precio)}</span></span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  )
}

export default function Inicio() {
  const reduced = usePrefersReducedMotion()
  useLenis(reduced)
  const [grain] = useState(makeGrain)
  const [fab, setFab] = useState(false)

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
      <main className="rs-root" style={{ ['--rs-grain' as string]: grain }}>
        <IkorartHero reduced={reduced} />
        <Casa />
      </main>
      <Pie pagina="inicio" />
      <FabWhatsApp visible={fab} />
    </>
  )
}
