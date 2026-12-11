/**
 * Reseñas reales de clientes. Cualquiera puede dejar una con estrellas; se publica cuando la aprobamos
 * desde el panel privado (tabla `resenas`, ver supabase/catalogo-resenas.sql).
 */
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { INSTAGRAM_FEED, JARDIN, MARCA, igLink } from './ikorart.config'
import { Flecha } from './comun'
import { Pagina, Portada } from './sitio'
import { useRamos } from './ramos'
import { Instagram } from './Instagram'
import { registrar } from './metricas'
import { VETADAS_N, normal } from './jardin'

type Resena = { id: number; creado: string; nombre: string; estrellas: number; texto: string; ramo: string | null }

const API = JARDIN.url
const listo = Boolean(JARDIN.url && JARDIN.clave)
const ENVIADA = 'ikorart:resena-enviada'
const NOTAS = ['', 'No me gustó', 'Regular', 'Bien', 'Muy bien', 'Me encantó']
const MIN = 10
const MAX = 500

const fmtNota = (n: number) => n.toLocaleString('es-VE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const fmtMes = (iso: string) => new Date(iso).toLocaleDateString('es-VE', { month: 'long', year: 'numeric' })

/* ------------------------------------------------------------ estrellas */
const PUNTA = 'M8 1.2l1.95 4.2 4.6.5-3.42 3.12.95 4.53L8 11.25 3.92 13.55l.95-4.53L1.45 5.9l4.6-.5z'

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

function ElegirEstrellas({ valor, onChange }: { valor: number; onChange: (n: number) => void }) {
  const [sobre, setSobre] = useState(0)
  const refs = useRef<(HTMLButtonElement | null)[]>([])
  const ver = sobre || valor
  const onKey = (e: KeyboardEvent) => {
    const d = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 0
    if (!d) return
    e.preventDefault()
    const n = Math.min(5, Math.max(1, (valor || 0) + d))
    onChange(n)
    refs.current[n - 1]?.focus()
  }
  return (
    <div className="ik-elegir">
      <div className="ik-elegir__row" role="radiogroup" aria-label="Tu calificación" onMouseLeave={() => setSobre(0)}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            ref={(el) => { refs.current[n - 1] = el }}
            type="button"
            role="radio"
            aria-checked={valor === n}
            aria-label={`${n} ${n === 1 ? 'estrella' : 'estrellas'}: ${NOTAS[n]}`}
            tabIndex={valor ? (valor === n ? 0 : -1) : n === 1 ? 0 : -1}
            className={`ik-elegir__e${n <= ver ? ' is-on' : ''}${n === valor ? ' is-pick' : ''}`}
            style={{ ['--i' as string]: n - 1 }}
            onMouseEnter={() => setSobre(n)}
            onClick={() => onChange(n)}
            onKeyDown={onKey}
          >
            <svg viewBox="0 0 16 16" width="30" height="30" aria-hidden="true"><path d={PUNTA} /></svg>
          </button>
        ))}
      </div>
      <p className="ik-elegir__t" aria-live="polite">{ver ? NOTAS[ver] : 'Toca una estrella'}</p>
    </div>
  )
}

/* ---------------------------------------------------------------- datos */
function useResenas() {
  const [lista, setLista] = useState<Resena[] | null>(null)
  useEffect(() => {
    if (!listo) { setLista([]); return }
    fetch(`${API}/rest/v1/resenas?select=id,creado,nombre,estrellas,texto,ramo&aprobada=is.true&order=creado.desc&limit=200`, {
      headers: { apikey: JARDIN.clave },
    })
      .then((r) => (r.ok ? r.json() : []))
      .then((l: Resena[]) => setLista(Array.isArray(l) ? l : []))
      .catch(() => setLista([]))
  }, [])
  return lista
}

/* -------------------------------------------------------------- resumen */
function Resumen({ lista }: { lista: Resena[] | null }) {
  const n = lista?.length ?? 0
  const media = n ? lista!.reduce((a, r) => a + r.estrellas, 0) / n : 0
  return (
    <div className="ik-resumen ik-marco ik-escena" aria-live="polite">
      {lista === null ? (
        <p className="ik-resumen__vacio">Cargando reseñas…</p>
      ) : n ? (
        <>
          <p className="ik-resumen__nota">{fmtNota(media)}</p>
          <Estrellas valor={media} tam={18} />
          <p className="ik-resumen__n">{n === 1 ? '1 reseña' : `${n} reseñas`}</p>
          <ul className="ik-resumen__dist" aria-label="Reseñas por estrellas">
            {[5, 4, 3, 2, 1].map((e) => {
              const c = lista!.filter((r) => r.estrellas === e).length
              return (
                <li key={e}>
                  <span>{e}</span>
                  <span className="ik-resumen__bar"><i style={{ transform: `scaleX(${c / n})` }} /></span>
                  <span>{c}</span>
                </li>
              )
            })}
          </ul>
        </>
      ) : (
        <>
          <Estrellas valor={0} tam={18} />
          <p className="ik-resumen__vacio">Todavía no hay reseñas publicadas. Si ya recibiste uno de nuestros ramos, la primera puede ser la tuya.</p>
          <a className="ik-btn ik-btn--solid" href="#dejar">Escribir una reseña <Flecha dir="s" /></a>
        </>
      )}
    </div>
  )
}

function Lista({ lista }: { lista: Resena[] }) {
  const [ver, setVer] = useState(9)
  if (!lista.length) return null
  return (
    <>
      <ul className="ik-resenas">
        {lista.slice(0, ver).map((r, i) => (
          <li key={r.id} className="ik-resena ik-marco ik-escena" style={{ ['--i' as string]: i % 3 }}>
            <Estrellas valor={r.estrellas} />
            <blockquote><p>{r.texto}</p></blockquote>
            <p className="ik-resena__quien">
              <strong>{r.nombre}</strong>
              {r.ramo && <span> · {r.ramo}</span>}
              <span> · {fmtMes(r.creado)}</span>
            </p>
          </li>
        ))}
      </ul>
      {lista.length > ver && (
        <button type="button" className="ik-btn ik-resenas__mas" onClick={() => setVer((v) => v + 9)}>
          Ver más reseñas ({lista.length - ver})
        </button>
      )}
    </>
  )
}

/* ---------------------------------------------------------- formulario */
function revisarTexto(t: string) {
  const palabras = normal(t).split(/[^a-zñ0-9]+/)
  if (palabras.some((p) => VETADAS_N.includes(p))) return 'Por favor, escribe la reseña sin groserías.'
  if (/(https?:|www\.)/i.test(t)) return 'Las reseñas no pueden llevar enlaces.'
  return null
}

function Dejar() {
  const ramos = useRamos()
  const [estrellas, setEstrellas] = useState(0)
  const [nombre, setNombre] = useState('')
  const [ramo, setRamo] = useState('')
  const [texto, setTexto] = useState('')
  const [trampa, setTrampa] = useState('')
  const [estado, setEstado] = useState<'listo' | 'enviando' | 'ok'>('listo')
  const [error, setError] = useState('')

  const enviar = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    const t = texto.replace(/\s+/g, ' ').trim()
    const nom = nombre.replace(/\s+/g, ' ').trim()
    if (!estrellas) return setError('Elige de 1 a 5 estrellas.')
    if (nom.length < 2) return setError('Escribe tu nombre (o cómo quieres aparecer).')
    if (t.length < MIN) return setError(`Cuéntanos un poco más: mínimo ${MIN} caracteres.`)
    const malo = revisarTexto(`${nom} ${t}`)
    if (malo) return setError(malo)
    if (trampa) { setEstado('ok'); return } // un robot llenó el campo oculto
    try {
      const ultima = Number(localStorage.getItem(ENVIADA) || 0)
      if (Date.now() - ultima < 60_000) return setError('Ya enviaste una reseña hace un momento. Gracias.')
    } catch { /* nada */ }
    if (!listo) return setError('Las reseñas aún no están activas. Escríbenos por WhatsApp.')
    setEstado('enviando')
    try {
      const r = await fetch(`${API}/rest/v1/resenas`, {
        method: 'POST',
        headers: { apikey: JARDIN.clave, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
        body: JSON.stringify({ nombre: nom, estrellas, texto: t, ramo: ramo || null }),
      })
      if (!r.ok) {
        const j = await r.json().catch(() => ({}))
        throw new Error(/Demasiadas/.test(j.message ?? '') ? j.message : 'No pudimos enviar tu reseña. Intenta de nuevo en un rato.')
      }
      try { localStorage.setItem(ENVIADA, String(Date.now())) } catch { /* nada */ }
      registrar('resena', { estrellas, ramo: ramo || null })
      setEstado('ok')
    } catch (err) {
      setEstado('listo')
      setError((err as Error).message)
    }
  }

  return (
    <section id="dejar" className="ik-sec ik-dejar" aria-labelledby="dejar-t">
      <div className="ik-pagos__head">
        <h2 id="dejar-t" className="ik-h2">Deja tu reseña</h2>
        <p className="ik-lead">¿Cómo te fue con tu ramo? Tu opinión ayuda a otras personas a elegir. La publicamos después de revisarla.</p>
      </div>
      <div className="ik-dejar__marco ik-marco ik-escena">
        {estado === 'ok' ? (
          <div className="ik-gracias ik-cambio" role="status">
            <svg className="ik-gracias__flor" viewBox="0 0 48 48" width="56" height="56" aria-hidden="true">
              {[0, 72, 144, 216, 288].map((a, i) => (
                <ellipse key={a} cx="24" cy="13" rx="6" ry="10" transform={`rotate(${a} 24 24)`} style={{ ['--i' as string]: i }} />
              ))}
              <circle cx="24" cy="24" r="3.5" />
            </svg>
            <h3>Gracias, {nombre.trim().split(' ')[0]}.</h3>
            <p>Recibimos tu reseña. Aparecerá aquí cuando la revisemos.</p>
          </div>
        ) : (
          <form className="ik-dejar__f" onSubmit={enviar} noValidate>
            <ElegirEstrellas valor={estrellas} onChange={setEstrellas} />
            <div className="ik-dejar__fila">
              <label>
                <span>Tu nombre</span>
                <input value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={40} autoComplete="given-name" placeholder="ej. Andrea M." />
              </label>
              <label>
                <span>Tu ramo <i>(opcional)</i></span>
                <select value={ramo} onChange={(e) => setRamo(e.target.value)}>
                  <option value="">Prefiero no decir</option>
                  {ramos.map((r) => <option key={r.id} value={r.nombre}>{r.nombre}</option>)}
                  <option value="Por encargo">Por encargo</option>
                </select>
              </label>
            </div>
            <label>
              <span>Tu reseña</span>
              <textarea value={texto} onChange={(e) => setTexto(e.target.value)} maxLength={MAX} rows={4}
                placeholder="¿Cómo llegó el ramo? ¿Qué le pareció a quien lo recibió?" />
              <small className="ik-dejar__cuenta">{texto.trim().length}/{MAX}</small>
            </label>
            <label className="ik-trampa" aria-hidden="true">
              <span>No llenar</span>
              <input tabIndex={-1} autoComplete="off" value={trampa} onChange={(e) => setTrampa(e.target.value)} />
            </label>
            {error && <p className="ik-dejar__error ik-cambio" role="alert">{error}</p>}
            <button type="submit" className="ik-btn ik-btn--solid ik-btn--wide" disabled={estado === 'enviando'}>
              {estado === 'enviando' ? 'Enviando…' : <>Enviar reseña <Flecha /></>}
            </button>
          </form>
        )}
      </div>
    </section>
  )
}

export default function PaginaResenas() {
  const lista = useResenas()
  return (
    <Pagina id="resenas">
      <section className="ik-sec ik-sec--portada ik-res-top" aria-label="Reseñas">
        <Portada titulo={<>Lo que <em>cuentan</em></>}>
          <p>
            Reseñas de quienes ya regalaron o recibieron un ramo de {MARCA.nombre}. Todas son de clientes reales
            y las publicamos tal como llegan.
          </p>
        </Portada>
        <Resumen lista={lista} />
      </section>
      {lista && lista.length > 0 && (
        <section className="ik-sec" aria-label="Todas las reseñas">
          <Lista lista={lista} />
        </section>
      )}
      <Dejar />
      <Instagram feed={INSTAGRAM_FEED} usuario={MARCA.instagram} enlace={igLink} />
    </Pagina>
  )
}
