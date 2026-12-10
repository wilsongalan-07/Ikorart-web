import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import Lenis from 'lenis'
import IkorartHero from './IkorartHero'
import { CATEGORIAS, MARCA, PAGOS, RAMOS, SERVICIOS, igLink, precio, waLink, type Categoria, type MetodoPago, type Ramo } from './ikorart.config'
import { TasaProvider, aBs, fechaTasa, formatoBs, formatoNum, formatoTasa, useTasa } from './tasa'
import isotipoCrema from './assets/isotipo-crema.png'
import logoCrema from './assets/logo-crema.png'

gsap.registerPlugin(ScrollTrigger)

function usePrefersReducedMotion() {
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

/** Tiny generated noise tile for the film-grain overlay (no image asset needed). */
function makeGrain(): string {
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

const Flecha = ({ c = '↗' }: { c?: string }) => <span aria-hidden="true">{c}</span>

/** Fecha local de hoy en formato yyyy-mm-dd (mínimo para los selectores de fecha). */
const hoyISO = () => {
  const d = new Date()
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}
const fechaLarga = (iso: string) => iso.split('-').reverse().join('/')

/** Abre WhatsApp en una pestaña nueva; si el navegador la bloquea, navega en la misma. */
function abrirWhatsApp(texto: string) {
  const url = waLink(texto)
  const w = window.open(url, '_blank', 'noopener')
  if (!w) window.location.href = url
}

/** Equivalente en bolívares a tasa euro BCV; no muestra nada mientras no haya tasa. */
function EnBs({ usd, className, conFecha }: { usd: number; className?: string; conFecha?: boolean }) {
  const { tasa } = useTasa()
  if (!tasa) return null
  return (
    <p className={className}>
      ≈ {formatoBs(aBs(usd, tasa))}
      {conFecha && <span> · tasa euro BCV {fechaTasa(tasa)}</span>}
    </p>
  )
}

/* -------------------------------------------------------- calculadora */
const leerNumero = (v: string) => {
  const n = Number(v.replace(/\s/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'))
  return Number.isFinite(n) && n >= 0 ? n : NaN
}

function Calculadora() {
  const { tasa, cargando } = useTasa()
  const [usd, setUsd] = useState('20')
  const [bs, setBs] = useState('')
  const [origen, setOrigen] = useState<'usd' | 'bs'>('usd')
  const nUsd = leerNumero(usd)
  const nBs = leerNumero(bs)
  const valUsd = origen === 'usd' ? usd : tasa && !Number.isNaN(nBs) ? formatoNum(nBs / tasa.valor) : ''
  const valBs = origen === 'bs' ? bs : tasa && !Number.isNaN(nUsd) ? formatoNum(aBs(nUsd, tasa)) : ''
  return (
    <div className="ik-calc" aria-labelledby="calc-t">
      <div className="ik-calc__head">
        <h3 id="calc-t">Calculadora en bolívares</h3>
        <p className="ik-calc__tasa" aria-live="polite">
          {tasa ? (
            <>Tasa euro BCV: <strong>{formatoTasa(tasa)}</strong> · {fechaTasa(tasa)}{tasa.guardada && ' (última guardada)'}</>
          ) : cargando ? 'Consultando la tasa euro del BCV…' : 'No pudimos consultar la tasa ahora. Te la confirmamos por WhatsApp.'}
        </p>
      </div>
      <div className="ik-calc__row">
        <label>
          <span>Dólares ($)</span>
          <input inputMode="decimal" value={valUsd} placeholder="0" disabled={!tasa}
            onChange={(e) => { setOrigen('usd'); setUsd(e.target.value) }} />
        </label>
        <span className="ik-calc__eq" aria-hidden="true">=</span>
        <label>
          <span>Bolívares (Bs)</span>
          <input inputMode="decimal" value={valBs} placeholder="0" disabled={!tasa}
            onChange={(e) => { setOrigen('bs'); setBs(e.target.value) }} />
        </label>
      </div>
      <p className="ik-calc__note">Monto referencial: precio en $ × tasa euro del BCV. Te confirmamos el monto exacto antes de pagar.</p>
    </div>
  )
}

/** Foto del ramo; sin foto, el isotipo sobre vino con la cantidad de flores. */
function FotoRamo({ r, className, eager }: { r: Ramo; className?: string; eager?: boolean }) {
  if (r.foto) {
    return <img className={className} src={r.foto} alt={r.alt ?? `Ramo ${r.nombre}`} width={800} height={1000} loading={eager ? 'eager' : 'lazy'} decoding="async" />
  }
  return (
    <span className={`ik-ph ik-ph--${r.categoria.toLowerCase()} ${className ?? ''}`} role="img" aria-label={`Ramo ${r.nombre}, ${r.flores}`}>
      <img src={isotipoCrema} alt="" width={400} height={400} />
      <span className="ik-ph__n">{r.flores}</span>
    </span>
  )
}

/* ------------------------------------------------------------- arreglos */
function Arreglos({ onPedir }: { onPedir: (r: Ramo) => void }) {
  const [filtro, setFiltro] = useState<Categoria | 'Todos'>('Todos')
  const lista = filtro === 'Todos' ? RAMOS : RAMOS.filter((r) => r.categoria === filtro)
  return (
    <section id="arreglos" className="ik-band" aria-labelledby="arreglos-t">
      <header className="ik-sec-head">
        <p className="ik-label">Colección</p>
        <h2 id="arreglos-t">Hechos a mano, <em>para decirlo todo.</em></h2>
        <p className="ik-lead">
          Cada ramo se arma a mano con flores frescas y follaje complementario, en el color que
          prefieras. Elige tu modelo y te confirmamos la disponibilidad por WhatsApp.
        </p>
      </header>
      <div className="ik-filtros" role="group" aria-label="Filtrar por flor">
        {(['Todos', ...CATEGORIAS] as const).map((c) => (
          <button key={c} type="button" className="ik-filtro" aria-pressed={filtro === c} onClick={() => setFiltro(c)}>
            {c}
          </button>
        ))}
      </div>
      <ul className="ik-cards">
        {lista.map((r) => (
          <li key={r.id} className="ik-card">
            <button type="button" className="ik-card__art" onClick={() => onPedir(r)} aria-label={`Ver ${r.nombre}`}>
              <FotoRamo r={r} />
              <span className="ik-card__price">{precio(r.precio)}</span>
            </button>
            <p className="ik-card__k">{r.flores}</p>
            <h3>{r.nombre}</h3>
            <p>{r.descripcion}</p>
            <EnBs usd={r.precio} className="ik-card__bs" />
            <button type="button" className="ik-btn ik-btn--line" onClick={() => onPedir(r)}>
              Pedir este ramo <Flecha />
            </button>
          </li>
        ))}
      </ul>
      <div className="ik-extra">
        <p className="ik-note">También armamos, por encargo:</p>
        <ul className="ik-chips">
          {SERVICIOS.map((sv) => (
            <li key={sv}>
              <a className="ik-btn" href={waLink(`Hola Ikorart, quiero cotizar: ${sv}.`)} target="_blank" rel="noopener">
                {sv} <Flecha />
              </a>
            </li>
          ))}
          <li>
            <a className="ik-btn" href={waLink('Hola Ikorart, quiero un arreglo personalizado.')} target="_blank" rel="noopener">
              Personalizado <Flecha />
            </a>
          </li>
        </ul>
      </div>
    </section>
  )
}

/* ------------------------------------------------------- ficha del ramo */
function FichaRamo({ ramo, onClose }: { ramo: Ramo | null; onClose: () => void }) {
  const { tasa } = useTasa()
  const ref = useRef<HTMLDialogElement>(null)
  const [fecha, setFecha] = useState('')
  const [color, setColor] = useState('')
  const [shown, setShown] = useState<Ramo | null>(ramo)

  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (ramo) {
      setShown(ramo)
      setFecha('')
      setColor('')
      if (!d.open) d.showModal()
    } else if (d.open) {
      d.close()
    }
  }, [ramo])

  const pedir = (e: FormEvent) => {
    e.preventDefault()
    if (!shown) return
    const lineas = [
      `Hola Ikorart, quiero pedir el ramo *${shown.nombre}* (${precio(shown.precio)}).`,
      shown.descripcion,
      tasa && `Equivalente: ${formatoBs(aBs(shown.precio, tasa))} (tasa euro BCV del ${fechaTasa(tasa)}).`,
      fecha
        ? `¿Tienen disponibilidad para el ${fechaLarga(fecha)}?`
        : '¿Tienen disponibilidad? Quisiera coordinar la fecha de entrega.',
      color.trim() && `Color de preferencia: ${color.trim()}`,
    ].filter(Boolean)
    abrirWhatsApp(lineas.join('\n'))
    onClose()
  }

  return (
    <dialog
      ref={ref}
      className="ik-ficha"
      aria-labelledby="ficha-t"
      onClose={onClose}
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
      data-lenis-prevent
    >
      {shown && (
        <form className="ik-ficha__in" onSubmit={pedir}>
          <FotoRamo r={shown} className="ik-ficha__img" eager />
          <div className="ik-ficha__body">
            <button type="button" className="ik-ficha__x" onClick={onClose} aria-label="Cerrar">×</button>
            <p className="ik-label">{shown.flores}</p>
            <h3 id="ficha-t">{shown.nombre}</h3>
            <p className="ik-ficha__desc">{shown.descripcion}</p>
            <p className="ik-ficha__price">{precio(shown.precio)}</p>
            <EnBs usd={shown.precio} className="ik-ficha__bs" conFecha />
            <div className="ik-ficha__fields">
              <label>
                <span>Fecha de entrega <i>(opcional)</i></span>
                <input type="date" value={fecha} min={hoyISO()} onChange={(e) => setFecha(e.target.value)} />
              </label>
              <label>
                <span>Color de preferencia <i>(opcional)</i></span>
                <input value={color} onChange={(e) => setColor(e.target.value)} placeholder="ej. rojo" maxLength={40} />
              </label>
            </div>
            <button type="submit" className="ik-btn ik-btn--solid ik-btn--wide">
              Pedir ahora por WhatsApp <Flecha />
            </button>
            <p className="ik-ficha__hint">Te confirmamos disponibilidad y forma de pago por WhatsApp.</p>
          </div>
        </form>
      )}
    </dialog>
  )
}

/* ---------------------------------------------------------------- pagos */
function DatoPago({ etiqueta, valor }: { etiqueta: string; valor: string }) {
  const [copiado, setCopiado] = useState(false)
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(valor)
      setCopiado(true)
      setTimeout(() => setCopiado(false), 1800)
    } catch {
      /* el navegador no permitió copiar: el dato sigue visible para copiarlo a mano */
    }
  }
  return (
    <div className="ik-dato">
      <dt>{etiqueta}</dt>
      <dd>
        {valor ? <span className="ik-dato__v">{valor}</span> : <span className="ik-dato__pend">Por completar</span>}
        <button type="button" className="ik-copy" onClick={copiar} disabled={!valor} aria-label={`Copiar ${etiqueta}`}>
          {copiado ? 'Copiado' : 'Copiar'}
        </button>
      </dd>
    </div>
  )
}

function Pagos({ ramo }: { ramo: Ramo | null }) {
  const { tasa } = useTasa()
  const [metodo, setMetodo] = useState<MetodoPago['id']>('binance')
  const [nombre, setNombre] = useState('')
  const [arreglo, setArreglo] = useState<string>(RAMOS.find((r) => r.foto)?.nombre ?? RAMOS[0].nombre)
  const [fecha, setFecha] = useState('')
  const [referencia, setReferencia] = useState('')
  const tabs = useRef<(HTMLButtonElement | null)[]>([])
  const actual = PAGOS.find((p) => p.id === metodo)!
  const elegido = RAMOS.find((r) => r.nombre === arreglo)

  // el último ramo abierto en la colección queda preseleccionado en el formulario
  useEffect(() => {
    if (ramo) setArreglo(ramo.nombre)
  }, [ramo])

  const onKey = (e: KeyboardEvent, i: number) => {
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!d) return
    e.preventDefault()
    const n = (i + d + PAGOS.length) % PAGOS.length
    setMetodo(PAGOS[n].id)
    tabs.current[n]?.focus()
  }

  const enviar = (e: FormEvent) => {
    e.preventDefault()
    const lineas = [
      'Hola Ikorart, quiero confirmar mi pedido.',
      nombre && `Nombre: ${nombre.trim()}`,
      `Arreglo: ${arreglo}${elegido ? ` (${precio(elegido.precio)})` : ''}`,
      fecha && `Fecha de entrega: ${fechaLarga(fecha)}`,
      `Método de pago: ${actual.nombre} (${actual.moneda})`,
      actual.id === 'bolivares' && elegido && tasa &&
        `Monto en bolívares: ${formatoBs(aBs(elegido.precio, tasa))} (tasa euro BCV del ${fechaTasa(tasa)}: ${formatoTasa(tasa)} por €)`,
      referencia && `Referencia / comprobante: ${referencia.trim()}`,
      'Adjunto la captura del pago.',
    ].filter(Boolean)
    abrirWhatsApp(lineas.join('\n'))
  }

  return (
    <section id="pagos" className="ik-band ik-band--deep" aria-labelledby="pagos-t">
      <header className="ik-sec-head">
        <p className="ik-label">Pagos</p>
        <h2 id="pagos-t">Paga como <em>prefieras.</em></h2>
        <p className="ik-lead">
          Aceptamos Binance Pay, bolívares y Zelle. Confirmamos tu pedido y el monto por WhatsApp, pagas
          con el método que elijas y nos envías el comprobante.
        </p>
      </header>

      <div className="ik-pay">
        <div className="ik-pay__methods">
          <div className="ik-tabs" role="tablist" aria-label="Método de pago">
            {PAGOS.map((p, i) => (
              <button
                key={p.id}
                ref={(el) => { tabs.current[i] = el }}
                role="tab"
                id={`tab-${p.id}`}
                aria-selected={metodo === p.id}
                aria-controls={`panel-${p.id}`}
                tabIndex={metodo === p.id ? 0 : -1}
                className="ik-tab"
                onClick={() => setMetodo(p.id)}
                onKeyDown={(e) => onKey(e, i)}
              >
                <span className="ik-tab__n">{p.nombre}</span>
                <span className="ik-tab__m">{p.moneda}</span>
              </button>
            ))}
          </div>

          <div className="ik-panel" role="tabpanel" id={`panel-${actual.id}`} aria-labelledby={`tab-${actual.id}`}>
            <p className="ik-panel__res">{actual.resumen}</p>
            <dl className="ik-datos">
              {actual.datos.map((d) => <DatoPago key={d.etiqueta} {...d} />)}
            </dl>
            <ol className="ik-pasos">
              {actual.pasos.map((s) => <li key={s}>{s}</li>)}
            </ol>
          </div>
          <Calculadora />
        </div>

        <form className="ik-order" onSubmit={enviar}>
          <h3>Confirma tu pedido</h3>
          <p className="ik-order__hint">Abrimos WhatsApp con tu mensaje listo para enviar.</p>
          <label>
            <span>Tu nombre</span>
            <input value={nombre} onChange={(e) => setNombre(e.target.value)} autoComplete="name" placeholder="ej. Andrea" maxLength={60} />
          </label>
          <label>
            <span>Arreglo</span>
            <select value={arreglo} onChange={(e) => setArreglo(e.target.value)}>
              {CATEGORIAS.map((c) => (
                <optgroup key={c} label={c}>
                  {RAMOS.filter((r) => r.categoria === c).map((r) => (
                    <option key={r.id} value={r.nombre}>{r.nombre} · {r.flores} — {precio(r.precio)}</option>
                  ))}
                </optgroup>
              ))}
              {SERVICIOS.map((sv) => <option key={sv}>{sv}</option>)}
              <option>Personalizado</option>
            </select>
          </label>
          <label>
            <span>Fecha de entrega</span>
            <input type="date" value={fecha} min={hoyISO()} onChange={(e) => setFecha(e.target.value)} />
          </label>
          <label>
            <span>Referencia del pago <i>(opcional)</i></span>
            <input value={referencia} onChange={(e) => setReferencia(e.target.value)} placeholder="ej. 004512" maxLength={60} />
          </label>
          <p className="ik-order__method">
            Pagas con <strong>{actual.nombre}</strong>
            {elegido && <> · {precio(elegido.precio)}{tasa && <> ≈ {formatoBs(aBs(elegido.precio, tasa))}</>}</>}
          </p>
          <button type="submit" className="ik-btn ik-btn--solid ik-btn--wide">
            Enviar comprobante por WhatsApp <Flecha />
          </button>
        </form>
      </div>
    </section>
  )
}

/* -------------------------------------------------------------- cierre */
function Cierre() {
  return (
    <footer className="ik-band ik-close" aria-labelledby="cierre-t">
      <img className="ik-close__mark" src={isotipoCrema} alt="" aria-hidden="true" />
      <h2 id="cierre-t">¿A quién le vas a <em>regalar flores</em> hoy?</h2>
      <div className="ik-cta ik-cta--center">
        <a className="ik-btn ik-btn--solid" href={waLink('Hola Ikorart, quiero regalar flores.')} target="_blank" rel="noopener">
          Escríbenos por WhatsApp <Flecha />
        </a>
        <a className="ik-btn" href={igLink} target="_blank" rel="noopener">
          Síguenos en Instagram <Flecha />
        </a>
      </div>
      <div className="ik-foot">
        <img src={logoCrema} alt={`${MARCA.nombre} — ${MARCA.lema}`} width={1200} height={379} />
        <ul>
          <li><span>WhatsApp</span><a href={waLink('Hola Ikorart')} target="_blank" rel="noopener">{MARCA.whatsappVisible}</a></li>
          <li><span>Instagram</span><a href={igLink} target="_blank" rel="noopener">@{MARCA.instagram}</a></li>
          <li><span>Estamos en</span>{MARCA.ciudad}, {MARCA.pais}</li>
        </ul>
        <p className="ik-foot__c">© {new Date().getFullYear()} {MARCA.nombre} — {MARCA.lema}</p>
      </div>
    </footer>
  )
}

/* ----------------------------------------------------------------- app */
export default function App() {
  const reduced = usePrefersReducedMotion()
  const [grain] = useState(makeGrain)
  const [fab, setFab] = useState(false)
  const [ficha, setFicha] = useState<Ramo | null>(null)
  const [ultimo, setUltimo] = useState<Ramo | null>(null)
  const lenisRef = useRef<Lenis | null>(null)
  const abrirFicha = (r: Ramo) => { setFicha(r); setUltimo(r) }

  useEffect(() => {
    if (reduced) return
    const lenis = new Lenis({ lerp: 0.085, anchors: true })
    lenisRef.current = lenis
    lenis.on('scroll', ScrollTrigger.update)
    const tick = (t: number) => lenis.raf(t * 1000)
    gsap.ticker.add(tick)
    gsap.ticker.lagSmoothing(0)
    return () => {
      gsap.ticker.remove(tick)
      lenis.destroy()
      lenisRef.current = null
    }
  }, [reduced])

  // la página no se desplaza detrás de la ficha abierta
  useEffect(() => {
    const l = lenisRef.current
    if (ficha) l?.stop()
    else l?.start()
  }, [ficha])

  // floating WhatsApp button appears once the hero story is behind you
  useEffect(() => {
    const target = document.getElementById('arreglos')
    if (!target) return
    const fabObserver = new IntersectionObserver(
      ([e]) => setFab(e.isIntersecting || e.boundingClientRect.top < 0),
      { rootMargin: '0px 0px -40% 0px' },
    )
    fabObserver.observe(target)
    return () => fabObserver.disconnect()
  }, [])

  return (
    <TasaProvider>
    <main className="rs-root" style={{ ['--rs-grain' as string]: grain }}>
      <IkorartHero reduced={reduced} />
      <Arreglos onPedir={abrirFicha} />
      <Pagos ramo={ultimo} />
      <Cierre />
      <a
        className={`ik-fab${fab ? ' is-on' : ''}`}
        href={waLink('Hola Ikorart, quiero pedir unas flores.')}
        target="_blank"
        rel="noopener"
        aria-hidden={!fab}
        tabIndex={fab ? 0 : -1}
      >
        <span className="ik-fab__dot" aria-hidden="true" />
        WhatsApp
      </a>
      <FichaRamo ramo={ficha} onClose={() => setFicha(null)} />
    </main>
    </TasaProvider>
  )
}
