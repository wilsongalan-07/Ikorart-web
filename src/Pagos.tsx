import { useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { CATEGORIAS, PAGOS, RAMOS as BASE, SERVICIOS, ZONAS, horarioTexto, precio, waLink, type MetodoPago } from './ikorart.config'
import { aBs, fechaTasa, formatoBs, formatoTasa, useTasa } from './tasa'
import { AVISO_ANTICIPACION, Flecha, abrirWhatsApp, fechaLarga, minimoISO } from './comun'
import { Calculadora, ENTREGA_INICIAL, Entrega, Tarjeta, Total, extraEntrega, lineaTarjeta, lineasEntrega, type Entrega as TEntrega } from './pedido'
import { Pagina, Portada, urlDe } from './sitio'
import { ULTIMO_RAMO, useRamos } from './ramos'
import { registrar } from './metricas'
import { lineaCuenta } from './cliente-api'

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

function Pagos() {
  const { tasa } = useTasa()
  const RAMOS = useRamos()
  const [metodo, setMetodo] = useState<MetodoPago['id']>('binance')
  const [nombre, setNombre] = useState('')
  const [arreglo, setArreglo] = useState<string>(() => {
    try { return sessionStorage.getItem(ULTIMO_RAMO) || BASE[0].nombre } catch { return BASE[0].nombre }
  })
  const [fecha, setFecha] = useState('')
  const [referencia, setReferencia] = useState('')
  const [tarjeta, setTarjeta] = useState('')
  const [entrega, setEntrega] = useState<TEntrega>(ENTREGA_INICIAL)
  const tabs = useRef<(HTMLButtonElement | null)[]>([])
  const actual = PAGOS.find((p) => p.id === metodo)!
  const elegido = RAMOS.find((r) => r.nombre === arreglo)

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
      lineaCuenta(),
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

/* ------------------------------------------------------- zonas de delivery */
const sinTildes = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')

function Zonas() {
  const [q, setQ] = useState('')
  const grupos = useMemo(() => {
    const t = sinTildes(q.trim())
    return ZONAS.map((z) => ({ ...z, lugares: t ? z.lugares.filter((l) => sinTildes(l).includes(t)) : z.lugares }))
  }, [q])
  const hay = grupos.some((g) => g.lugares.length)
  return (
    <section id="zonas" className="ik-sec ik-reparto" aria-labelledby="zonas-t">
      <div className="ik-pagos__head">
        <h2 id="zonas-t" className="ik-h2">Zonas de delivery</h2>
        <p className="ik-lead">
          Entregamos en Valencia por zonas. Busca la tuya para ver el precio; si no aparece, te hacemos una
          cotización especial. El pick-up es gratis.
        </p>
      </div>
      <label className="ik-reparto__buscar">
        <span>Busca tu zona</span>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="ej. Mañongo" autoComplete="off" />
      </label>
      <div className="ik-reparto__grid">
        {grupos.map((g) => (
          <div key={g.precio} className={`ik-rzona ik-marco ik-escena${g.lugares.length ? '' : ' is-vacia'}`}>
            <p className="ik-rzona__p">{precio(g.precio)}</p>
            <ul className="ik-rzona__l">
              {g.lugares.map((l) => <li key={l}>{l}</li>)}
            </ul>
          </div>
        ))}
      </div>
      {!hay && (
        <p className="ik-reparto__nada ik-cambio">
          No encontramos «{q.trim()}» en la lista. <a href={waLink(`Hola Ikorart, ¿cuánto cuesta el delivery a ${q.trim()}?`)} target="_blank" rel="noopener">Pide una cotización por WhatsApp</a>.
        </p>
      )}
    </section>
  )
}

export default function PaginaPagos() {
  return (
    <Pagina id="pagos" conTasa>
      <section className="ik-sec ik-sec--portada" aria-label="Pagos y entrega">
        <Portada titulo={<>Pagos y <em>entrega</em></>}>
          <p>
            Pagas con Binance Pay, en bolívares o con Zelle, y recibes tu ramo en tu puerta o lo retiras
            gratis. Aquí están los datos, la calculadora en bolívares y las zonas de delivery.
          </p>
          <p className="ik-intro__hora">Atendemos de {horarioTexto} · {AVISO_ANTICIPACION}</p>
          <p className="ik-intro__tasa"><a href={urlDe('catalogo')}>¿Aún no eliges? Ver el catálogo</a></p>
        </Portada>
      </section>
      <Pagos />
      <Zonas />
    </Pagina>
  )
}
