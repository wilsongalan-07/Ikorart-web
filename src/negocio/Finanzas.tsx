/**
 * Negocio → Finanzas: lo cobrado (pedidos pagados, por la fecha de pago) contra lo gastado (gastos y lo pagado a
 * los motorizados), la ganancia y el margen; el saldo de cada cuenta y el cierre de cada mes.
 */
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useTasa } from '../tasa'
import { Barras, Cifra, LineaDias } from '../panel-graficas'
import type { Comun } from './PanelNegocio'
import {
  CATEGORIAS_GASTO, COBRADO, CUENTAS_GASTO, borrar, bs, descargarCSV, diaDe, esBs, fechaLarga, guardar, hoy, lunesDe, nombreCuenta,
  nombreMetodo, pct, sumarDias, usd, usd0, type Aporte, type CodigoCuenta, type Cuenta, type Gasto, type Pedido,
} from './datos'

const PERIODOS = [['semana', 'Esta semana'], ['semana-1', 'Semana pasada'], ['mes', 'Este mes'], ['mes-1', 'Mes pasado'], ['anio', 'Este año'], ['rango', 'Elegir fechas']] as const
type Periodo = (typeof PERIODOS)[number][0]
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const finDeMes = (mes: string) => { const [a, m] = mes.split('-').map(Number); return sumarDias(`${m === 12 ? a + 1 : a}-${String(m === 12 ? 1 : m + 1).padStart(2, '0')}-01`, -1) }
const mesAnterior = (mes: string) => { const [a, m] = mes.split('-').map(Number); return `${m === 1 ? a - 1 : a}-${String(m === 1 ? 12 : m - 1).padStart(2, '0')}` }

function rango(p: Periodo, desde: string, hasta: string): [string, string] {
  const h = hoy()
  if (p === 'semana') return [lunesDe(h), h]
  if (p === 'semana-1') { const l = sumarDias(lunesDe(h), -7); return [l, sumarDias(l, 6)] }
  if (p === 'mes') return [`${h.slice(0, 7)}-01`, h]
  if (p === 'mes-1') { const m = mesAnterior(h.slice(0, 7)); return [`${m}-01`, finDeMes(m)] }
  if (p === 'anio') return [`${h.slice(0, 4)}-01-01`, h]
  return [desde || h, hasta || h]
}

/** Lo que entró y salió en un rango de días (incluidos). */
function balance(pedidos: Pedido[], gastos: Gasto[], d: string, h: string) {
  const ventas = pedidos.filter((p) => COBRADO.includes(p.estado) && p.pagado_el && diaDe(p.pagado_el) >= d && diaDe(p.pagado_el) <= h)
  const todos = gastos.filter((g) => g.fecha >= d && g.fecha <= h)
  // lo pagado con el capital de los socios no sale de las ventas: se muestra aparte y no resta a la ganancia
  const gs = todos.filter((g) => g.cuenta !== 'capital')
  const conCapital = todos.filter((g) => g.cuenta === 'capital').reduce((a, g) => a + g.monto, 0)
  const motorizados = ventas.reduce((a, p) => a + p.delivery_pagado, 0)
  const ingresos = ventas.reduce((a, p) => a + p.total, 0)
  const egresos = gs.reduce((a, g) => a + g.monto, 0) + motorizados
  const ganancia = ingresos - egresos
  return { ventas, gastos: gs, todos, conCapital, motorizados, ingresos, egresos, ganancia, margen: ingresos ? ganancia / ingresos : 0 }
}
const resultado = (ingresos: number, ganancia: number) => {
  if (!ingresos && !ganancia) return { t: 'Sin movimiento', c: '' }
  const umbral = Math.max(1, ingresos * 0.02)
  if (ganancia > umbral) return { t: 'En ganancia', c: 'is-bien' }
  if (ganancia >= -umbral) return { t: 'En tablas', c: 'is-tablas' }
  return { t: 'Por debajo', c: 'is-mal' }
}

export function Finanzas({ pedir, datos, recargar, avisar }: Comun) {
  const { pedidos, gastos, cuentas, movimientos, aportes } = datos
  const [periodo, setPeriodo] = useState<Periodo>('mes')
  const [desde, setDesde] = useState(() => `${hoy().slice(0, 7)}-01`)
  const [hasta, setHasta] = useState(hoy)
  const [d, h] = rango(periodo, desde, hasta)
  const b = useMemo(() => balance(pedidos, gastos, d, h), [pedidos, gastos, d, h])
  const res = resultado(b.ingresos, b.ganancia)
  const conCapital = b.conCapital
  const { tasa } = useTasa()

  const flores = useMemo(() => movimientos.filter((m) => (m.motivo === 'venta' || m.motivo === 'devolucion') && diaDe(m.fecha) >= d && diaDe(m.fecha) <= h)
    .reduce((a, m) => a - m.cantidad * (m.costo_unit ?? 0), 0), [movimientos, d, h])

  const serie = useMemo(() => {
    const dias = Math.round((Date.parse(h) - Date.parse(d)) / 864e5)
    if (dias < 1 || dias > 120) return null
    const m = new Map<string, number>()
    for (const p of b.ventas) { const k = diaDe(p.pagado_el!); m.set(k, (m.get(k) ?? 0) + p.total) }
    return Array.from({ length: dias + 1 }, (_, i) => { const k = sumarDias(d, i); return { dia: k, v: Math.round((m.get(k) ?? 0) * 100) / 100 } })
  }, [b.ventas, d, h])

  const porMetodo = useMemo(() => {
    const m = new Map<string, number>()
    for (const p of b.ventas) m.set(nombreMetodo(p.metodo), (m.get(nombreMetodo(p.metodo)) ?? 0) + p.total)
    return [...m.entries()].sort((a, x) => x[1] - a[1])
  }, [b.ventas])
  const porCategoria = useMemo(() => {
    const m = new Map<string, number>()
    for (const g of b.gastos) m.set(g.categoria, (m.get(g.categoria) ?? 0) + g.monto)
    if (b.motorizados) m.set('Delivery (pedidos)', (m.get('Delivery (pedidos)') ?? 0) + b.motorizados)
    return [...m.entries()].sort((a, x) => x[1] - a[1])
  }, [b.gastos, b.motorizados])
  const porEntrega = useMemo(() => {
    const cobrado = b.ventas.reduce((a, p) => a + p.delivery_cobrado, 0)
    return { cobrado, pagado: b.motorizados, n: b.ventas.filter((p) => p.entrega === 'delivery').length, pick: b.ventas.filter((p) => p.entrega === 'pickup').length }
  }, [b.ventas, b.motorizados])

  const meses = useMemo(() => {
    const out: { mes: string; nombre: string; b: ReturnType<typeof balance> }[] = []
    let m = hoy().slice(0, 7)
    for (let i = 0; i < 6; i++) {
      const [a, n] = m.split('-').map(Number)
      out.push({ mes: m, nombre: `${MESES[n - 1]} ${a}`, b: balance(pedidos, gastos, `${m}-01`, finDeMes(m)) })
      m = mesAnterior(m)
    }
    return out
  }, [pedidos, gastos])

  const csv = () => descargarCSV(`finanzas-${d}-a-${h}`, [['fecha', 'Fecha'], ['tipo', 'Tipo'], ['detalle', 'Detalle'], ['cuenta', 'Cuenta'], ['monto', 'Monto $'], ['monto_bs', 'Monto Bs']], [
    ...b.ventas.map((p) => ({ fecha: fechaLarga(diaDe(p.pagado_el!)), tipo: 'Venta', detalle: `#${p.codigo} ${p.ramo_nombre || p.extras} · ${p.cliente_nombre}`, cuenta: nombreMetodo(p.metodo), monto: p.total.toFixed(2), monto_bs: p.monto_bs ?? '' })),
    ...b.ventas.filter((p) => p.delivery_pagado).map((p) => ({ fecha: fechaLarga(diaDe(p.pagado_el!)), tipo: 'Gasto', detalle: `Motorizado #${p.codigo}`, cuenta: '', monto: (-p.delivery_pagado).toFixed(2), monto_bs: '' })),
    ...b.todos.map((g) => ({ fecha: fechaLarga(g.fecha), tipo: g.cuenta === 'capital' ? 'Gasto con capital' : 'Gasto', detalle: `${g.categoria}: ${g.descripcion}`, cuenta: nombreCuenta(g.cuenta), monto: (-g.monto).toFixed(2), monto_bs: g.monto_bs ?? '' })),
  ])

  return (
    <>
      <div className="pn-head">
        <h1>Finanzas</h1>
        <div className="ng-acciones">
          <label className="ng-sel"><span>Periodo</span>
            <select value={periodo} onChange={(e) => setPeriodo(e.target.value as Periodo)}>{PERIODOS.map(([id, t]) => <option key={id} value={id}>{t}</option>)}</select>
          </label>
          {periodo === 'rango' && (
            <>
              <label className="ng-sel"><span>Desde</span><input type="date" value={desde} max={hasta} onChange={(e) => setDesde(e.target.value)} /></label>
              <label className="ng-sel"><span>Hasta</span><input type="date" value={hasta} min={desde} onChange={(e) => setHasta(e.target.value)} /></label>
            </>
          )}
          <button type="button" className="ik-btn" onClick={csv}>Descargar CSV</button>
        </div>
      </div>
      <p className="pn-nota ng-nota-0">Del {fechaLarga(d)} al {fechaLarga(h)}. Las ventas cuentan el día en que se pagaron; los cancelados no suman.</p>

      <section className="pn-cifras ng-cifras4" aria-label="Resultado del periodo">
        <Cifra k="Vendido" v={usd(b.ingresos)} nota={`${b.ventas.length} ${b.ventas.length === 1 ? 'pedido cobrado' : 'pedidos cobrados'}`} />
        <Cifra k="Gastado" v={usd(b.egresos)} nota={[
          b.motorizados ? `incluye ${usd(b.motorizados)} de motorizados` : `${b.gastos.length} gastos`,
          conCapital ? `aparte, ${usd(conCapital)} pagados con capital (no restan)` : '',
        ].filter(Boolean).join(' · ')} />
        <Cifra k="Ganancia" v={<span className={b.ganancia < 0 ? 'ng-malo' : ''}>{usd(b.ganancia)}</span>} nota={<span className={`ng-res ${res.c}`}>{res.t}</span>} />
        <Cifra k="Margen" v={b.ingresos ? pct(b.margen) : '—'} nota={flores ? `Flores usadas: ${usd(flores)} a costo` : 'de cada dólar vendido'} />
      </section>

      {serie && (
        <section className="pn-marco pn-card pn-card--wide">
          <h2>Ventas por día</h2>
          <LineaDias puntos={serie} nombre="vendido" formato={usd0} />
        </section>
      )}

      <div className="pn-grid2">
        <section className="pn-marco pn-card"><h2>Cómo pagaron</h2><Barras datos={porMetodo} formato={usd0} vacio="Sin ventas en este periodo." /></section>
        <section className="pn-marco pn-card"><h2>En qué se gastó</h2><Barras datos={porCategoria} formato={usd0} vacio="Sin gastos en este periodo." max={11} /></section>
        <section className="pn-marco pn-card">
          <h2>Delivery</h2>
          <dl className="ng-dl">
            <div><dt>Pedidos con delivery</dt><dd>{porEntrega.n}</dd></div>
            <div><dt>Pedidos con pick-up</dt><dd>{porEntrega.pick}</dd></div>
            <div><dt>Cobrado a clientes</dt><dd>{usd(porEntrega.cobrado)}</dd></div>
            <div><dt>Pagado a motorizados</dt><dd>{usd(porEntrega.pagado)}</dd></div>
            <div className="ng-dl__total"><dt>Queda del delivery</dt><dd>{usd(porEntrega.cobrado - porEntrega.pagado)}</dd></div>
          </dl>
        </section>
        <Cuentas cuentas={cuentas} pedidos={pedidos} gastos={gastos} aportes={aportes} tasa={tasa?.valor ?? null} pedir={pedir} listo={async (t) => { await recargar(); avisar(t) }} />
      </div>

      <NuevoGasto pedir={pedir} tasa={tasa?.valor ?? null} listo={async (t) => { await recargar(); avisar(t) }} />

      <section className="pn-marco pn-card">
        <h2>Gastos del periodo</h2>
        {!b.todos.length ? <p className="pn-vacio">Sin gastos anotados entre el {fechaLarga(d)} y el {fechaLarga(h)}.</p> : (
          <div className="ng-tabla ng-tabla--suave ng-tabla-gastos">
            <table>
              <thead><tr><th>Fecha</th><th>Categoría</th><th>Descripción</th><th>Cuenta</th><th className="ng-num">Monto</th><th /></tr></thead>
              <tbody>
                {b.todos.map((g) => (
                  <tr key={g.id}>
                    <td className="ng-mono">{fechaLarga(g.fecha)}</td>
                    <td>{g.categoria}</td>
                    <td>{g.descripcion}{g.proveedor && <span className="ng-sub">{g.proveedor}</span>}</td>
                    <td><CuentaGasto g={g} pedir={pedir} listo={async (t) => { await recargar(); avisar(t) }} /></td>
                    <td className="ng-num ng-mono">{usd(g.monto)}{g.monto_bs ? <span className="ng-sub">{bs(g.monto_bs)}</span> : null}</td>
                    <td><BorrarGasto g={g} pedir={pedir} listo={async () => { await recargar(); avisar('Gasto borrado') }} /></td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr><td colSpan={4}>{b.gastos.length} gastos del negocio</td><td className="ng-num ng-mono">{usd(b.gastos.reduce((a, g) => a + g.monto, 0))}</td><td /></tr>
                {conCapital ? <tr><td colSpan={4}>Pagado con capital (no resta a la ganancia)</td><td className="ng-num ng-mono">{usd(conCapital)}</td><td /></tr> : null}
              </tfoot>
            </table>
          </div>
        )}
      </section>

      <section className="pn-marco pn-card">
        <h2>Cierre de cada mes</h2>
        <div className="ng-tabla ng-tabla--suave">
          <table>
            <thead><tr><th>Mes</th><th className="ng-num">Vendido</th><th className="ng-num">Gastado</th><th className="ng-num">Ganancia</th><th className="ng-num">Margen</th><th>Resultado</th></tr></thead>
            <tbody>
              {meses.map(({ mes, nombre, b: x }) => {
                const r = resultado(x.ingresos, x.ganancia)
                return (
                  <tr key={mes}>
                    <td className="ng-mes">{nombre}</td>
                    <td className="ng-num ng-mono">{usd(x.ingresos)}</td>
                    <td className="ng-num ng-mono">{usd(x.egresos)}</td>
                    <td className={`ng-num ng-mono ${x.ganancia < 0 ? 'ng-malo' : ''}`}>{usd(x.ganancia)}</td>
                    <td className="ng-num ng-mono">{x.ingresos ? pct(x.margen) : '—'}</td>
                    <td><span className={`ng-res ${r.c}`}>{r.t}</span></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <p className="pn-nota ng-nota-0">«En tablas» es cuando lo ganado y lo gastado quedan a menos del 2 % de diferencia.</p>
      </section>

      <CopiaDrive pedir={pedir} />
    </>
  )
}

/** La cuenta de un gasto se puede corregir (p. ej. si se anotó en efectivo y salió del capital). */
function CuentaGasto({ g, pedir, listo }: { g: Gasto; pedir: Comun['pedir']; listo: (t: string) => Promise<void> }) {
  const [guardando, setGuardando] = useState(false)
  return (
    <select className="ng-cuenta-gasto" aria-label="Cuenta del gasto" value={g.cuenta} disabled={guardando}
      onChange={async (e) => {
        setGuardando(true)
        try { await guardar(pedir, 'gastos', { cuenta: e.target.value }, `id=eq.${g.id}`); await listo(`Gasto pasado a ${nombreCuenta(e.target.value)}`) }
        catch (err) { await listo(`No se pudo cambiar la cuenta: ${err instanceof Error ? err.message : err}`) }
        finally { setGuardando(false) }
      }}>
      {CUENTAS_GASTO.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
    </select>
  )
}

function BorrarGasto({ g, pedir, listo }: { g: Gasto; pedir: Comun['pedir']; listo: () => Promise<void> }) {
  const [seguro, setSeguro] = useState(false)
  if (!seguro) return <button type="button" className="pn-link" onClick={() => setSeguro(true)}>Borrar</button>
  return (
    <span className="ng-confirma-mini">
      <button type="button" className="pn-link ng-malo" onClick={async () => { await borrar(pedir, 'gastos', `id=eq.${g.id}`); await listo() }}>Sí, borrar</button>
      <button type="button" className="pn-link" onClick={() => setSeguro(false)}>No</button>
    </span>
  )
}

/* ------------------------------------------------------------------ cuentas */
function Cuentas({ cuentas, pedidos, gastos, aportes, tasa, pedir, listo }: { cuentas: Cuenta[]; pedidos: Pedido[]; gastos: Gasto[]; aportes: Aporte[]; tasa: number | null; pedir: Comun['pedir']; listo: (t: string) => Promise<void> }) {
  const [editando, setEditando] = useState<string | null>(null)
  const [valor, setValor] = useState('')
  // «Otro» y «Capital» solo aparecen si se usaron
  const filas = useMemo(() => cuentas.filter((c) => (c.codigo !== 'otro' && c.codigo !== 'capital') || c.saldo_inicial
    || pedidos.some((p) => p.metodo === c.codigo) || gastos.some((g) => g.cuenta === c.codigo) || (c.codigo === 'capital' && aportes.length)).map((c) => {
    const ventas = pedidos.filter((p) => COBRADO.includes(p.estado) && p.metodo === c.codigo)
    const gs = gastos.filter((g) => g.cuenta === c.codigo)
    const enBs = c.moneda === 'Bs'
    const entra = ventas.reduce((a, p) => a + (enBs ? p.monto_bs ?? (p.tasa ? p.total * p.tasa : 0) : p.total), 0)
      + (c.codigo === 'capital' ? aportes.reduce((a, x) => a + x.monto, 0) : 0)
    const sale = gs.reduce((a, g) => a + (enBs ? g.monto_bs ?? (g.tasa ? g.monto * g.tasa : tasa ? g.monto * tasa : 0) : g.monto), 0)
    const sinBs = enBs ? ventas.filter((p) => p.monto_bs == null && !p.tasa).length : 0
    return { c, entra, sale, saldo: c.saldo_inicial + entra - sale, sinBs }
  }), [cuentas, pedidos, gastos, aportes, tasa])
  const totalUsd = filas.reduce((a, f) => a + (f.c.moneda === 'Bs' ? (tasa ? f.saldo / tasa : 0) : f.saldo), 0)
  const fmt = (c: Cuenta, n: number) => (c.moneda === 'Bs' ? bs(n) : usd(n))

  // se escribe lo que hay HOY en la cuenta; el saldo inicial se calcula para que cuadre con lo que entró y salió
  const ajustar = async (c: Cuenta, entra: number, sale: number) => {
    const real = Number(String(valor).replace(',', '.'))
    if (!Number.isFinite(real)) return
    const inicial = Math.round((real - entra + sale) * 100) / 100
    await guardar(pedir, 'cuentas', { saldo_inicial: inicial }, `codigo=eq.${c.codigo}`)
    setEditando(null)
    await listo(`${c.nombre}: saldo ajustado a ${fmt(c, real)}`)
  }

  return (
    <section className="pn-marco pn-card">
      <h2>Dónde está el dinero</h2>
      <ul className="ng-cuentas">
        {filas.map(({ c, saldo, entra, sale, sinBs }) => (
          <li key={c.codigo}>
            <div className="ng-cuentas__n">
              <strong>{c.nombre}</strong>
              <span>{fmt(c, entra)} entró · {fmt(c, sale)} salió{sinBs ? ` · ${sinBs} sin monto en Bs` : ''}</span>
            </div>
            <div className="ng-cuentas__v">
              <span className={saldo < 0 ? 'ng-malo' : ''}>{fmt(c, saldo)}</span>
              {c.moneda === 'Bs' && tasa ? <span className="ng-sub">≈ {usd(saldo / tasa)}</span> : null}
              {editando === c.codigo ? (
                <form className="ng-inicial" onSubmit={(e) => { e.preventDefault(); ajustar(c, entra, sale) }}>
                  <label className="ng-sub" htmlFor={`aj-${c.codigo}`}>¿Cuánto hay hoy{c.moneda === 'Bs' ? ' en Bs' : ''}?</label>
                  <input id={`aj-${c.codigo}`} type="number" inputMode="decimal" step="0.01" min="0" value={valor} onChange={(e) => setValor(e.target.value)} autoFocus />
                  <button className="pn-link">Guardar</button>
                  <button type="button" className="pn-link" onClick={() => setEditando(null)}>Cancelar</button>
                </form>
              ) : (
                <button type="button" className="pn-link" onClick={() => { setEditando(c.codigo); setValor(String(Math.round(saldo * 100) / 100)) }}>Ajustar saldo</button>
              )}
            </div>
          </li>
        ))}
      </ul>
      <p className="ng-cuentas__t"><span>Todo junto, en dólares</span><strong>{usd(totalUsd)}</strong></p>
      {!tasa && <p className="pn-nota ng-nota-0">Sin la tasa de hoy, las cuentas en bolívares no se suman al total.</p>}
    </section>
  )
}

/* ------------------------------------------------------------------ nuevo gasto */
export function NuevoGasto({ pedir, tasa, listo, cuentaInicial = 'efectivo_usd', titulo = 'Anotar un gasto' }: {
  pedir: Comun['pedir']; tasa: number | null; listo: (t: string) => Promise<void>; cuentaInicial?: CodigoCuenta; titulo?: string
}) {
  const [f, setF] = useState<{ fecha: string; categoria: string; descripcion: string; monto: string; cuenta: string; monto_bs: string; proveedor: string }>(
    { fecha: hoy(), categoria: 'Flores e insumos', descripcion: '', monto: '', cuenta: cuentaInicial, monto_bs: '', proveedor: '' })
  const [error, setError] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const pon = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }))
  const enBs = esBs(f.cuenta)
  const montoBs = (v: string) => setF((x) => ({ ...x, monto_bs: v, monto: tasa && v ? String(Math.round((Number(v) / tasa) * 100) / 100) : x.monto }))

  const enviar = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    if (f.descripcion.trim().length < 2) { setError('Describe el gasto.'); return }
    if (!(Number(f.monto) >= 0) || f.monto === '') { setError('Escribe el monto en dólares (o en bolívares si se pagó en Bs).'); return }
    setOcupado(true)
    try {
      await guardar(pedir, 'gastos', {
        fecha: f.fecha, categoria: f.categoria, descripcion: f.descripcion.trim(), monto: Number(f.monto), cuenta: f.cuenta,
        monto_bs: enBs && f.monto_bs ? Number(f.monto_bs) : null, tasa: enBs && f.monto_bs && tasa ? tasa : null, proveedor: f.proveedor.trim(),
      })
      setF((x) => ({ ...x, descripcion: '', monto: '', monto_bs: '', proveedor: '' }))
      await listo('Gasto anotado')
    } catch (err) { setError((err as Error).message) } finally { setOcupado(false) }
  }

  return (
    <form className="pn-marco pn-card ng-entrada" onSubmit={enviar}>
      <div className="ng-entrada__top"><h2>{titulo}</h2></div>
      <div className="ng-entrada__campos ng-entrada__campos--gasto">
        <label className="ng-campo"><span>Fecha</span><input type="date" value={f.fecha} max={sumarDias(hoy(), 7)} onChange={(e) => pon('fecha', e.target.value)} /></label>
        <label className="ng-campo"><span>Categoría</span><select value={f.categoria} onChange={(e) => pon('categoria', e.target.value)}>{CATEGORIAS_GASTO.map((c) => <option key={c}>{c}</option>)}</select></label>
        <label className="ng-campo ng-ancho"><span>Descripción</span><input value={f.descripcion} maxLength={160} onChange={(e) => pon('descripcion', e.target.value)} placeholder="Papel coreano, pago del local…" /></label>
        <label className="ng-campo"><span>Pagado con</span><select value={f.cuenta} onChange={(e) => pon('cuenta', e.target.value)}>{CUENTAS_GASTO.map((m) => <option key={m.id} value={m.id}>{m.nombre}</option>)}</select></label>
        {enBs && <label className="ng-campo"><span>Monto Bs</span><input type="number" inputMode="decimal" min={0} step="0.01" value={f.monto_bs} onChange={(e) => montoBs(e.target.value)} /></label>}
        <label className="ng-campo"><span>Monto ${enBs && tasa ? <i> (a tasa de hoy)</i> : ''}</span><input type="number" inputMode="decimal" min={0} step="0.01" value={f.monto} onChange={(e) => pon('monto', e.target.value)} /></label>
        <label className="ng-campo"><span>Proveedor <i>(opcional)</i></span><input value={f.proveedor} maxLength={80} onChange={(e) => pon('proveedor', e.target.value)} /></label>
      </div>
      {f.cuenta === 'capital' && <p className="pn-nota ng-nota-0"><b>Sale del capital de los socios:</b> no toca el dinero de las ventas. Igual cuenta como gasto del negocio.</p>}
      <p className="pn-nota ng-nota-0">Lo pagado al motorizado se anota en cada pedido y ya se suma aquí: no lo repitas como gasto. Las compras de flores se anotan solas si las registras en Inventario.</p>
      {error && <p className="pn-error" role="alert">{error}</p>}
      <div className="ng-entrada__acc"><button className="ik-btn ik-btn--solid" disabled={ocupado}>{ocupado ? 'Guardando…' : 'Anotar gasto'}</button></div>
    </form>
  )
}

/** Copia en Google Drive: si el servidor ya copió, lo dice; si no, muestra cómo conectarla. */
function CopiaDrive({ pedir }: { pedir: Comun['pedir'] }) {
  const [copiado, setCopiado] = useState<'' | 'ok' | 'error'>('')
  const [ultima, setUltima] = useState<number | null | undefined>(undefined) // undefined = cargando
  const [, tic] = useState(0)

  useEffect(() => {
    let vivo = true
    const leer = async () => {
      try {
        const r = await pedir('/rest/v1/negocio_ajustes?select=valor&clave=eq.drive_ultima')
        const f: { valor: string }[] = r.ok ? await r.json() : []
        if (vivo) setUltima(f[0] ? new Date(f[0].valor).getTime() : null)
      } catch { if (vivo) setUltima(null) }
    }
    leer()
    const t = window.setInterval(() => { leer(); tic((x) => x + 1) }, 60000)
    return () => { vivo = false; clearInterval(t) }
  }, [pedir])

  const copiar = async () => {
    try {
      const { default: script } = await import('../../drive/ikorart-drive.gs?raw')
      await navigator.clipboard.writeText(script)
      setCopiado('ok')
    } catch { setCopiado('error') }
    window.setTimeout(() => setCopiado(''), 4000)
  }

  const min = ultima ? Math.max(0, Math.round((Date.now() - ultima) / 60000)) : null
  const conectada = ultima != null
  const al_dia = min != null && min <= 10
  const hace = min == null ? '' : min < 1 ? 'hace un momento' : min < 60 ? `hace ${min} min` : min < 1440 ? `hace ${Math.round(min / 60)} h` : `hace ${Math.round(min / 1440)} días`

  return (
    <section className="pn-marco pn-card ng-drive">
      <h2>Copia en Google Drive</h2>
      {ultima === undefined ? <p className="pn-nota ng-nota-0">Comprobando…</p> : conectada ? (
        <p className={`ng-drive__estado${al_dia ? ' is-ok' : ' is-viejo'}`} role="status">
          {al_dia ? <>Conectada. Última copia <b>{hace}</b>; se actualiza sola cada 2 minutos.</>
            : <>Última copia <b>{hace}</b>. Debería ser cada 2 minutos: en el servidor revisa con <code>bash /opt/ikorart/scripts/negocio-vps.sh estado</code>.</>}
        </p>
      ) : (
        <p className="pn-nota ng-nota-0">
          Aún no hay copias. Una Hoja de cálculo en tu Drive recibe cada 2 minutos los pedidos, clientes, inventario, gastos y cuentas.
        </p>
      )}
      <p className="pn-nota ng-nota-0">
        Si la página falla, anota en «Pedidos sin web» o «Gastos sin web» de la Hoja y el servidor lo pasa solo cuando vuelve.
      </p>
      <details className="ng-pasos-d" open={ultima === null}>
        <summary>{conectada ? 'Ver cómo se conectó (o conectarla otra vez)' : 'Cómo conectarla'}</summary>
        <ol className="ng-pasos">
          <li>En Drive: <b>Nuevo → Hojas de cálculo</b>. Ponle «Ikorart · Negocio».</li>
          <li>En Chrome con «Sitio de escritorio» y la traducción apagada: <b>Extensiones → Apps Script</b>. Borra lo que haya y pega el script (botón de abajo). Guarda.</li>
          <li>Elige la función <b>instalar</b> y pulsa <b>Ejecutar</b>. Acepta los permisos. El registro muestra la clave: no la compartas.</li>
          <li><b>Implementar → Nueva implementación → Aplicación web</b>. Ejecutar como: Yo. Acceso: Cualquier usuario. Copia la URL.</li>
          <li>En el servidor: <code>bash /opt/ikorart/scripts/negocio-vps.sh drive</code> y pega la URL y la clave.</li>
        </ol>
        <div className="ng-entrada__acc">
          <button type="button" className="ik-btn" onClick={copiar}>
            {copiado === 'ok' ? 'Script copiado' : copiado === 'error' ? 'No se pudo copiar' : 'Copiar el script'}
          </button>
        </div>
      </details>
    </section>
  )
}
