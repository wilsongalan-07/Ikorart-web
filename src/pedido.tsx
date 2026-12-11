/** Piezas del pedido que comparten el catálogo y la página de pagos: tasa, calculadora, entrega, total y tarjeta. */
import { useState } from 'react'
import { ZONAS, precio } from './ikorart.config'
import { Flecha } from './comun'
import { aBs, fechaTasa, formatoBs, formatoNum, formatoTasa, useTasa } from './tasa'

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
  direccion: string
}
export const ENTREGA_INICIAL: Entrega = { modo: 'pickup', zona: null, precio: null, cotizar: false, direccion: '' }

/** Líneas del mensaje de WhatsApp según la entrega elegida. */
export function lineasEntrega(e: Entrega): string[] {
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
export const extraEntrega = (e: Entrega) => (e.modo === 'delivery' && !e.cotizar && e.precio ? e.precio : 0)

export function Entrega({ value, onChange }: { value: Entrega; onChange: (e: Entrega) => void }) {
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
const MAX_TARJETA = 200

export function Tarjeta({ value, onChange }: { value: string; onChange: (v: string) => void }) {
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
export const lineaTarjeta = (t: string) => (t.trim() ? `Tarjeta de dedicatoria: “${t.trim().replace(/\s+/g, ' ')}”` : '')

