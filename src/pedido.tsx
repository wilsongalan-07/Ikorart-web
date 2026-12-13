/** Piezas del pedido que comparten el catálogo y la página de pagos: tasa, calculadora, entrega, total y tarjeta. */
import { memo, useDeferredValue, useEffect, useLayoutEffect, useRef, useState } from 'react'
import dorso from './assets/tarjeta-dorso.webp'
import frenteImg from './assets/tarjeta-frente.webp'
import { PAGOS, ZONAS, precio } from './ikorart.config'
import { Flecha } from './comun'
import { aBs, fechaTasa, formatoBs, formatoNum, formatoTasa, useTasa, type Tasa } from './tasa'

/* ------------------------------------------------------- tasa corta */
export function TasaCorta() {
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

/* -------------------------------------------------------- calculadora */
const leerNumero = (v: string) => {
  const n = Number(v.replace(/\s/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'))
  return Number.isFinite(n) && n >= 0 ? n : NaN
}

export function Calculadora() {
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

/* ----------------------------------------------------------------- entrega */
export type Entrega = {
  modo: 'pickup' | 'delivery'
  zona: string | null   // zona de la lista
  precio: number | null // delivery en $ de esa zona
  cotizar: boolean      // la dirección no aparece: pide cotización especial
  direccion: string     // dirección exacta (zona de la lista o fuera de ella)
  recibe: string        // quién recibe y su teléfono (delivery)
}
export const ENTREGA_INICIAL: Entrega = { modo: 'pickup', zona: null, precio: null, cotizar: false, direccion: '', recibe: '' }

/** Delivery que suma al total en dólares (0 si es pick-up o está por cotizar). */
export const extraEntrega = (e: Entrega) => (e.modo === 'delivery' && !e.cotizar && e.precio ? e.precio : 0)

function DatosEntrega({ value, onChange }: { value: Entrega; onChange: (e: Entrega) => void }) {
  return (
    <div className="ik-entrega__dir">
      <label>
        <span>Dirección exacta</span>
        <textarea rows={2} maxLength={250} value={value.direccion} onChange={(e) => onChange({ ...value, direccion: e.target.value })}
          placeholder="Calle, casa o edificio y un punto de referencia" />
      </label>
      <label>
        <span>Quién recibe <i>(nombre y teléfono)</i></span>
        <input value={value.recibe} maxLength={120} autoComplete="off" onChange={(e) => onChange({ ...value, recibe: e.target.value })}
          placeholder="ej. María Pérez · 0412 000 0000" />
      </label>
    </div>
  )
}

function EntregaBase({ value, onChange }: { value: Entrega; onChange: (e: Entrega) => void }) {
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
                          onClick={() => onChange({ ...value, modo: 'delivery', zona: l, precio: g.precio, cotizar: false })}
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

          {value.zona && !value.cotizar && <DatosEntrega value={value} onChange={onChange} />}

          {!value.cotizar ? (
            <button
              type="button"
              className="ik-link ik-entrega__cot"
              onClick={() => onChange({ ...value, modo: 'delivery', zona: null, precio: null, cotizar: true })}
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
              <label>
                <span>Quién recibe <i>(nombre y teléfono)</i></span>
                <input value={value.recibe} maxLength={120} autoComplete="off" onChange={(e) => onChange({ ...value, recibe: e.target.value })}
                  placeholder="ej. María Pérez · 0412 000 0000" />
              </label>
              <p className="ik-entrega__nota">
                Esa dirección tiene un costo adicional. Te confirmamos el precio por WhatsApp.{' '}
                <button type="button" className="ik-link" onClick={() => onChange({ ...value, cotizar: false })}>Volver a la lista</button>
              </p>
            </div>
          )}
        </div>
      )}
    </fieldset>
  )
}

/** Se vuelve a dibujar solo si cambia la entrega (no con cada letra de la dedicatoria). */
export const Entrega = memo(EntregaBase)

/** Total del pedido: ramo + delivery (si lo hay) y su equivalente en bolívares. */
export function Total({ base, entrega, metodo }: { base: number | null; entrega: Entrega; metodo?: string }) {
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
/* La tarjeta impresa mide 9 × 5 cm: el texto va en el recuadro blanco, sobre el isotipo.
   Con 120 caracteres en una sola línea de texto, cabe siempre en tres o cuatro renglones legibles. */
export const MAX_TARJETA = 120

/** Ajusta el tamaño de la letra para que el mensaje llene el recuadro sin salirse.
    Búsqueda binaria: unas 7 medidas por cambio, no una por cada medio píxel. */
function useAjuste(texto: string) {
  const caja = useRef<HTMLDivElement>(null)
  const linea = useRef<HTMLParagraphElement>(null)
  const ajustar = useRef(() => {})
  ajustar.current = () => {
    const c = caja.current, p = linea.current
    if (!c || !p) return
    const ancho = c.clientWidth, alto = c.clientHeight
    if (!ancho) return
    let lo = ancho * 0.048, hi = ancho * 0.13
    for (let i = 0; i < 7; i++) {
      const mid = (lo + hi) / 2
      p.style.fontSize = `${mid}px`
      if (p.scrollHeight <= alto && p.scrollWidth <= ancho) lo = mid
      else hi = mid
    }
    p.style.fontSize = `${Math.floor(lo * 2) / 2}px`
  }
  useLayoutEffect(() => { ajustar.current() }, [texto])
  useEffect(() => {
    const c = caja.current
    if (!c) return
    let ancho = c.clientWidth
    const ro = new ResizeObserver(() => { if (c.clientWidth !== ancho) { ancho = c.clientWidth; ajustar.current() } })
    ro.observe(c)
    document.fonts?.ready.then(() => ajustar.current())
    return () => ro.disconnect()
  }, [])
  return { caja, linea }
}

function VistaTarjeta({ texto }: { texto: string }) {
  // la vista previa va un paso detrás del teclado: escribir nunca espera a que se redibuje la tarjeta
  const diferido = useDeferredValue(texto)
  const [frente, setFrente] = useState(false)
  const [girando, setGirando] = useState(false)
  const vacio = !diferido.trim()
  const { caja, linea } = useAjuste(vacio ? '' : diferido)
  // al escribir, la tarjeta vuelve a mostrar la dedicatoria
  const frenteRef = useRef(frente)
  frenteRef.current = frente
  useEffect(() => { if (frenteRef.current) setFrente(false) }, [texto])
  const voltear = () => {
    if (girando) return
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { setFrente((f) => !f); return }
    // giro plano en dos mitades: en reposo la tarjeta no tiene transformaciones y el texto queda nítido
    setGirando(true)
    window.setTimeout(() => { setFrente((f) => !f) }, 200)
    window.setTimeout(() => { setGirando(false) }, 420)
  }
  return (
    <figure className="ik-tj" aria-label="Vista previa de la tarjeta de 9 × 5 cm">
      <div className={`ik-tj__carta${girando ? ' is-girando' : ''}`}>
        <div className="ik-tj__cara ik-tj__dorso" hidden={frente}>
          <img src={dorso} alt="" width={1260} height={720} decoding="async" />
          <div className="ik-tj__caja" ref={caja}>
            <p ref={linea} className={vacio ? 'is-vacio' : undefined}>
              {vacio ? 'Tu dedicatoria aparecerá aquí' : diferido.trim()}
            </p>
          </div>
        </div>
        <div className="ik-tj__cara ik-tj__frente" hidden={!frente}>
          <img src={frenteImg} alt="Frente de la tarjeta de Ikorart" width={1260} height={720} decoding="async" />
        </div>
      </div>
      <figcaption className="ik-tj__pie">
        <span>Tarjeta impresa de 9 × 5 cm</span>
        <button type="button" className="ik-link" onClick={voltear} aria-pressed={frente}>
          {frente ? 'Ver la dedicatoria' : 'Ver el frente'}
        </button>
      </figcaption>
    </figure>
  )
}

export function Tarjeta({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const quedan = MAX_TARJETA - value.length
  return (
    <div className="ik-tarjeta">
      <VistaTarjeta texto={value} />
      <label>
        <span>Mensaje para la tarjeta <i>(opcional)</i></span>
        <textarea
          rows={3}
          maxLength={MAX_TARJETA}
          value={value}
          // la tarjeta es un solo párrafo: los saltos de línea se vuelven espacios
          onChange={(e) => onChange(e.target.value.replace(/\s*\n\s*/g, ' ').slice(0, MAX_TARJETA))}
          onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault() }}
          placeholder="ej. Feliz aniversario, mi amor. Gracias por cada día."
          enterKeyHint="done"
        />
      </label>
      <small aria-live="polite" className={quedan <= 15 ? 'is-poco' : undefined}>
        {value.length}/{MAX_TARJETA} · {quedan <= 0 ? 'la tarjeta está llena' : quedan <= 15 ? `quedan ${quedan} caracteres` : 'lo incluimos en la tarjeta del ramo'}
      </small>
    </div>
  )
}


/* ------------------------------------------------------- forma de pago */
/** Mismo nombre que usa el asistente de WhatsApp: así lo reconoce al leer la comanda. */
export const nombrePago = (id: string) =>
  id === 'bolivares' ? 'Pago Móvil (bolívares)' : id === 'binance' ? 'Binance Pay (USDT)' : id === 'zelle' ? 'Zelle (USD)' : id

export function ElegirPago({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  return (
    <fieldset className="ik-entrega ik-pagosel">
      <legend className="ik-entrega__leg">Forma de pago</legend>
      <div className="ik-pagosel__l" role="radiogroup" aria-label="Forma de pago">
        {PAGOS.map((p) => (
          <button key={p.id} type="button" role="radio" aria-checked={value === p.id} className="ik-tab" onClick={() => onChange(p.id)}>
            <span className="ik-tab__n">{p.id === 'bolivares' ? 'Pago Móvil' : p.nombre}</span>
            <span className="ik-tab__m">{p.moneda}</span>
          </button>
        ))}
      </div>
      <p className="ik-entrega__nota">Al enviar el pedido te respondemos con los datos para pagar.</p>
    </fieldset>
  )
}

/* ------------------------------------------------------- la comanda de la web */
/* El mensaje que se abre en WhatsApp. El asistente lo lee línea por línea (bot/respuestas.mjs, pedidoWeb):
   si cambias una etiqueta aquí, cámbiala también allá. */
export const CABECERA_COMANDA = '🌸 *NUEVA ORDEN WEB · IKORART*'

export type Comanda = {
  ramo: { nombre: string; flores?: string; precio?: number | null }
  color?: string
  entrega: Entrega
  fecha?: string          // AAAA-MM-DD
  tarjeta?: string
  nombre?: string
  pago?: string           // id de PAGOS
  referencia?: string
  tasa?: Tasa | null
}

const diaLargo = (iso: string) => {
  const d = new Date(`${iso}T12:00:00`)
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('es-VE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
}
const una = (t?: string) => (t || '').trim().replace(/\s+/g, ' ')

export function mensajeComanda(c: Comanda): string {
  const e = c.entrega
  const base = c.ramo.precio ?? null
  const extra = extraEntrega(e)
  const total = base != null ? base + extra : null
  const ramo = [c.ramo.nombre, c.ramo.flores, base != null ? precio(base) : ''].filter(Boolean).join(' · ')
  const entrega = e.modo === 'pickup' ? 'Pick-up en el estudio · gratis'
    : e.cotizar ? 'Delivery a una dirección fuera de la lista · por cotizar'
    : e.zona && e.precio ? `Delivery a ${e.zona} · ${precio(e.precio)}`
    : 'Delivery · zona por confirmar'
  const l: (string | false)[] = [
    CABECERA_COMANDA,
    '_Estudio Floral · Valencia_',
    '',
    'Hola Ikorart, quiero hacer este pedido:',
    '',
    `💐 *Ramo:* ${ramo}`,
    `🎨 *Color:* ${una(c.color) || 'a elección del florista'}`,
    `${e.modo === 'pickup' ? '🏠' : '🚚'} *Entrega:* ${entrega}`,
    e.modo === 'delivery' && `📍 *Dirección:* ${una(e.direccion) || 'por confirmar'}`,
    e.modo === 'delivery' && `📱 *Recibe:* ${una(e.recibe) || 'por confirmar'}`,
    `📅 *Fecha:* ${c.fecha ? diaLargo(c.fecha) : 'por coordinar'}`,
    `💌 *Tarjeta:* ${una(c.tarjeta) ? `«${una(c.tarjeta)}»` : 'sin tarjeta'}`,
    `👤 *A nombre de:* ${una(c.nombre) || 'por confirmar'}`,
    `💳 *Pago:* ${c.pago ? nombrePago(c.pago) : 'por elegir'}`,
    !!una(c.referencia) && `🧾 *Referencia:* ${una(c.referencia)}`,
    '',
    total != null && `💵 *Total: ${precio(total)}*${e.cotizar ? ' + delivery' : ''}${c.tasa ? ` · ≈ ${formatoBs(aBs(total, c.tasa))}` : ''}`,
    total != null && c.tasa && `_Tasa euro BCV del ${fechaTasa(c.tasa)}_`,
    '',
    una(c.referencia) ? 'Adjunto la captura del pago. ¡Gracias! 🙏' : 'Quedo pendiente de la confirmación. ¡Gracias! 🙏',
  ]
  return l.filter((x) => x !== false).join('\n').replace(/\n{3,}/g, '\n\n')
}
