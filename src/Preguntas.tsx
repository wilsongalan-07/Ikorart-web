import { waLink } from './ikorart.config'
import { PREGUNTAS } from './preguntas-datos'
import { Flecha } from './comun'
import { Pagina } from './sitio'
import { registrar } from './metricas'

/* ---------------------------------------------------- preguntas frecuentes */
function Preguntas() {
  return (
    <section id="preguntas" className="ik-sec ik-faq" aria-labelledby="preguntas-t">
      <div className="ik-faq__head">
        <h1 id="preguntas-t" className="ik-h1">Preguntas <em>frecuentes</em></h1>
        <p className="ik-lead">Lo que más nos preguntan antes de pedir. Si tienes otra duda, escríbenos por WhatsApp.</p>
        <a className="ik-btn" href={waLink('Hola Ikorart, tengo una pregunta.')} target="_blank" rel="noopener"
          onClick={() => registrar('whatsapp', { desde: 'preguntas' })}>
          Preguntar por WhatsApp <Flecha />
        </a>
      </div>
      <div className="ik-faq__list ik-marco ik-escena">
        {PREGUNTAS.map((q) => (
          <details key={q.p} className="ik-faq__item">
            <summary>
              <span>{q.p}</span>
              <svg className="ik-faq__mas" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                <path d="M8 3v10M3 8h10" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
              </svg>
            </summary>
            <p>{q.r}</p>
          </details>
        ))}
      </div>
    </section>
  )
}

export default function PaginaPreguntas() {
  return (
    <Pagina id="preguntas">
      <Preguntas />
    </Pagina>
  )
}
