/**
 * Panel → Capital: el dinero que los socios inyectan a la empresa cuando lo de las ventas no alcanza.
 * Cada inyección entra a la cuenta «capital»; los gastos pagados «con capital» salen de ahí y no tocan el
 * dinero de las ventas (Pago Móvil, efectivo…). Igual cuentan como gasto del negocio en Finanzas.
 */
import { useMemo, useState, type FormEvent } from 'react'
import { useTasa } from '../tasa'
import { Cifra } from '../panel-graficas'
import type { Comun } from './PanelNegocio'
import { NuevoGasto } from './Finanzas'
import { SOCIO, borrar, descargarCSV, fechaLarga, guardar, hoy, sumarDias, usd } from './datos'

type Fila = { clave: string; id: number; tabla: 'aportes' | 'gastos'; fecha: string; tipo: string; detalle: string; monto: number }

export function Capital({ pedir, datos, recargar, avisar }: Comun) {
  const { aportes, gastos, cuentas, sinCapital } = datos
  const { tasa } = useTasa()
  const [abierto, setAbierto] = useState<'' | 'aporte' | 'gasto'>('')
  const listo = async (t: string) => { await recargar(); avisar(t); setAbierto('') }

  const conCapital = useMemo(() => gastos.filter((g) => g.cuenta === 'capital'), [gastos])
  const inicial = cuentas.find((c) => c.codigo === 'capital')?.saldo_inicial ?? 0
  const aportado = aportes.reduce((a, x) => a + x.monto, 0)
  const usado = conCapital.reduce((a, g) => a + g.monto, 0)
  const disponible = inicial + aportado - usado
  const mes = hoy().slice(0, 7)
  const delMes = aportes.filter((x) => x.fecha.startsWith(mes)).reduce((a, x) => a + x.monto, 0)
  const socios = useMemo(() => {
    const m = new Map<string, number>()
    for (const x of aportes) m.set(x.socio, (m.get(x.socio) ?? 0) + x.monto)
    return [...m.entries()].sort((a, b) => b[1] - a[1])
  }, [aportes])

  const filas: Fila[] = useMemo(() => [
    ...aportes.map((x) => ({ clave: `a${x.id}`, id: x.id, tabla: 'aportes' as const, fecha: x.fecha, tipo: 'Inyección', detalle: [x.socio, x.nota].filter(Boolean).join(' · '), monto: x.monto })),
    ...conCapital.map((g) => ({ clave: `g${g.id}`, id: g.id, tabla: 'gastos' as const, fecha: g.fecha, tipo: 'Gasto', detalle: `${g.categoria}: ${g.descripcion}`, monto: -g.monto })),
  ].sort((a, b) => (a.fecha < b.fecha ? 1 : a.fecha > b.fecha ? -1 : b.id - a.id)), [aportes, conCapital])

  const csv = () => descargarCSV('capital', [['fecha', 'Fecha'], ['tipo', 'Movimiento'], ['detalle', 'Detalle'], ['monto', 'Monto $']],
    filas.map((f) => ({ fecha: fechaLarga(f.fecha), tipo: f.tipo, detalle: f.detalle, monto: f.monto.toFixed(2) })))

  return (
    <>
      <div className="pn-head">
        <h1>Capital</h1>
        <div className="ng-acciones">
          <button type="button" className="ik-btn ik-btn--solid" aria-expanded={abierto === 'aporte'} disabled={sinCapital}
            onClick={() => setAbierto(abierto === 'aporte' ? '' : 'aporte')}>Inyectar dinero</button>
          <button type="button" className="ik-btn" aria-expanded={abierto === 'gasto'} disabled={sinCapital}
            onClick={() => setAbierto(abierto === 'gasto' ? '' : 'gasto')}>Pagar un gasto con capital</button>
          <button type="button" className="ik-btn" onClick={csv} disabled={!filas.length}>Descargar CSV</button>
        </div>
      </div>
      <p className="pn-nota ng-nota-0">
        El dinero que los socios meten a la empresa. Lo del día a día se paga con lo de las ventas; cuando no alcanza,
        el gasto se paga desde aquí y el dinero de las ventas no queda en negativo.
      </p>

      {sinCapital && (
        <div className="pn-marco ng-falla" role="alert">
          <p className="pn-error">La base de datos del servidor todavía no tiene el capital: en el servidor ejecuta <code>bash /opt/ikorart/scripts/negocio-vps.sh</code> y recarga esta página.</p>
        </div>
      )}

      <section className="pn-cifras ng-cifras4" aria-label="Capital">
        <Cifra k="Disponible" v={<span className={disponible < 0 ? 'ng-malo' : ''}>{usd(disponible)}</span>}
          nota={disponible < 0 ? `falta inyectar ${usd(-disponible)}` : 'para pagar gastos'} />
        <Cifra k="Inyectado" v={usd(aportado)} nota={`${aportes.length} ${aportes.length === 1 ? 'inyección' : 'inyecciones'}`} />
        <Cifra k="Usado en gastos" v={usd(usado)} nota={`${conCapital.length} ${conCapital.length === 1 ? 'gasto' : 'gastos'}`} />
        <Cifra k="Este mes" v={usd(delMes)} nota="inyectado" />
      </section>

      {abierto === 'aporte' && <NuevoAporte pedir={pedir} socios={socios.map(([s]) => s)} listo={listo} cerrar={() => setAbierto('')} />}
      {abierto === 'gasto' && <NuevoGasto pedir={pedir} tasa={tasa?.valor ?? null} listo={listo} cuentaInicial="capital" titulo="Pagar un gasto con capital" />}

      <section className="pn-marco pn-card">
        <h2>Movimientos del capital</h2>
        {!filas.length ? <p className="pn-vacio">Todavía no hay inyecciones. Pulsa «Inyectar dinero» para anotar la primera.</p> : (
          <div className="ng-tabla ng-tabla--suave ng-tabla-capital">
            <table>
              <thead><tr><th>Fecha</th><th>Movimiento</th><th>Detalle</th><th className="ng-num">Monto</th><th /></tr></thead>
              <tbody>
                {filas.map((f) => (
                  <tr key={f.clave}>
                    <td className="ng-mono" data-k="Fecha">{fechaLarga(f.fecha)}</td>
                    <td data-k="Movimiento">{f.tipo}</td>
                    <td data-k="Detalle">{f.detalle}</td>
                    <td className={`ng-num ng-mono ${f.monto < 0 ? 'ng-malo' : 'ng-bien'}`} data-k="Monto">{f.monto > 0 ? '+' : ''}{usd(f.monto)}</td>
                    <td><Borrar f={f} pedir={pedir} listo={() => listo(f.tabla === 'aportes' ? 'Inyección borrada' : 'Gasto borrado')} /></td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr><td colSpan={3}>Queda disponible</td><td className={`ng-num ng-mono ${disponible < 0 ? 'ng-malo' : ''}`}>{usd(disponible)}</td><td /></tr></tfoot>
            </table>
          </div>
        )}
        {inicial ? <p className="pn-nota ng-nota-0">Incluye un saldo inicial de {usd(inicial)} (se cambia en Negocio → Finanzas → Dónde está el dinero).</p> : null}
      </section>

      {socios.length > 0 && (
        <section className="pn-marco pn-card">
          <h2>Cuánto ha puesto cada socio</h2>
          <dl className="ng-dl">
            {socios.map(([s, v]) => <div key={s}><dt>{s}</dt><dd>{usd(v)}</dd></div>)}
            <div className="ng-dl__total"><dt>Total</dt><dd>{usd(aportado)}</dd></div>
          </dl>
        </section>
      )}
    </>
  )
}

function NuevoAporte({ pedir, socios, listo, cerrar }: { pedir: Comun['pedir']; socios: string[]; listo: (t: string) => Promise<void>; cerrar: () => void }) {
  const [f, setF] = useState({ fecha: hoy(), socio: socios[0] || SOCIO, monto: '', nota: '' })
  const [error, setError] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const pon = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }))
  const nombres = [...new Set([SOCIO, ...socios])]

  const enviar = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    if (f.socio.trim().length < 2) { setError('Escribe quién pone el dinero.'); return }
    if (!(Number(f.monto) > 0)) { setError('Escribe cuánto se inyecta, en dólares.'); return }
    setOcupado(true)
    try {
      await guardar(pedir, 'aportes', { fecha: f.fecha, socio: f.socio.trim(), monto: Number(f.monto), nota: f.nota.trim() })
      await listo(`Inyección de ${usd(Number(f.monto))} anotada`)
    } catch (err) { setError((err as Error).message) } finally { setOcupado(false) }
  }

  return (
    <form className="pn-marco pn-card ng-entrada" onSubmit={enviar}>
      <div className="ng-entrada__top"><h2>Inyectar dinero</h2></div>
      <div className="ng-entrada__campos ng-entrada__campos--gasto">
        <label className="ng-campo"><span>Fecha</span><input type="date" value={f.fecha} max={sumarDias(hoy(), 7)} onChange={(e) => pon('fecha', e.target.value)} /></label>
        <label className="ng-campo"><span>Quién lo pone</span>
          <input value={f.socio} maxLength={60} list="ng-socios" onChange={(e) => pon('socio', e.target.value)} />
          <datalist id="ng-socios">{nombres.map((s) => <option key={s} value={s} />)}</datalist>
        </label>
        <label className="ng-campo"><span>Monto $</span><input type="number" inputMode="decimal" min={0} step="0.01" value={f.monto} onChange={(e) => pon('monto', e.target.value)} autoFocus /></label>
        <label className="ng-campo"><span>Para qué <i>(opcional)</i></span><input value={f.nota} maxLength={200} onChange={(e) => pon('nota', e.target.value)} placeholder="Flores de la semana…" /></label>
      </div>
      <p className="pn-nota ng-nota-0">Entra al capital, no a las ventas: no suma como venta ni como ganancia. Después paga el gasto con «Capital (socios)».</p>
      {error && <p className="pn-error" role="alert">{error}</p>}
      <div className="ng-entrada__acc">
        <button type="button" className="ik-btn" onClick={cerrar}>Cancelar</button>
        <button className="ik-btn ik-btn--solid" disabled={ocupado}>{ocupado ? 'Guardando…' : 'Inyectar'}</button>
      </div>
    </form>
  )
}

function Borrar({ f, pedir, listo }: { f: Fila; pedir: Comun['pedir']; listo: () => Promise<void> }) {
  const [seguro, setSeguro] = useState(false)
  if (!seguro) return <button type="button" className="pn-link" onClick={() => setSeguro(true)}>Borrar</button>
  return (
    <span className="ng-confirma-mini">
      <button type="button" className="pn-link ng-malo" onClick={async () => { await borrar(pedir, f.tabla, `id=eq.${f.id}`); await listo() }}>Sí, borrar</button>
      <button type="button" className="pn-link" onClick={() => setSeguro(false)}>No</button>
    </span>
  )
}
