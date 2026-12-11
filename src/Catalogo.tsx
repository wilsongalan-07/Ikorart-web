import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import {
  CATEGORIAS, INSTAGRAM_FEED, MARCA, PAGOS, RAMOS, SERVICIOS, ZONAS, horarioTexto, igLink, precio, waLink,
  type Categoria, type MetodoPago, type Ramo,
} from './ikorart.config'
import { TasaProvider, aBs, fechaTasa, formatoBs, formatoNum, formatoTasa, useTasa } from './tasa'
import {
  AVISO_ANTICIPACION, EnBs, FabWhatsApp, Flecha, FotoRamo, INICIO_URL, Pie, abrirWhatsApp, fechaLarga, minimoISO, useLenis,
  usePrefersReducedMotion, useRevelar,
} from './comun'
import { registrar, registrarVista } from './metricas'
import { Instagram } from './Instagram'
import logoCrema from './assets/logo-crema.png'

/* ------------------------------------------------------------ cabecera */
function TasaCorta() {
  const { tasa, cargando } = useTasa()
  if (tasa) {
    return (
      <p className="ik-top__tasa" title={`Tasa euro del BCV del ${fechaTasa(tasa)}`}>
        <span>Euro BCV</span> <strong>{formatoTasa(tasa)}</strong>
      </p>
    )
  }
  return <p className="ik-top__tasa"><span>{cargando ? 'Consultando tasa…' : 'Tasa por WhatsApp'}</span></p>
}

function Cabecera() {
  return (
    <header className="ik-top">
      <a className="ik-top__logo" href={INICIO_URL} aria-label={`${MARCA.nombre}, inicio`}>
        <img src={logoCrema} alt={`${MARCA.nombre} — ${MARCA.lema}`} width={1200} height={379} />
      </a>
      <nav className="ik-top__nav" aria-label="Secciones">
        <a href="#coleccion">Colección</a>
        <a href="#encargos">Encargos</a>
        <a href="#pagos">Pagos</a>
        <a href="#preguntas">Preguntas</a>
        <a href={INICIO_URL}>Inicio</a>
      </nav>
      <TasaCorta />
    </header>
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
    <div className="ik-calc">
      <h3 id="calc-t">Calculadora en bolívares</h3>
      <p className="ik-calc__tasa" aria-live="polite">
        {tasa ? (
          <>Tasa euro BCV: <strong>{formatoTasa(tasa)}</strong> · {fechaTasa(tasa)}{tasa.guardada && ' (última guardada)'}</>
        ) : cargando ? 'Consultando la tasa euro del BCV…' : 'No pudimos consultar la tasa ahora. Te la confirmamos por WhatsApp.'}
      </p>
      <div className="ik-calc__row" role="group" aria-labelledby="calc-t">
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

/* ------------------------------------------------------------ colección */
function Coleccion({ onPedir }: { onPedir: (r: Ramo) => void }) {
  const { tasa } = useTasa()
  const [filtro, setFiltro] = useState<Categoria | 'Todos'>('Todos')
  const lista = filtro === 'Todos' ? RAMOS : RAMOS.filter((r) => r.categoria === filtro)
  return (
    <section id="coleccion" className="ik-sec" aria-labelledby="coleccion-t">
      <div className="ik-intro">
        <h1 id="coleccion-t">El catálogo</h1>
        <div className="ik-intro__txt">
          <p>
            Ramos armados a mano en {MARCA.ciudad}, con flores frescas y follaje complementario, en el color
            que prefieras. Elige tu modelo y te confirmamos la disponibilidad por WhatsApp.
          </p>
          <p className="ik-intro__hora">
            Atendemos de {horarioTexto} · {AVISO_ANTICIPACION}
          </p>
          <p className="ik-intro__tasa">
            {tasa
              ? <>Precios en dólares, con su equivalente en bolívares a tasa euro BCV del {fechaTasa(tasa)}.</>
              : <>Precios en dólares. El equivalente en bolívares aparece al cargar la tasa del BCV.</>}
          </p>
        </div>
      </div>

      <div className="ik-filtros" role="group" aria-label="Filtrar por flor">
        {(['Todos', ...CATEGORIAS] as const).map((c) => (
          <button key={c} type="button" className="ik-filtro" aria-pressed={filtro === c} onClick={() => setFiltro(c)}>
            {c}
            <span className="ik-filtro__n">{c === 'Todos' ? RAMOS.length : RAMOS.filter((r) => r.categoria === c).length}</span>
          </button>
        ))}
      </div>

      <ul key={filtro} className="ik-cards ik-cascada">
        {lista.map((r, i) => (
          <li key={r.id} className="ik-card">
            <button type="button" className="ik-card__art" onClick={() => onPedir(r)} aria-label={`Ver ${r.nombre}, ${precio(r.precio)}`}>
              <FotoRamo r={r} eager={i < 3} sizes="(max-width: 560px) 100vw, (max-width: 1080px) 50vw, 33vw" />
              <span className="ik-card__price">{precio(r.precio)}</span>
            </button>
            <div className="ik-card__row">
              <h2>{r.nombre}</h2>
            </div>
            <div className="ik-card__row ik-card__row--sub">
              <p className="ik-card__k">{r.flores}</p>
              <EnBs usd={r.precio} className="ik-card__bs" />
            </div>
            <button type="button" className="ik-link" onClick={() => onPedir(r)}>
              Pedir este ramo <Flecha dir="e" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

/* ------------------------------------------------------------ encargos */
const ENCARGOS: { nombre: string; texto: string }[] = [
  { nombre: SERVICIOS[0], texto: 'Rosas y flores mixtas en caja, listas para regalar.' },
  { nombre: SERVICIOS[1], texto: 'Ramos de novia, centros de mesa y flores para el evento.' },
  { nombre: SERVICIOS[2], texto: 'Cumpleaños, aniversarios, San Valentín y Día de la Madre.' },
  { nombre: 'Personalizado', texto: 'Cuéntanos la idea, el color y la ocasión, y lo armamos contigo.' },
]

function Encargos() {
  return (
    <section id="encargos" className="ik-sec ik-encargos" aria-labelledby="encargos-t">
      <div className="ik-encargos__head">
        <h2 id="encargos-t" className="ik-h2">Por encargo</h2>
        <p className="ik-lead">Para regalos y fechas que se planean con tiempo. Escríbenos y te enviamos opciones y precio.</p>
      </div>
      <ul className="ik-lista">
        {ENCARGOS.map((e) => (
          <li key={e.nombre}>
            <a href={waLink(`Hola Ikorart, quiero cotizar: ${e.nombre}.`)} target="_blank" rel="noopener"
              onClick={() => registrar('whatsapp', { desde: 'encargo', encargo: e.nombre })}>
              <span className="ik-lista__n">{e.nombre}</span>
              <span className="ik-lista__t">{e.texto}</span>
              <span className="ik-lista__a">Cotizar <Flecha /></span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  )
}

/* ----------------------------------------------------------------- entrega */
type Entrega = {
  modo: 'pickup' | 'delivery'
  zona: string | null   // zona de la lista
  precio: number | null // delivery en $ de esa zona
  cotizar: boolean      // la dirección no aparece: pide cotización especial
  direccion: string
}
const ENTREGA_INICIAL: Entrega = { modo: 'pickup', zona: null, precio: null, cotizar: false, direccion: '' }

/** Líneas del mensaje de WhatsApp según la entrega elegida. */
function lineasEntrega(e: Entrega): string[] {
  if (e.modo === 'pickup') return ['Entrega: pick-up (la ubicación me la envían al confirmar la compra).']
  if (e.cotizar) {
    return [
      `Entrega: delivery a una dirección que no aparece en la lista: ${e.direccion.trim() || 'por confirmar'}.`,
      'Quisiera la cotización especial de delivery para esa dirección (tiene costo adicional).',
    ]
  }
  if (e.zona && e.precio) return [`Entrega: delivery, zona ${e.zona} (delivery ${precio(e.precio)}).`]
  return ['Entrega: delivery (por confirmar la zona).']
}

/** Delivery que suma al total en dólares (0 si es pick-up o está por cotizar). */
const extraEntrega = (e: Entrega) => (e.modo === 'delivery' && !e.cotizar && e.precio ? e.precio : 0)

function Entrega({ value, onChange }: { value: Entrega; onChange: (e: Entrega) => void }) {
  const [q, setQ] = useState('')
  const termino = q.trim().toLowerCase()
  const grupos = ZONAS.map((g) => ({
    ...g,
    lugares: g.lugares.filter((l) => !termino || l.toLowerCase().includes(termino)),
  })).filter((g) => g.lugares.length)
  const hayZonas = grupos.length > 0

  return (
    <fieldset className="ik-entrega">
      <legend className="ik-entrega__leg">Entrega</legend>
      <div className="ik-tabs ik-tabs--2" role="radiogroup" aria-label="Pick-up o delivery">
        {([['pickup', 'Pick-up'], ['delivery', 'Delivery']] as const).map(([id, nombre]) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={value.modo === id}
            className="ik-tab"
            onClick={() => onChange({ ...ENTREGA_INICIAL, modo: id })}
          >
            <span className="ik-tab__n">{nombre}</span>
            <span className="ik-tab__m">{id === 'pickup' ? 'Gratis' : 'Desde $2'}</span>
          </button>
        ))}
      </div>

      {value.modo === 'pickup' && (
        <p className="ik-entrega__nota ik-cambio">
          Retiras en nuestro estudio. Te enviamos la ubicación por WhatsApp al terminar la compra.
        </p>
      )}

      {value.modo === 'delivery' && (
        <div className="ik-entrega__del ik-cambio">
          {value.zona && !value.cotizar && (
            <p className="ik-entrega__ok">
              Zona: <strong>{value.zona}</strong> · delivery <strong>{precio(value.precio ?? 0)}</strong>{' '}
              <button type="button" className="ik-link" onClick={() => onChange({ ...value, zona: null, precio: null })}>Cambiar</button>
            </p>
          )}

          <label className="ik-entrega__buscar">
            <span>Busca tu zona o urbanización</span>
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="ej. Tarapío, Sambil, Naranjal" autoComplete="off" />
          </label>

          <div className="ik-zonas">
            {grupos.map((g) => (
              <div key={g.precio} className="ik-zonas__g">
                <p className="ik-zonas__p"><strong>Delivery {precio(g.precio)}</strong> <span>· {g.lugares.length} zonas</span></p>
                <ul className="ik-chips">
                  {g.lugares.map((l) => {
                    const activa = value.zona === l && !value.cotizar
                    return (
                      <li key={l}>
                        <button
                          type="button"
                          className="ik-chip"
                          aria-pressed={activa}
                          onClick={() => onChange({ modo: 'delivery', zona: l, precio: g.precio, cotizar: false, direccion: '' })}
                        >
                          {l}
                        </button>
                      </li>
                    )
                  })}
                </ul>
              </div>
            ))}
          </div>
          {!hayZonas && <p className="ik-entrega__vacio">Esa zona no aparece en la lista.</p>}

          {!value.cotizar ? (
            <button
              type="button"
              className="ik-link ik-entrega__cot"
              onClick={() => onChange({ modo: 'delivery', zona: null, precio: null, cotizar: true, direccion: '' })}
            >
              ¿No aparece tu dirección? Pide cotización especial <Flecha dir="e" />
            </button>
          ) : (
            <div className="ik-entrega__dir">
              <label>
                <span>Tu dirección</span>
                <textarea
                  rows={2}
                  maxLength={160}
                  value={value.direccion}
                  onChange={(e) => onChange({ ...value, direccion: e.target.value })}
                  placeholder="Urbanización, calle y referencia"
                />
              </label>
              <p className="ik-entrega__nota">
                Esa dirección tiene un costo adicional. Te confirmamos el precio por WhatsApp.{' '}
                <button type="button" className="ik-link" onClick={() => onChange(ENTREGA_INICIAL)}>Volver a la lista</button>
              </p>
            </div>
          )}
        </div>
      )}
    </fieldset>
  )
}

/** Total del pedido: ramo + delivery (si lo hay) y su equivalente en bolívares. */
function Total({ base, entrega, metodo }: { base: number | null; entrega: Entrega; metodo?: string }) {
  const { tasa } = useTasa()
  if (base == null) return metodo ? <p className="ik-order__method">Pagas con <strong>{metodo}</strong></p> : null
  const extra = extraEntrega(entrega)
  const total = base + extra
  return (
    <div className="ik-total">
      {extra > 0 && <p className="ik-total__l">Ramo {precio(base)} + delivery {precio(extra)}</p>}
      <p className="ik-total__v">
        <span>Total {metodo && <>· {metodo}</>}</span>
        <strong>{precio(total)}</strong>
        {tasa && <em>≈ {formatoBs(aBs(total, tasa))}</em>}
      </p>
      {entrega.modo === 'delivery' && entrega.cotizar && <p className="ik-total__l">Más el delivery de tu dirección (por cotizar)</p>}
      {entrega.modo === 'delivery' && !entrega.cotizar && !entrega.zona && <p className="ik-total__l">Falta elegir la zona de delivery</p>}
    </div>
  )
}

/* ------------------------------------------------- tarjeta de dedicatoria */
const MAX_TARJETA = 200

function Tarjeta({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <label className="ik-tarjeta">
      <span>Mensaje para la tarjeta <i>(opcional)</i></span>
      <textarea
        rows={3}
        maxLength={MAX_TARJETA}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="ej. Feliz aniversario, mi amor. Gracias por cada día."
      />
      <small aria-live="polite">{value.length}/{MAX_TARJETA} · lo incluimos en la tarjeta del ramo</small>
    </label>
  )
}
const lineaTarjeta = (t: string) => (t.trim() ? `Tarjeta de dedicatoria: “${t.trim().replace(/\s+/g, ' ')}”` : '')

/* ------------------------------------------------------- ficha del ramo */
function FichaRamo({ ramo, onClose }: { ramo: Ramo | null; onClose: () => void }) {
  const { tasa } = useTasa()
  const ref = useRef<HTMLDialogElement>(null)
  const [fecha, setFecha] = useState('')
  const [color, setColor] = useState('')
  const [tarjeta, setTarjeta] = useState('')
  const [entrega, setEntrega] = useState<Entrega>(ENTREGA_INICIAL)
  const [shown, setShown] = useState<Ramo | null>(ramo)

  const cierre = useRef<number | undefined>(undefined)
  useEffect(() => {
    const d = ref.current
    if (!d) return
    window.clearTimeout(cierre.current)
    d.classList.remove('is-closing')
    if (ramo) {
      setShown(ramo)
      setFecha('')
      setColor('')
      setTarjeta('')
      setEntrega(ENTREGA_INICIAL)
      if (!d.open) d.showModal()
    } else if (d.open) {
      // salida más corta que la entrada; sin movimiento, se cierra al instante
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) d.close()
      else {
        d.classList.add('is-closing')
        cierre.current = window.setTimeout(() => {
          d.classList.remove('is-closing')
          d.close()
        }, 240)
      }
    }
  }, [ramo])

  const pedir = (e: FormEvent) => {
    e.preventDefault()
    if (!shown) return
    const total = shown.precio + extraEntrega(entrega)
    const lineas = [
      `Hola Ikorart, quiero pedir el ramo *${shown.nombre}* (${precio(shown.precio)}).`,
      shown.descripcion,
      ...lineasEntrega(entrega),
      `Total: ${precio(total)}${tasa ? ` ≈ ${formatoBs(aBs(total, tasa))} (tasa euro BCV del ${fechaTasa(tasa)})` : ''}${entrega.cotizar ? ' + delivery por cotizar' : ''}.`,
      fecha
        ? `¿Tienen disponibilidad para el ${fechaLarga(fecha)}?`
        : '¿Tienen disponibilidad? Quisiera coordinar la fecha de entrega.',
      color.trim() && `Color de preferencia: ${color.trim()}`,
      lineaTarjeta(tarjeta),
    ].filter(Boolean) as string[]
    registrar('pedido', {
      desde: 'ficha', ramo: shown.nombre, total, entrega: entrega.modo, zona: entrega.zona ?? (entrega.cotizar ? 'cotizar' : null),
      tarjeta: Boolean(tarjeta.trim()),
    })
    abrirWhatsApp(lineas.join('\n'))
    onClose()
  }

  return (
    <dialog
      ref={ref}
      className="ik-ficha"
      aria-labelledby="ficha-t"
      onClose={onClose}
      onCancel={(e) => { e.preventDefault(); onClose() }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
      data-lenis-prevent
    >
      {shown && (
        <form className="ik-ficha__in" onSubmit={pedir}>
          <FotoRamo r={shown} className="ik-ficha__img" eager />
          <div className="ik-ficha__body">
            <button type="button" className="ik-ficha__x" onClick={onClose} aria-label="Cerrar">
              <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M3.5 3.5l9 9M12.5 3.5l-9 9" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" /></svg>
            </button>
            <h2 id="ficha-t">{shown.nombre}</h2>
            <p className="ik-ficha__k">{shown.flores}</p>
            <p className="ik-ficha__desc">{shown.descripcion}</p>
            <div className="ik-ficha__price">
              <p>{precio(shown.precio)}</p>
              <EnBs usd={shown.precio} className="ik-ficha__bs" conFecha />
            </div>
            <div className="ik-ficha__fields">
              <label>
                <span>Fecha de entrega <i>(opcional)</i></span>
                <input type="date" value={fecha} min={minimoISO()} onChange={(e) => setFecha(e.target.value)} />
              </label>
              <label>
                <span>Color de preferencia <i>(opcional)</i></span>
                <input value={color} onChange={(e) => setColor(e.target.value)} placeholder="ej. rojo" maxLength={40} />
              </label>
            </div>
            <p className="ik-aviso">{AVISO_ANTICIPACION} Horario: {horarioTexto}</p>
            <Tarjeta value={tarjeta} onChange={setTarjeta} />
            <Entrega value={entrega} onChange={setEntrega} />
            <Total base={shown.precio} entrega={entrega} />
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
  const [tarjeta, setTarjeta] = useState('')
  const [entrega, setEntrega] = useState<Entrega>(ENTREGA_INICIAL)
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
    const total = elegido ? elegido.precio + extraEntrega(entrega) : null
    const lineas = [
      'Hola Ikorart, quiero confirmar mi pedido.',
      nombre && `Nombre: ${nombre.trim()}`,
      `Arreglo: ${arreglo}${elegido ? ` (${precio(elegido.precio)})` : ''}`,
      fecha && `Fecha de entrega: ${fechaLarga(fecha)}`,
      ...lineasEntrega(entrega),
      `Método de pago: ${actual.nombre} (${actual.moneda})`,
      total != null && `Total: ${precio(total)}${entrega.cotizar ? ' + delivery por cotizar' : ''}`,
      actual.id === 'bolivares' && total != null && tasa &&
        `Monto en bolívares: ${formatoBs(aBs(total, tasa))} (tasa euro BCV del ${fechaTasa(tasa)}: ${formatoTasa(tasa)} por €)`,
      lineaTarjeta(tarjeta),
      referencia && `Referencia / comprobante: ${referencia.trim()}`,
      'Adjunto la captura del pago.',
    ].filter(Boolean) as string[]
    registrar('pedido', {
      desde: 'formulario', ramo: arreglo, total, metodo: actual.nombre, entrega: entrega.modo,
      zona: entrega.zona ?? (entrega.cotizar ? 'cotizar' : null), tarjeta: Boolean(tarjeta.trim()),
    })
    abrirWhatsApp(lineas.join('\n'))
  }

  return (
    <section id="pagos" className="ik-sec ik-pagos" aria-labelledby="pagos-t">
      <div className="ik-pagos__head">
        <h2 id="pagos-t" className="ik-h2">Formas de pago</h2>
        <p className="ik-lead">
          Binance Pay, bolívares o Zelle. Te confirmamos el pedido y el monto por WhatsApp, pagas con el método
          que elijas y nos envías el comprobante.
        </p>
      </div>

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

          <div key={actual.id} className="ik-panel ik-cambio" role="tabpanel" id={`panel-${actual.id}`} aria-labelledby={`tab-${actual.id}`}>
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
                    <option key={r.id} value={r.nombre}>{r.nombre} · {r.flores} · {precio(r.precio)}</option>
                  ))}
                </optgroup>
              ))}
              {SERVICIOS.map((sv) => <option key={sv}>{sv}</option>)}
              <option>Personalizado</option>
            </select>
          </label>
          <label>
            <span>Fecha de entrega</span>
            <input type="date" value={fecha} min={minimoISO()} onChange={(e) => setFecha(e.target.value)} />
            <small className="ik-aviso">{AVISO_ANTICIPACION}</small>
          </label>
          <label>
            <span>Referencia del pago <i>(opcional)</i></span>
            <input value={referencia} onChange={(e) => setReferencia(e.target.value)} placeholder="ej. 004512" maxLength={60} />
          </label>
          <Tarjeta value={tarjeta} onChange={setTarjeta} />
          <Entrega value={entrega} onChange={setEntrega} />
          <Total base={elegido ? elegido.precio : null} entrega={entrega} metodo={actual.nombre} />
          <button type="submit" className="ik-btn ik-btn--solid ik-btn--wide">
            Enviar comprobante por WhatsApp <Flecha />
          </button>
        </form>
      </div>
    </section>
  )
}

/* ---------------------------------------------------- preguntas frecuentes */
const zonasMin = Math.min(...ZONAS.map((z) => z.precio))
const zonasMax = Math.max(...ZONAS.map((z) => z.precio))

const PREGUNTAS: { p: string; r: string }[] = [
  {
    p: '¿Con cuánta anticipación debo hacer mi pedido?',
    r: `Con mínimo un día de anticipación. Para fechas especiales (San Valentín, Día de la Madre, el 21 de septiembre o graduaciones) te recomendamos reservar con más tiempo, porque la agenda se llena.`,
  },
  {
    p: '¿Cuál es el horario de atención?',
    r: `Atendemos de ${horarioTexto}, y los pedidos y reservas se hacen por WhatsApp; si escribes fuera del horario, te respondemos al abrir.`,
  },
  {
    p: '¿Hacen delivery?',
    r: `Sí, en Valencia, por zonas, desde ${precio(zonasMin)} hasta ${precio(zonasMax)}. Al pedir eliges tu zona y el delivery se suma al total. Si tu dirección no aparece en la lista, pides una cotización especial (tiene costo adicional). También puedes retirar gratis con pick-up: te enviamos la ubicación al confirmar la compra.`,
  },
  {
    p: '¿Cómo puedo pagar?',
    r: 'Con Binance Pay, en bolívares (Pago Móvil) o con Zelle. Te confirmamos el pedido y el monto por WhatsApp, pagas con el método que elijas y nos envías el comprobante.',
  },
  {
    p: '¿Cómo se calcula el precio en bolívares?',
    r: 'Los precios están en dólares. El monto en bolívares se calcula con la tasa euro del BCV del día, que la página consulta sola. Antes de pagar te confirmamos el monto exacto.',
  },
  {
    p: '¿Puedo incluir una tarjeta con dedicatoria?',
    r: 'Sí. Al pedir, escribe tu mensaje en «Mensaje para la tarjeta» y lo incluimos con el ramo, hecho para esa persona.',
  },
  {
    p: '¿Puedo elegir el color de las flores?',
    r: 'Sí, indica el color de tu preferencia al pedir. Te confirmamos la disponibilidad por WhatsApp antes de preparar el ramo.',
  },
  {
    p: '¿Hacen arreglos personalizados?',
    r: 'Sí. Además del catálogo hacemos box, rosas eternas, ramos de grado, bodas, eventos y arreglos a tu medida. Cuéntanos la idea, el color y la ocasión, y te enviamos opciones y precio.',
  },
  {
    p: '¿Cómo cuido mis flores para que duren más?',
    r: 'Corta la punta de los tallos en diagonal, ponlas en agua fresca y limpia, y cámbiala cada uno o dos días. Quita las hojas que queden bajo el agua y mantén el ramo lejos del sol directo y del calor.',
  },
]

function Preguntas() {
  return (
    <section id="preguntas" className="ik-sec ik-faq" aria-labelledby="preguntas-t">
      <div className="ik-faq__head">
        <h2 id="preguntas-t" className="ik-h2">Preguntas frecuentes</h2>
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

/* ----------------------------------------------------------------- página */
export default function Catalogo() {
  const reduced = usePrefersReducedMotion()
  const lenisRef = useLenis(reduced)
  const [ficha, setFicha] = useState<Ramo | null>(null)
  const [ultimo, setUltimo] = useState<Ramo | null>(null)
  const [fab, setFab] = useState(false)
  const abrirFicha = (r: Ramo) => {
    setFicha(r)
    setUltimo(r)
    registrar('ramo', { ramo: r.nombre, precio: r.precio })
  }
  useRevelar(reduced)
  useEffect(() => registrarVista(), [])

  // la página no se desplaza detrás de la ficha abierta
  useEffect(() => {
    const l = lenisRef.current
    if (ficha) l?.stop()
    else l?.start()
  }, [ficha, lenisRef])

  useEffect(() => {
    const onScroll = () => setFab(window.scrollY > 480)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  return (
    <TasaProvider>
      <Cabecera />
      <main className="ik-page">
        <Coleccion onPedir={abrirFicha} />
        <Encargos />
        <Pagos ramo={ultimo} />
        <Preguntas />
        <Instagram feed={INSTAGRAM_FEED} usuario={MARCA.instagram} enlace={igLink} />
      </main>
      <Pie pagina="catalogo" />
      <FabWhatsApp visible={fab} />
      <FichaRamo ramo={ficha} onClose={() => setFicha(null)} />
    </TasaProvider>
  )
}
