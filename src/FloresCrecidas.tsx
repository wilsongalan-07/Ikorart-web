/** Inicio → «Flores que crecieron»: cada flor completa de la portada queda aquí; cada ramo es un nuevo comienzo. */
import { useJardin, ramosDe, type Crecida, type Lugar } from './jardin'
import isotipo from './assets/isotipo-carga.webp'

const mes = (iso: string) =>
  new Date(iso).toLocaleDateString('es-VE', { timeZone: 'America/Caracas', month: 'short', year: 'numeric' }).replace('.', '')
const dias = (a: string, b: string) => Math.max(1, Math.round((new Date(b).getTime() - new Date(a).getTime()) / 86400000))

function Flor({ f }: { f: Crecida }) {
  return (
    <li className="fc-lugar is-crecida" title={`Flor nº ${f.n}: ${f.semillas} palabras en ${dias(f.desde, f.hasta)} días`}>
      <img src={isotipo} alt="" width={64} height={63} loading="lazy" decoding="async" />
      <span className="fc-lugar__n">Nº {f.n}</span>
      <span className="fc-lugar__f">{mes(f.hasta)}</span>
    </li>
  )
}

function Creciendo({ n, semillas, meta }: { n: number; semillas: number; meta: number }) {
  const p = Math.min(1, semillas / Math.max(1, meta))
  const C = 2 * Math.PI * 27
  return (
    <li className="fc-lugar is-creciendo" aria-label={`Flor nº ${n}, creciendo: ${semillas} de ${meta} palabras`}>
      <svg viewBox="0 0 64 64" width="64" height="64" aria-hidden="true">
        <circle cx="32" cy="32" r="27" className="fc-aro" />
        <circle cx="32" cy="32" r="27" className="fc-aro__p" strokeDasharray={`${C * p} ${C}`} transform="rotate(-90 32 32)" />
        <path className="fc-semilla" d="M32 40c-4.2 0-6.6-3.1-6.6-7 0-4.6 3.6-8.6 6.6-11 3 2.4 6.6 6.4 6.6 11 0 3.9-2.4 7-6.6 7z" />
      </svg>
      <span className="fc-lugar__n">Nº {n}</span>
      <span className="fc-lugar__f">{semillas}/{meta}</span>
    </li>
  )
}

function Lugares({ flores, flor, semillas, meta }: { flores: Lugar[]; flor: number; semillas: number; meta: number }) {
  return (
    <ol className="fc-lugares">
      {flores.map((f, i) =>
        f === 'creciendo' ? <Creciendo key="c" n={flor} semillas={semillas} meta={meta} />
          : f ? <Flor key={f.n} f={f} />
          : <li key={`v${i}`} className="fc-lugar is-vacio" aria-hidden="true"><span /></li>,
      )}
    </ol>
  )
}

export default function FloresCrecidas() {
  const e = useJardin()
  if (!e) return null
  const ramos = ramosDe(e)
  const crecidas = e.crecidas.length
  return (
    <section id="flores" className="ik-sec fc" aria-labelledby="fc-t">
      <div className="fc-head">
        <h2 id="fc-t" className="ik-h2">Flores que <em>crecieron</em></h2>
        <p className="ik-lead">
          La flor de arriba empezó como una semilla. Cada pedido y cada persona que nos escribe le suma una palabra;
          con {e.meta} se abre, se guarda aquí y nace otra. Con {e.por_ramo} flores se forma un ramo, y cada ramo es un
          nuevo comienzo para la floristería.
        </p>
      </div>

      <dl className="fc-cifras">
        <div><dt>Flores completas</dt><dd>{crecidas}</dd></div>
        <div><dt>Creciendo ahora</dt><dd>{e.semillas}<span>/{e.meta}</span></dd></div>
        <div><dt>Ramos formados</dt><dd>{Math.floor(crecidas / Math.max(1, e.por_ramo))}</dd></div>
      </dl>

      {ramos.slice().reverse().map((r) => (
        <div key={r.numero} className={`fc-ramo${r.completo ? ' is-completo' : ''}`}>
          <p className="fc-ramo__t">
            <span>Ramo nº {r.numero}</span>
            <span>{r.completo ? 'Completo: un nuevo comienzo' : `${r.flores.filter((f) => f && f !== 'creciendo').length} de ${e.por_ramo} flores`}</span>
          </p>
          <Lugares flores={r.flores} flor={e.flor} semillas={e.semillas} meta={e.meta} />
        </div>
      ))}
    </section>
  )
}
