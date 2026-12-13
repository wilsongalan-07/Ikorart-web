import { waLink } from './ikorart.config'
import { Flecha } from './comun'
import { Pagina, Portada, urlDe } from './sitio'
import { registrar } from './metricas'
import { useEffect, useRef, useState } from 'react'
import { FLORES, PASOS } from './cuidados-datos'

const ESCALA = 14 // días que mide la gráfica

/** Cuántos días dura cada flor en el florero; al tocar una, aparecen sus cuidados. */
function DiasFlorero() {
  const [sel, setSel] = useState(0)
  const [visto, setVisto] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const n = ref.current
    if (!n) return
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setVisto(true); io.disconnect() } }, { threshold: 0.3 })
    io.observe(n)
    return () => io.disconnect()
  }, [])
  const f = FLORES[sel]
  return (
    <div ref={ref} className={`ik-vida ik-marco${visto ? ' is-visto' : ''}`}>
      <h3>Días en el florero</h3>
      <div className="ik-vida__eje" aria-hidden="true"><span>0</span><span>7</span><span>{ESCALA} días</span></div>
      <ul className="ik-vida__flores">
        {FLORES.map((x, i) => (
          <li key={x.n}>
            <button type="button" aria-pressed={i === sel} onClick={() => setSel(i)}>
              <span className="ik-vida__nombre">{x.n}</span>
              <span className="ik-vida__pista">
                <span className="ik-vida__rango" style={{ left: `${(x.min / ESCALA) * 100}%`, width: `${((x.max - x.min) / ESCALA) * 100}%`, transitionDelay: `${i * 90}ms` }} />
                <span className="ik-vida__dias" style={{ left: `${(x.min / ESCALA) * 100}%` }}>{x.dura}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      <div className="ik-vida__consejo" aria-live="polite">
        <p className="ik-vida__titulo"><strong>{f.n}</strong> · suelen durar {f.dura}</p>
        <ul>{f.tips.map((t) => <li key={t}>{t}</li>)}</ul>
      </div>
    </div>
  )
}

export default function Cuidados() {
  return (
    <Pagina id="cuidados">
      <section className="ik-sec ik-sec--portada" aria-label="Cuidados">
        <Portada titulo={<>Cuida tu <em>ramo</em></>}>
          <p>
            Un ramo bien cuidado dura más. Estos seis pasos sirven para todas nuestras flores; más abajo están
            los detalles de cada una.
          </p>
        </Portada>
      </section>

      <section className="ik-sec ik-pasos-c" aria-labelledby="pasos-t">
        <h2 id="pasos-t" className="ik-h2">Seis pasos</h2>
        <ol className="ik-pasos-c__l">
          {PASOS.map((p, i) => (
            <li key={p.t} className="ik-paso ik-marco ik-escena" style={{ ['--i' as string]: i % 3 }}>
              <span className="ik-paso__n">{String(i + 1).padStart(2, '0')}</span>
              <h3>{p.t}</h3>
              <p>{p.d}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="ik-sec ik-flores" aria-labelledby="flores-t">
        <div className="ik-pagos__head">
          <h2 id="flores-t" className="ik-h2">Flor por flor</h2>
          <p className="ik-lead">Con estos cuidados, cada flor suele durar lo que ves abajo; depende también del calor de los días. Toca una flor para ver sus cuidados.</p>
        </div>
        <DiasFlorero />
      </section>

      <section className="ik-sec ik-envuelto ik-marco ik-escena" aria-labelledby="envuelto-t">
        <h2 id="envuelto-t" className="ik-h2">¿Lo quieres dejar en su papel?</h2>
        <p>
          Puedes. Lo que necesitan las flores es agua en los tallos: pon el ramo con su envoltorio dentro de un
          florero o un vaso con agua, cuidando que el papel no se moje.
        </p>
        <div className="ik-cta">
          <a className="ik-btn" href={waLink('Hola Ikorart, tengo una duda sobre el cuidado de mi ramo.')} target="_blank" rel="noopener"
            onClick={() => registrar('whatsapp', { desde: 'cuidados' })}>
            Preguntar por WhatsApp <Flecha />
          </a>
          <a className="ik-btn ik-btn--solid" href={urlDe('catalogo')}>Ver catálogo <Flecha dir="e" /></a>
        </div>
      </section>
    </Pagina>
  )
}
