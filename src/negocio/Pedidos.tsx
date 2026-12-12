/** Negocio → Pedidos: la hoja de todos los pedidos, con filtros, totales y un editor lateral. */
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { ZONAS, type Ramo } from '../ikorart.config'
import { useTasa } from '../tasa'
import { Cifra } from '../panel-graficas'
import type { Comun } from './PanelNegocio'
import {
  ABIERTO, COBRADO, ESTADOS, METODOS, ORIGENES, aLocal, borrar, bs, deLocal, descargarCSV, diaDe, esBs, fechaCorta,
  fechaHora, fechaLarga, guardar, hoy, lunesDe, nombreEstado, nombreMetodo, nombreOrigen, soloDigitos, sumarDias, telWa,
  usd, type Estado, type Pedido,
} from './datos'

type Filtro = 'abiertos' | 'todos' | Estado
const PERIODOS = [['todo', 'Todo'], ['hoy', 'Hoy'], ['semana', 'Esta semana'], ['mes', 'Este mes'], ['pasado', 'Mes pasado']] as const
type Periodo = (typeof PERIODOS)[number][0]

const LUGARES = ZONAS.flatMap((z) => z.lugares.map((l) => ({ lugar: l, precio: z.precio })))

export function Pedidos({ pedir, datos, recargar, avisar, ramos }: Comun & { ramos: Ramo[] }) {
  const [filtro, setFiltro] = useState<Filtro>('abiertos')
  const [periodo, setPeriodo] = useState<Periodo>('todo')
  const [orden, setOrden] = useState<'reciente' | 'entrega'>('reciente')
  const [q, setQ] = useState('')
  const [editando, setEditando] = useState<Partial<Pedido> | null>(null)
  const [cambiando, setCambiando] = useState<number | null>(null)
  const hoyDia = hoy()

  const { pedidos } = datos
  const enPeriodo = useMemo(() => {
    if (periodo === 'todo') return pedidos
    const mes = hoyDia.slice(0, 7)
    const [a, m] = mes.split('-').map(Number)
    const pasado = `${m === 1 ? a - 1 : a}-${String(m === 1 ? 12 : m - 1).padStart(2, '0')}`
    const lunes = lunesDe(hoyDia)
    return pedidos.filter((p) => {
      const d = diaDe(p.creado)
      return periodo === 'hoy' ? d === hoyDia : periodo === 'semana' ? d >= lunes : periodo === 'mes' ? d.startsWith(mes) : d.startsWith(pasado)
    })
  }, [pedidos, periodo, hoyDia])

  const cuenta = useMemo(() => {
    const m = new Map<string, number>()
    for (const p of enPeriodo) {
      m.set(p.estado, (m.get(p.estado) ?? 0) + 1)
      if (ABIERTO.includes(p.estado)) m.set('abiertos', (m.get('abiertos') ?? 0) + 1)
    }
    m.set('todos', enPeriodo.length)
    return m
  }, [enPeriodo])

  const lista = useMemo(() => {
    const t = q.trim().toLowerCase()
    const td = soloDigitos(t)
    const xs = enPeriodo.filter((p) =>
      (filtro === 'todos' || (filtro === 'abiertos' ? ABIERTO.includes(p.estado) : p.estado === filtro)) &&
      (!t || p.codigo.toLowerCase().includes(t) || p.cliente_nombre.toLowerCase().includes(t) || p.ramo_nombre.toLowerCase().includes(t) ||
        p.recibe.toLowerCase().includes(t) || p.cliente_usuario.toLowerCase().includes(t) || (td.length >= 3 && soloDigitos(p.cliente_telefono).includes(td))))
    if (orden === 'entrega') xs.sort((a, b) => (a.para_fecha ?? '9999').localeCompare(b.para_fecha ?? '9999') || a.para_hora.localeCompare(b.para_hora))
    return xs
  }, [enPeriodo, filtro, q, orden])

  const resumen = useMemo(() => {
    const manana = sumarDias(hoyDia, 1)
    const lunes = lunesDe(hoyDia)
    const vivos = pedidos.filter((p) => p.estado !== 'cancelado' && p.estado !== 'entregado')
    const porCobrar = pedidos.filter((p) => p.estado === 'pendiente' || p.estado === 'por_verificar')
    const semana = pedidos.filter((p) => COBRADO.includes(p.estado) && p.pagado_el && diaDe(p.pagado_el) >= lunes)
    return {
      hoy: vivos.filter((p) => p.para_fecha === hoyDia).length,
      manana: vivos.filter((p) => p.para_fecha === manana).length,
      porCobrar: porCobrar.reduce((a, p) => a + p.total, 0),
      nPorCobrar: porCobrar.length,
      verificar: pedidos.filter((p) => p.estado === 'por_verificar').length,
      semana: semana.reduce((a, p) => a + p.total, 0),
      nSemana: semana.length,
    }
  }, [pedidos, hoyDia])

  const totales = useMemo(() => ({
    total: lista.filter((p) => p.estado !== 'cancelado').reduce((a, p) => a + p.total, 0),
    delivery: lista.filter((p) => p.estado !== 'cancelado').reduce((a, p) => a + p.delivery_cobrado, 0),
  }), [lista])

  const cambiarEstado = async (p: Pedido, estado: Estado) => {
    setCambiando(p.id)
    try {
      await guardar(pedir, 'pedidos', { estado }, `id=eq.${p.id}`)
      await recargar()
      avisar(`#${p.codigo}: ${nombreEstado(estado).toLowerCase()}`)
    } catch (e) {
      avisar((e as Error).message)
    } finally {
      setCambiando(null)
    }
  }

  const csv = () => descargarCSV('pedidos', [
    ['codigo', 'Código'], ['creado', 'Solicitado'], ['origen', 'Origen'], ['estado', 'Estado'], ['cliente_nombre', 'Cliente'],
    ['cliente_telefono', 'Teléfono'], ['recibe', 'Recibe'], ['ramo_nombre', 'Ramo'], ['cantidad', 'Cantidad'], ['color', 'Color'],
    ['extras', 'Extras'], ['precio', 'Precio $'], ['descuento', 'Descuento $'], ['entrega', 'Entrega'], ['zona', 'Zona'],
    ['direccion', 'Dirección'], ['delivery_cobrado', 'Delivery cobrado $'], ['delivery_pagado', 'Delivery pagado $'],
    ['total', 'Total $'], ['para_fecha', 'Para el'], ['para_hora', 'Hora'], ['metodo', 'Método'], ['monto_bs', 'Monto Bs'],
    ['tasa', 'Tasa'], ['referencia', 'Referencia'], ['pagado_el', 'Pagado el'], ['entregado_el', 'Entregado el'],
    ['tarjeta', 'Tarjeta'], ['nota', 'Nota'], ['cancelado_motivo', 'Motivo de cancelación'],
  ], lista.map((p) => ({ ...p, creado: fechaHora(p.creado), pagado_el: fechaHora(p.pagado_el), entregado_el: fechaHora(p.entregado_el),
    estado: nombreEstado(p.estado), metodo: nombreMetodo(p.metodo), origen: nombreOrigen(p.origen), entrega: p.entrega === 'delivery' ? 'Delivery' : 'Pick-up' })))

  return (
    <>
      <div className="pn-head">
        <h1>Pedidos</h1>
        <div className="ng-acciones">
          <button type="button" className="ik-btn" onClick={csv} disabled={!lista.length}>Descargar CSV</button>
          <button type="button" className="ik-btn ik-btn--solid" onClick={() => setEditando({})}>Nuevo pedido</button>
        </div>
      </div>

      <section className="pn-cifras ng-cifras4" aria-label="Resumen">
        <Cifra k="Para hoy" v={resumen.hoy} nota={resumen.manana ? `${resumen.manana} para mañana` : 'Nada para mañana'} />
        <Cifra k="Por cobrar" v={usd(resumen.porCobrar)} nota={`${resumen.nPorCobrar} ${resumen.nPorCobrar === 1 ? 'pedido' : 'pedidos'}`} />
        <Cifra k="Pagos por verificar" v={resumen.verificar} nota={resumen.verificar ? 'Revisa los comprobantes' : 'Todo al día'} />
        <Cifra k="Cobrado esta semana" v={usd(resumen.semana)} nota={`${resumen.nSemana} ${resumen.nSemana === 1 ? 'pedido' : 'pedidos'} desde el lunes`} />
      </section>

      <section className="pn-marco ng-hoja">
        <div className="ng-hoja__filtros">
          <div className="pn-filtros" role="group" aria-label="Estado">
            {(['abiertos', 'por_verificar', 'pendiente', 'pagado', 'preparando', 'en_camino', 'entregado', 'cancelado', 'todos'] as Filtro[]).map((f) => (
              <button key={f} type="button" aria-pressed={filtro === f} onClick={() => setFiltro(f)}>
                {f === 'abiertos' ? 'Abiertos' : f === 'todos' ? 'Todos' : nombreEstado(f)}
                <span className="ng-n">{cuenta.get(f) ?? 0}</span>
              </button>
            ))}
          </div>
          <div className="ng-hoja__fila2">
            <label className="ng-buscar">
              <span className="ng-sr">Buscar</span>
              <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar código, cliente, teléfono o ramo" />
            </label>
            <label className="ng-sel"><span>Solicitados</span>
              <select value={periodo} onChange={(e) => setPeriodo(e.target.value as Periodo)}>
                {PERIODOS.map(([id, n]) => <option key={id} value={id}>{n}</option>)}
              </select>
            </label>
            <label className="ng-sel"><span>Orden</span>
              <select value={orden} onChange={(e) => setOrden(e.target.value as typeof orden)}>
                <option value="reciente">Más recientes</option>
                <option value="entrega">Por día de entrega</option>
              </select>
            </label>
          </div>
        </div>

        {lista.length === 0 ? (
          <div className="ng-vacio">
            <p>{pedidos.length ? 'Ningún pedido con estos filtros.' : 'Aún no hay pedidos. Los del bot de WhatsApp e Instagram aparecen aquí solos; los demás, cárgalos con «Nuevo pedido».'}</p>
            {pedidos.length > 0 && <button type="button" className="pn-link" onClick={() => { setFiltro('todos'); setPeriodo('todo'); setQ('') }}>Quitar filtros</button>}
          </div>
        ) : (
          <div className="ng-tabla">
            <table>
              <thead>
                <tr>
                  <th>Código</th><th>Cliente</th><th>Ramo</th><th>Solicitado</th><th>Para</th><th>Entrega</th>
                  <th>Pago</th><th className="ng-num">Total</th><th>Estado</th>
                </tr>
              </thead>
              <tbody>
                {lista.map((p) => (
                  <tr key={p.id} className={`ng-fila is-${p.estado}`}
                    onClick={(e) => { if (!(e.target as HTMLElement).closest('select, a')) setEditando(p) }}>
                    <td className="ng-cod"><button type="button" onClick={() => setEditando(p)} aria-label={`Abrir pedido ${p.codigo}`}>#{p.codigo}</button></td>
                    <td className="ng-cli">
                      <strong>{p.cliente_nombre || p.cliente_usuario || 'Sin nombre'}</strong>
                      <span>{p.cliente_telefono || nombreOrigen(p.origen)}</span>
                    </td>
                    <td>{p.ramo_nombre || p.extras || '—'}{p.cantidad > 1 && <span className="ng-x"> ×{p.cantidad}</span>}{p.color && <span className="ng-sub">{p.color}</span>}</td>
                    <td className="ng-mono">{fechaHora(p.creado)}</td>
                    <td className="ng-mono">{p.para_fecha ? <>{p.para_fecha === hoyDia && ABIERTO.includes(p.estado) ? <span className="ng-pill ng-pill--0 is-por_verificar">Hoy</span> : fechaCorta(p.para_fecha)}{p.para_hora && <span className="ng-sub">{p.para_hora}</span>}</> : <span className="ng-tenue">{p.para_texto || '—'}</span>}</td>
                    <td>{p.entrega === 'delivery' ? <>Delivery<span className="ng-sub">{p.zona || 'sin zona'}{p.delivery_cobrado ? ` · ${usd(p.delivery_cobrado)}` : ''}</span></> : 'Pick-up'}</td>
                    <td>{p.metodo ? nombreMetodo(p.metodo) : <span className="ng-tenue">—</span>}{p.pagado_el && <span className="ng-sub">{fechaCorta(diaDe(p.pagado_el))}</span>}</td>
                    <td className="ng-num ng-mono">{usd(p.total)}{p.monto_bs ? <span className="ng-sub">{bs(p.monto_bs)}</span> : null}</td>
                    <td>
                      <select className={`ng-estado is-${p.estado}`} value={p.estado} disabled={cambiando === p.id}
                        onChange={(e) => cambiarEstado(p, e.target.value as Estado)} aria-label={`Estado del pedido ${p.codigo}`}>
                        {ESTADOS.map((s) => <option key={s.id} value={s.id}>{s.corto}</option>)}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={7}>{lista.length} {lista.length === 1 ? 'pedido' : 'pedidos'}{totales.delivery ? ` · ${usd(totales.delivery)} de delivery` : ''} <span className="ng-tenue">(sin contar cancelados)</span></td>
                  <td className="ng-num ng-mono">{usd(totales.total)}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>

      {editando && (
        <Editor pedido={editando} ramos={ramos} cerrar={() => setEditando(null)}
          guardado={async (p, nuevo) => { await recargar(); avisar(nuevo ? `Pedido #${p.codigo} creado` : `Pedido #${p.codigo} guardado`) }}
          borrado={async (p) => { await recargar(); avisar(`Pedido #${p.codigo} borrado`) }} pedir={pedir} />
      )}
    </>
  )
}

/* ------------------------------------------------------------------ editor */
const VACIO: Partial<Pedido> = {
  origen: 'whatsapp', cliente_nombre: '', cliente_telefono: '', cliente_usuario: '', recibe: '', ramo_id: null, ramo_nombre: '',
  cantidad: 1, color: '', extras: '', precio: 0, descuento: 0, entrega: 'pickup', zona: '', direccion: '', delivery_cobrado: 0,
  delivery_pagado: 0, para_fecha: null, para_hora: '', para_texto: '', tarjeta: '', metodo: '', monto_bs: null, tasa: null,
  referencia: '', pagado_el: null, estado: 'pendiente', cancelado_motivo: '', nota: '',
}
const CAMPOS = Object.keys(VACIO) as (keyof Pedido)[]

function Editor({ pedido, ramos, cerrar, guardado, borrado, pedir }: {
  pedido: Partial<Pedido>; ramos: Ramo[]; cerrar: () => void
  guardado: (p: Pedido, nuevo: boolean) => Promise<void>; borrado: (p: Pedido) => Promise<void>; pedir: Comun['pedir']
}) {
  const nuevo = !pedido.id
  const [f, setF] = useState<Partial<Pedido>>(() => ({ ...VACIO, ...pedido, creado: pedido.creado ?? new Date().toISOString() }))
  const [error, setError] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [confirmaBorrar, setConfirmaBorrar] = useState(false)
  const dlg = useRef<HTMLDialogElement>(null)
  const { tasa } = useTasa()
  useEffect(() => { dlg.current?.showModal() }, [])

  const pon = <K extends keyof Pedido>(k: K, v: Pedido[K] | null) => setF((x) => ({ ...x, [k]: v }))
  const ramo = ramos.find((r) => r.id === f.ramo_id)
  const precioSugerido = ramo ? ramo.precio * (f.cantidad || 1) : null
  const total = Math.max(0, (Number(f.precio) || 0) + (f.entrega === 'delivery' ? Number(f.delivery_cobrado) || 0 : 0) - (Number(f.descuento) || 0))
  const enBs = esBs(f.metodo ?? '')

  const elegirRamo = (id: string) => {
    const r = ramos.find((x) => x.id === id)
    setF((x) => ({ ...x, ramo_id: id || null, ramo_nombre: r?.nombre ?? '', precio: r ? r.precio * (x.cantidad || 1) : x.precio }))
  }
  const elegirCantidad = (n: number) => setF((x) => {
    const r = ramos.find((y) => y.id === x.ramo_id)
    const auto = r && Number(x.precio) === r.precio * (x.cantidad || 1)
    return { ...x, cantidad: n, precio: auto ? r.precio * n : x.precio }
  })
  const elegirZona = (z: string) => {
    const l = LUGARES.find((x) => x.lugar === z)
    setF((x) => ({ ...x, zona: z, delivery_cobrado: l ? l.precio : x.delivery_cobrado }))
  }
  const usarTasa = () => { if (tasa) setF((x) => ({ ...x, tasa: tasa.valor, monto_bs: Math.round(total * tasa.valor * 100) / 100 })) }

  const enviar = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    if (!f.cliente_nombre?.trim() && !f.cliente_usuario?.trim()) { setError('Escribe el nombre del cliente.'); return }
    if (!f.ramo_id && !f.extras?.trim()) { setError('Elige un ramo o describe el pedido en «Personalización / otro».'); return }
    if (f.estado === 'cancelado' && !f.cancelado_motivo?.trim()) { setError('Anota por qué se canceló (sirve para ver qué ventas se pierden).'); return }
    setOcupado(true)
    try {
      const fila: Record<string, unknown> = {}
      for (const k of CAMPOS) fila[k] = f[k] ?? null
      if (f.entrega !== 'delivery') Object.assign(fila, { zona: '', direccion: '', delivery_cobrado: 0, delivery_pagado: 0 })
      if (!enBs) Object.assign(fila, { monto_bs: null, tasa: null })
      fila.creado = f.creado
      for (const k of ['cliente_nombre', 'cliente_telefono', 'recibe', 'color', 'extras', 'zona', 'direccion', 'para_hora', 'para_texto', 'tarjeta', 'referencia', 'nota', 'cancelado_motivo'] as const)
        fila[k] = String(fila[k] ?? '').trim()
      const p = await guardar<Pedido>(pedir, 'pedidos', fila, nuevo ? undefined : `id=eq.${pedido.id}`)
      await guardado(p, nuevo)
      cerrar()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setOcupado(false)
    }
  }

  const quitar = async () => {
    setOcupado(true)
    try {
      await borrar(pedir, 'pedidos', `id=eq.${pedido.id}`)
      await borrado(pedido as Pedido)
      cerrar()
    } catch (err) {
      setError((err as Error).message)
      setOcupado(false)
    }
  }

  return (
    <dialog ref={dlg} className="ng-lado" onClose={cerrar} onCancel={(e) => { if (ocupado) e.preventDefault() }}
      onClick={(e) => { if (e.target === dlg.current) dlg.current?.close() }} aria-labelledby="ng-ed-t">
      <form className="ng-lado__in" onSubmit={enviar}>
        <header className="ng-lado__top">
          <div>
            <h2 id="ng-ed-t">{nuevo ? 'Nuevo pedido' : `Pedido #${pedido.codigo}`}</h2>
            {!nuevo && <p>{nombreOrigen(pedido.origen as Pedido['origen'])} · solicitado {fechaHora(pedido.creado ?? null)}{pedido.descontado ? ' · ya salió del inventario' : ''}</p>}
          </div>
          <button type="button" className="ng-cerrar" onClick={() => dlg.current?.close()} aria-label="Cerrar">
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="1.4" fill="none" strokeLinecap="round" /></svg>
          </button>
        </header>

        <fieldset className="ng-grupo">
          <legend>Estado</legend>
          <div className="ng-estados" role="radiogroup" aria-label="Estado del pedido">
            {ESTADOS.map((s) => (
              <label key={s.id} className={`ng-estado-op is-${s.id}`}>
                <input type="radio" name="estado" value={s.id} checked={f.estado === s.id} onChange={() => pon('estado', s.id)} />
                <span>{s.corto}</span>
              </label>
            ))}
          </div>
          {f.estado === 'cancelado' && (
            <label className="ng-campo"><span>Motivo de la cancelación</span>
              <input value={f.cancelado_motivo ?? ''} maxLength={200} onChange={(e) => pon('cancelado_motivo', e.target.value)} placeholder="No pagó, cambió de idea, sin flores…" />
            </label>
          )}
        </fieldset>

        <fieldset className="ng-grupo">
          <legend>Cliente</legend>
          <div className="ng-dos">
            <label className="ng-campo"><span>Nombre</span><input value={f.cliente_nombre ?? ''} maxLength={80} onChange={(e) => pon('cliente_nombre', e.target.value)} autoComplete="off" /></label>
            <label className="ng-campo"><span>Teléfono</span><input type="tel" inputMode="tel" value={f.cliente_telefono ?? ''} maxLength={30} onChange={(e) => pon('cliente_telefono', e.target.value)} placeholder="0412…" /></label>
          </div>
          <div className="ng-dos">
            <label className="ng-campo"><span>Llegó por</span>
              <select value={f.origen} onChange={(e) => pon('origen', e.target.value as Pedido['origen'])}>
                {ORIGENES.map((o) => <option key={o.id} value={o.id}>{o.nombre}</option>)}
              </select>
            </label>
            <label className="ng-campo"><span>Instagram o usuario <i>(opcional)</i></span><input value={f.cliente_usuario ?? ''} maxLength={120} onChange={(e) => pon('cliente_usuario', e.target.value)} /></label>
          </div>
          {f.cliente_telefono && soloDigitos(f.cliente_telefono).length >= 10 && (
            <a className="pn-link ng-wa" href={`https://wa.me/${telWa(f.cliente_telefono)}`} target="_blank" rel="noopener">Escribirle por WhatsApp</a>
          )}
        </fieldset>

        <fieldset className="ng-grupo">
          <legend>Pedido</legend>
          <div className="ng-dos ng-dos--ramo">
            <label className="ng-campo"><span>Ramo</span>
              <select value={f.ramo_id ?? ''} onChange={(e) => elegirRamo(e.target.value)}>
                <option value="">Personalizado / otro</option>
                {ramos.map((r) => <option key={r.id} value={r.id}>{r.nombre} · {r.flores} · ${r.precio}</option>)}
                {f.ramo_id && !ramo && <option value={f.ramo_id}>{f.ramo_nombre || f.ramo_id}</option>}
              </select>
            </label>
            <label className="ng-campo"><span>Cantidad</span><input type="number" inputMode="numeric" min={1} max={500} value={f.cantidad ?? 1} onChange={(e) => elegirCantidad(Math.max(1, Number(e.target.value) || 1))} /></label>
          </div>
          <div className="ng-dos">
            <label className="ng-campo"><span>Color</span><input value={f.color ?? ''} maxLength={80} onChange={(e) => pon('color', e.target.value)} placeholder="Rojo, fucsia, a elección…" /></label>
            <label className="ng-campo"><span>Personalización / otro</span><input value={f.extras ?? ''} maxLength={300} onChange={(e) => pon('extras', e.target.value)} placeholder="Chocolates, globo, caja…" /></label>
          </div>
          <div className="ng-tres">
            <label className="ng-campo"><span>Precio $ {precioSugerido != null && Number(f.precio) !== precioSugerido && <button type="button" className="ng-mini" onClick={() => pon('precio', precioSugerido)}>usar ${precioSugerido}</button>}</span>
              <input type="number" inputMode="decimal" min={0} step="0.01" value={f.precio ?? 0} onChange={(e) => pon('precio', Number(e.target.value))} />
            </label>
            <label className="ng-campo"><span>Descuento $</span><input type="number" inputMode="decimal" min={0} step="0.01" value={f.descuento ?? 0} onChange={(e) => pon('descuento', Number(e.target.value))} /></label>
            <div className="ng-campo ng-total"><span>Total</span><strong>{usd(total)}</strong></div>
          </div>
          <label className="ng-campo"><span>Tarjeta <i>(lo que va escrito)</i></span><textarea rows={2} value={f.tarjeta ?? ''} maxLength={300} onChange={(e) => pon('tarjeta', e.target.value)} /></label>
        </fieldset>

        <fieldset className="ng-grupo">
          <legend>Entrega</legend>
          <div className="ng-seg" role="radiogroup" aria-label="Tipo de entrega">
            {([['pickup', 'Pick-up en el estudio'], ['delivery', 'Delivery']] as const).map(([id, n]) => (
              <label key={id}><input type="radio" name="entrega" checked={f.entrega === id} onChange={() => pon('entrega', id)} /><span>{n}</span></label>
            ))}
          </div>
          <div className="ng-dos">
            <label className="ng-campo"><span>Para el día</span><input type="date" value={f.para_fecha ?? ''} onChange={(e) => pon('para_fecha', e.target.value || null)} /></label>
            <label className="ng-campo"><span>Hora</span><input value={f.para_hora ?? ''} maxLength={40} onChange={(e) => pon('para_hora', e.target.value)} placeholder="En la mañana, 3:00 p. m.…" /></label>
          </div>
          {f.para_texto && <p className="ng-dijo">El cliente dijo: «{f.para_texto}»</p>}
          {f.entrega === 'delivery' && (
            <>
              <div className="ng-dos">
                <label className="ng-campo"><span>Zona</span>
                  <input list="ng-zonas" value={f.zona ?? ''} maxLength={80} onChange={(e) => elegirZona(e.target.value)} placeholder="Urbanización" />
                  <datalist id="ng-zonas">{LUGARES.map((l) => <option key={l.lugar} value={l.lugar}>${l.precio}</option>)}</datalist>
                </label>
                <label className="ng-campo"><span>Recibe</span><input value={f.recibe ?? ''} maxLength={150} onChange={(e) => pon('recibe', e.target.value)} /></label>
              </div>
              <label className="ng-campo"><span>Dirección</span><input value={f.direccion ?? ''} maxLength={250} onChange={(e) => pon('direccion', e.target.value)} /></label>
              <div className="ng-dos">
                <label className="ng-campo"><span>Delivery cobrado al cliente $</span><input type="number" inputMode="decimal" min={0} step="0.01" value={f.delivery_cobrado ?? 0} onChange={(e) => pon('delivery_cobrado', Number(e.target.value))} /></label>
                <label className="ng-campo"><span>Pagado al motorizado $</span><input type="number" inputMode="decimal" min={0} step="0.01" value={f.delivery_pagado ?? 0} onChange={(e) => pon('delivery_pagado', Number(e.target.value))} /></label>
              </div>
            </>
          )}
        </fieldset>

        <fieldset className="ng-grupo">
          <legend>Pago</legend>
          <div className="ng-dos">
            <label className="ng-campo"><span>Cómo pagó</span>
              <select value={f.metodo ?? ''} onChange={(e) => pon('metodo', e.target.value as Pedido['metodo'])}>
                <option value="">Sin definir</option>
                {METODOS.map((m) => <option key={m.id} value={m.id}>{m.nombre}</option>)}
              </select>
            </label>
            <label className="ng-campo"><span>Referencia</span><input value={f.referencia ?? ''} maxLength={80} onChange={(e) => pon('referencia', e.target.value)} inputMode="numeric" /></label>
          </div>
          {enBs && (
            <div className="ng-tres">
              <label className="ng-campo"><span>Monto en Bs</span><input type="number" inputMode="decimal" min={0} step="0.01" value={f.monto_bs ?? ''} onChange={(e) => pon('monto_bs', e.target.value === '' ? null : Number(e.target.value))} /></label>
              <label className="ng-campo"><span>Tasa</span><input type="number" inputMode="decimal" min={0} step="0.0001" value={f.tasa ?? ''} onChange={(e) => pon('tasa', e.target.value === '' ? null : Number(e.target.value))} /></label>
              <div className="ng-campo ng-total"><span>&nbsp;</span><button type="button" className="ik-btn ng-btn-s" onClick={usarTasa} disabled={!tasa}>{tasa ? `Tasa de hoy (${tasa.valor.toFixed(2)})` : 'Sin tasa'}</button></div>
            </div>
          )}
          <div className="ng-dos">
            <label className="ng-campo"><span>Solicitado el</span><input type="datetime-local" value={aLocal(f.creado ?? null)} onChange={(e) => pon('creado', deLocal(e.target.value) ?? f.creado ?? null)} /></label>
            <label className="ng-campo"><span>Pagado el <i>(se pone solo al marcarlo pagado)</i></span><input type="datetime-local" value={aLocal(f.pagado_el ?? null)} onChange={(e) => pon('pagado_el', deLocal(e.target.value))} /></label>
          </div>
        </fieldset>

        <fieldset className="ng-grupo">
          <legend>Notas del equipo</legend>
          <label className="ng-campo"><span className="ng-sr">Notas</span><textarea rows={3} value={f.nota ?? ''} maxLength={1000} onChange={(e) => pon('nota', e.target.value)} placeholder="Lo que el equipo necesite recordar" /></label>
        </fieldset>

        {error && <p className="pn-error" role="alert">{error}</p>}
        <footer className="ng-lado__pie">
          {!nuevo && (confirmaBorrar ? (
            <span className="pn-confirma">¿Borrar #{pedido.codigo}? Vuelve al inventario lo que había sacado.
              <button type="button" className="ik-btn pn-btn-peligro" onClick={quitar} disabled={ocupado}>Sí, borrar</button>
              <button type="button" className="pn-link" onClick={() => setConfirmaBorrar(false)}>No</button>
            </span>
          ) : <button type="button" className="pn-link ng-borrar" onClick={() => setConfirmaBorrar(true)}>Borrar pedido</button>)}
          <span className="ng-esp" />
          <button type="button" className="ik-btn" onClick={() => dlg.current?.close()} disabled={ocupado}>Cancelar</button>
          <button className="ik-btn ik-btn--solid" disabled={ocupado}>{ocupado ? 'Guardando…' : nuevo ? 'Crear pedido' : 'Guardar'}</button>
        </footer>
        {!nuevo && pedido.entregado_el && <p className="ng-pie-nota">Entregado el {fechaLarga(diaDe(pedido.entregado_el))}.</p>}
      </form>
    </dialog>
  )
}
