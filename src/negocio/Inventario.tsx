/**
 * Negocio → Inventario: cada flor o material tiene un código (ROS-ROJ = rosa roja) y llega en paquetes (la rosa
 * trae 24); el stock se cuenta en unidades y se muestra también en paquetes. Las recetas (en Costos) dicen qué
 * lleva cada ramo; cuando un pedido pasa a «Pagado», la base de datos descuenta solo esas flores (y las devuelve
 * si se cancela). Aquí se registran las compras, las mermas y los conteos, por paquetes y unidades sueltas.
 */
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Cifra } from '../panel-graficas'
import type { Comun } from './PanelNegocio'
import {
  MOTIVOS, borrar, cant, descargarCSV, diaDe, enPaquetes, fechaHora, guardar, hoy, lunesDe, unidades, usd, usd4, type Insumo, type Movimiento,
} from './datos'

const CUENTAS_PAGO = [['efectivo_usd', 'Efectivo $'], ['pago_movil', 'Pago Móvil'], ['zelle', 'Zelle'], ['binance', 'Binance'], ['efectivo_bs', 'Efectivo Bs'], ['otro', 'Otro']] as const

export function Inventario({ pedir, datos, recargar, avisar }: Comun) {
  const { insumos, movimientos, pedidos } = datos
  const [q, setQ] = useState('')
  const [soloBajos, setSoloBajos] = useState(false)
  const [editando, setEditando] = useState<Partial<Insumo> | null>(null)
  const [verMov, setVerMov] = useState(20)

  const bajo = (i: Insumo) => i.activo && i.minimo > 0 && i.stock <= i.minimo
  const r = useMemo(() => {
    const lunes = lunesDe(hoy())
    return {
      activos: insumos.filter((i) => i.activo).length,
      bajos: insumos.filter(bajo).length,
      agotados: insumos.filter((i) => i.activo && i.stock <= 0).length,
      valor: insumos.reduce((a, i) => a + Math.max(0, i.valor), 0),
      salidas: movimientos.filter((m) => m.motivo === 'venta' && diaDe(m.fecha) >= lunes).reduce((a, m) => a - m.cantidad, 0)
        + movimientos.filter((m) => m.motivo === 'devolucion' && diaDe(m.fecha) >= lunes).reduce((a, m) => a - m.cantidad, 0),
    }
  }, [insumos, movimientos])

  const lista = useMemo(() => {
    const t = q.trim().toLowerCase()
    return insumos.filter((i) => (!soloBajos || bajo(i)) && (!t || i.codigo.toLowerCase().includes(t) || i.nombre.toLowerCase().includes(t) || i.grupo.toLowerCase().includes(t)))
  }, [insumos, q, soloBajos])

  const codigoPedido = useMemo(() => new Map(pedidos.map((p) => [p.id, p.codigo])), [pedidos])
  const nombreInsumo = useMemo(() => new Map(insumos.map((i) => [i.codigo, i.nombre])), [insumos])

  const csv = () => descargarCSV('inventario', [
    ['codigo', 'Código'], ['nombre', 'Nombre'], ['grupo', 'Grupo'], ['color', 'Color'], ['unidad', 'Unidad'], ['stock', 'Stock'],
    ['minimo', 'Mínimo'], ['por_paquete', 'Trae el paquete'], ['costo_paquete', 'Precio del paquete $'], ['costo', 'Costo por unidad $'], ['valor', 'Valor $'],
  ], lista)

  return (
    <>
      {datos.faltaActualizar && (
        <div className="pn-marco ng-falla" role="alert">
          <p className="pn-error">La base de datos del servidor todavía no tiene los paquetes: en el servidor ejecuta <code>bash /opt/ikorart/scripts/negocio-vps.sh</code> y recarga esta página.</p>
        </div>
      )}
      <div className="pn-head">
        <h1>Inventario</h1>
        <div className="ng-acciones">
          <button type="button" className="ik-btn" onClick={csv} disabled={!lista.length}>Descargar CSV</button>
          <button type="button" className="ik-btn" onClick={() => setEditando({})}>Nuevo código</button>
        </div>
      </div>

      <section className="pn-cifras ng-cifras4" aria-label="Resumen del inventario">
        <Cifra k="Códigos activos" v={r.activos} nota={`${insumos.length - r.activos} inactivos`} />
        <Cifra k="Por reponer" v={r.bajos} nota={r.agotados ? `${r.agotados} agotados` : 'Ninguno agotado'} />
        <Cifra k="Valor en flores" v={usd(r.valor)} nota="stock × costo" />
        <Cifra k="Salieron esta semana" v={cant(r.salidas)} nota="unidades en pedidos pagados" />
      </section>

      <Entrada insumos={insumos} pedir={pedir} listo={async (t) => { await recargar(); avisar(t) }} />

      <section className="pn-marco ng-hoja">
        <div className="ng-hoja__filtros">
          <div className="ng-hoja__fila2">
            <label className="ng-buscar"><span className="ng-sr">Buscar</span>
              <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar código, flor o grupo" />
            </label>
            <div className="pn-filtros" role="group" aria-label="Filtro">
              <button type="button" aria-pressed={!soloBajos} onClick={() => setSoloBajos(false)}>Todos</button>
              <button type="button" aria-pressed={soloBajos} onClick={() => setSoloBajos(true)}>Por reponer<span className="ng-n">{r.bajos}</span></button>
            </div>
          </div>
        </div>
        {!lista.length ? (
          <div className="ng-vacio"><p>{insumos.length ? 'Nada coincide.' : 'Aún no hay códigos. Ejecuta negocio-vps.sh en el servidor para cargar los iniciales, o crea uno con «Nuevo código».'}</p></div>
        ) : (
          <div className="ng-tabla">
            <table>
              <thead><tr><th>Código</th><th>Nombre</th><th>Grupo</th><th className="ng-num">Stock</th><th className="ng-num">Mínimo</th><th className="ng-num">Paquete</th><th className="ng-num">Valor</th><th>Último movimiento</th></tr></thead>
              <tbody>
                {lista.map((i) => (
                  <tr key={i.codigo} className={`ng-fila${i.activo ? '' : ' is-inactivo'}`} onClick={() => setEditando(i)}>
                    <td className="ng-cod"><button type="button" onClick={() => setEditando(i)}>{i.codigo}</button></td>
                    <td>{i.nombre}{i.principal && <span className="ng-sub">principal del grupo</span>}</td>
                    <td>{i.grupo}</td>
                    <td className="ng-num ng-mono">
                      <span className={i.stock <= 0 && i.activo ? 'ng-malo' : ''}>{cant(i.stock)}</span>
                      {bajo(i) && <span className={`ng-pill ${i.stock <= 0 ? 'is-cancelado' : 'is-por_verificar'}`}>{i.stock <= 0 ? 'Agotado' : 'Bajo'}</span>}
                      <span className="ng-sub">{unidades(i.unidad, i.stock)}{enPaquetes(i.stock, i.por_paquete) && ` · ${enPaquetes(i.stock, i.por_paquete)}`}</span>
                    </td>
                    <td className="ng-num ng-mono">{cant(i.minimo)}</td>
                    <td className="ng-num ng-mono">
                      {i.por_paquete > 1 ? <>{cant(i.por_paquete)} × {usd(i.costo_paquete)}</> : usd(i.costo_paquete)}
                      <span className="ng-sub">{usd4(i.costo)} c/{(i.unidad || 'unidad').trim()}</span>
                    </td>
                    <td className="ng-num ng-mono">{usd(i.valor)}</td>
                    <td className="ng-mono">{i.ultimo_movimiento ? fechaHora(i.ultimo_movimiento) : <span className="ng-tenue">—</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <p className="pn-nota ng-nota-costos">Las recetas de los ramos, el precio de cada paquete, cuánto cuesta hacer cada ramo y cuánto te queda están en la pestaña <b>Costos</b> (arriba).</p>

      <section className="pn-marco pn-card">
        <h2>Movimientos</h2>
        <p className="pn-nota">Las ventas y devoluciones las anota la base de datos al cambiar el estado de un pedido.</p>
        {!movimientos.length ? <p className="pn-vacio">Todavía no hay movimientos.</p> : (
          <div className="ng-tabla ng-tabla--suave">
            <table>
              <thead><tr><th>Fecha</th><th>Código</th><th>Motivo</th><th className="ng-num">Cantidad</th><th>Detalle</th><th /></tr></thead>
              <tbody>
                {movimientos.slice(0, verMov).map((m) => (
                  <tr key={m.id}>
                    <td className="ng-mono">{fechaHora(m.fecha)}</td>
                    <td><span className="ng-mono">{m.insumo}</span><span className="ng-sub">{nombreInsumo.get(m.insumo)}</span></td>
                    <td>{MOTIVOS[m.motivo] ?? m.motivo}</td>
                    <td className={`ng-num ng-mono ${m.cantidad > 0 ? 'ng-bien' : ''}`}>{m.cantidad > 0 ? '+' : '−'}{cant(Math.abs(m.cantidad))}</td>
                    <td>{m.pedido_id ? `Pedido #${codigoPedido.get(m.pedido_id) ?? m.pedido_id}` : m.nota}{m.costo_unit ? <span className="ng-sub">{usd(m.costo_unit)} c/u</span> : null}</td>
                    <td>{!m.pedido_id && <BorrarMov m={m} pedir={pedir} listo={async () => { await recargar(); avisar('Movimiento borrado') }} />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {movimientos.length > verMov && <button type="button" className="ik-btn pn-mas" onClick={() => setVerMov((n) => n + 60)}>Ver más</button>}
      </section>

      {editando && <EditorInsumo insumo={editando} pedir={pedir} cerrar={() => setEditando(null)} listo={async (t) => { await recargar(); avisar(t) }} grupos={[...new Set(insumos.map((i) => i.grupo))]} conTipo={!datos.faltaActualizar} />}
    </>
  )
}

function BorrarMov({ m, pedir, listo }: { m: Movimiento; pedir: Comun['pedir']; listo: () => Promise<void> }) {
  const [seguro, setSeguro] = useState(false)
  if (!seguro) return <button type="button" className="pn-link" onClick={() => setSeguro(true)}>Borrar</button>
  return (
    <span className="ng-confirma-mini">
      <button type="button" className="pn-link ng-malo" onClick={async () => { await borrar(pedir, 'movimientos', `id=eq.${m.id}`); await listo() }}>Sí, borrar</button>
      <button type="button" className="pn-link" onClick={() => setSeguro(false)}>No</button>
    </span>
  )
}

/* ------------------------------------------------------------------ entrada */
function Entrada({ insumos, pedir, listo }: { insumos: Insumo[]; pedir: Comun['pedir']; listo: (t: string) => Promise<void> }) {
  const activos = insumos.filter((i) => i.activo)
  const [tipo, setTipo] = useState<'compra' | 'merma' | 'conteo'>('compra')
  const [codigo, setCodigo] = useState('')
  const [cantidad, setCantidad] = useState('')   // unidades sueltas
  const [paquetes, setPaquetes] = useState('')
  const [costo, setCosto] = useState('')         // precio del paquete (o de la unidad si no viene en paquetes)
  const [conGasto, setConGasto] = useState(true)
  const [cuenta, setCuenta] = useState('efectivo_usd')
  const [proveedor, setProveedor] = useState('')
  const [nota, setNota] = useState('')
  const [error, setError] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const ins = insumos.find((i) => i.codigo === codigo)
  useEffect(() => { if (ins && tipo === 'compra' && !costo && ins.costo_paquete) setCosto(String(ins.costo_paquete)) }, [ins, tipo, costo])

  const por = ins?.por_paquete ?? 1
  const conPaq = por > 1
  const n = Math.round(((conPaq ? (Number(paquetes) || 0) * por : 0) + (Number(cantidad) || 0)) * 100) / 100
  const vacio = cantidad === '' && (!conPaq || paquetes === '')
  const costoUnidad = (Number(costo) || 0) / por
  const total = tipo === 'compra' ? n * costoUnidad : 0
  const u = (k: number) => unidades(ins?.unidad ?? 'unidad', k)

  const enviar = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    if (!ins) { setError('Elige el código.'); return }
    if (!(n >= 0) || vacio || Number(cantidad) < 0 || Number(paquetes) < 0 || (tipo !== 'conteo' && n <= 0)) { setError('Escribe una cantidad válida.'); return }
    setOcupado(true)
    try {
      if (tipo === 'conteo') {
        const dif = Math.round((n - ins.stock) * 100) / 100
        if (dif === 0) { await listo(`${ins.codigo}: el conteo coincide`); return }
        await guardar(pedir, 'movimientos', { insumo: ins.codigo, cantidad: dif, motivo: 'ajuste', nota: nota.trim() || `Conteo: ${n}` })
        await listo(`${ins.codigo} ajustado a ${cant(n)}`)
      } else if (tipo === 'merma') {
        await guardar(pedir, 'movimientos', { insumo: ins.codigo, cantidad: -n, motivo: 'merma', costo_unit: ins.costo || null, nota: nota.trim() || 'Merma' })
        await listo(`Merma de ${cant(n)} ${ins.nombre.toLowerCase()}`)
      } else {
        let gasto_id: number | null = null
        if (conGasto && total > 0) {
          const g = await guardar<{ id: number }>(pedir, 'gastos', {
            categoria: 'Flores e insumos', descripcion: conPaq && Number(paquetes) > 0 && !Number(cantidad) ? `${cant(Number(paquetes))} paq × ${ins.nombre} (${cant(n)} ${u(n)})` : `${cant(n)} × ${ins.nombre}`, monto: Math.round(total * 100) / 100, cuenta, proveedor: proveedor.trim(),
          })
          gasto_id = g.id
        }
        await guardar(pedir, 'movimientos', { insumo: ins.codigo, cantidad: n, motivo: 'compra', costo_unit: costoUnidad ? Math.round(costoUnidad * 10000) / 10000 : null, gasto_id, nota: nota.trim() || proveedor.trim() })
        if (Number(costo) > 0 && Number(costo) !== ins.costo_paquete) await guardar(pedir, 'insumos', { costo_paquete: Number(costo) }, `codigo=eq.${encodeURIComponent(ins.codigo)}`)
        await listo(`Entraron ${cant(n)} ${ins.nombre.toLowerCase()}${gasto_id ? ' y se anotó el gasto' : ''}`)
      }
      setCantidad(''); setPaquetes(''); setNota(''); setProveedor('')
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setOcupado(false)
    }
  }

  return (
    <form className="pn-marco pn-card ng-entrada" onSubmit={enviar}>
      <div className="ng-entrada__top">
        <h2>Registrar en el inventario</h2>
        <div className="ng-seg" role="radiogroup" aria-label="Tipo de registro">
          {([['compra', 'Compra / entrada'], ['merma', 'Merma'], ['conteo', 'Conteo']] as const).map(([id, t]) => (
            <label key={id}><input type="radio" name="tipo-mov" checked={tipo === id} onChange={() => setTipo(id)} /><span>{t}</span></label>
          ))}
        </div>
      </div>
      <div className="ng-entrada__campos">
        <label className="ng-campo"><span>Código</span>
          <select value={codigo} onChange={(e) => { setCodigo(e.target.value); setCosto('') }}>
            <option value="">Elige…</option>
            {activos.map((i) => <option key={i.codigo} value={i.codigo}>{i.codigo} · {i.nombre} ({cant(i.stock)})</option>)}
          </select>
        </label>
        {conPaq && (
          <label className="ng-campo"><span>{tipo === 'conteo' ? 'Paquetes cerrados' : tipo === 'merma' ? 'Paquetes dañados' : 'Paquetes'} <i>(de {cant(por)})</i></span>
            <input type="number" inputMode="numeric" min={0} step="1" value={paquetes} onChange={(e) => setPaquetes(e.target.value)} />
          </label>
        )}
        <label className="ng-campo"><span>{conPaq ? `${u(2)} sueltas`.replace(/^./, (c) => c.toUpperCase()) : tipo === 'conteo' ? 'Hay en total' : tipo === 'merma' ? 'Se dañaron' : 'Entraron'}</span>
          <input type="number" inputMode="decimal" min={0} step="0.01" value={cantidad} onChange={(e) => setCantidad(e.target.value)} />
        </label>
        {tipo === 'compra' && <label className="ng-campo"><span>{conPaq ? 'Precio del paquete $' : 'Costo c/u $'}</span><input type="number" inputMode="decimal" min={0} step="0.01" value={costo} onChange={(e) => setCosto(e.target.value)} /></label>}
        {tipo === 'compra' && <label className="ng-campo"><span>Proveedor</span><input value={proveedor} maxLength={80} onChange={(e) => setProveedor(e.target.value)} /></label>}
        {tipo !== 'compra' && <label className="ng-campo ng-ancho"><span>Nota</span><input value={nota} maxLength={200} onChange={(e) => setNota(e.target.value)} placeholder={tipo === 'merma' ? 'Se marchitaron, se rompieron…' : 'Conteo del lunes…'} /></label>}
      </div>
      {tipo === 'compra' && (
        <div className="ng-entrada__gasto">
          <label className="pn-check"><input type="checkbox" checked={conGasto} onChange={(e) => setConGasto(e.target.checked)} /> Anotarlo también como gasto{total > 0 ? ` (${usd(total)})` : ''}</label>
          {conGasto && (
            <label className="ng-sel"><span>Pagado con</span>
              <select value={cuenta} onChange={(e) => setCuenta(e.target.value)}>{CUENTAS_PAGO.map(([id, t]) => <option key={id} value={id}>{t}</option>)}</select>
            </label>
          )}
        </div>
      )}
      {ins && !vacio && conPaq && tipo !== 'conteo' && <p className="pn-nota ng-nota-0">En total: {cant(n)} {u(n)}{tipo === 'compra' && costoUnidad > 0 ? ` a ${usd4(costoUnidad)} c/u` : ''}.</p>}
      {tipo === 'conteo' && ins && !vacio && <p className="pn-nota ng-nota-0">Hay {cant(n)} {u(n)}{enPaquetes(n, por) && ` (${enPaquetes(n, por)})`}. El sistema dice {cant(ins.stock)}; se anotará un ajuste de {n - ins.stock > 0 ? '+' : ''}{cant(n - ins.stock)}.</p>}
      {error && <p className="pn-error" role="alert">{error}</p>}
      <div className="ng-entrada__acc"><button className="ik-btn ik-btn--solid" disabled={ocupado}>{ocupado ? 'Guardando…' : 'Registrar'}</button></div>
    </form>
  )
}

/* ------------------------------------------------------------------ editor de código */
export function EditorInsumo({ insumo, pedir, cerrar, listo, grupos, conTipo = true }: { insumo: Partial<Insumo>; pedir: Comun['pedir']; cerrar: () => void; listo: (t: string) => Promise<void>; grupos: string[]; conTipo?: boolean }) {
  const nuevo = !insumo.codigo
  const [f, setF] = useState({
    codigo: insumo.codigo ?? '', nombre: insumo.nombre ?? '', grupo: insumo.grupo ?? '', color: insumo.color ?? '', unidad: insumo.unidad ?? 'unidad',
    minimo: String(insumo.minimo ?? 0), por_paquete: String(insumo.por_paquete ?? 1), costo_paquete: String(insumo.costo_paquete ?? 0), tipo: insumo.tipo ?? 'flor', principal: insumo.principal ?? false, activo: insumo.activo ?? true,
  })
  const [error, setError] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const dlg = useRef<HTMLDialogElement>(null)
  useEffect(() => { dlg.current?.showModal() }, [])
  const pon = (k: keyof typeof f, v: string | boolean) => setF((x) => ({ ...x, [k]: v }))
  const sugerido = () => {
    const a = f.grupo.normalize('NFD').replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase()
    const b = f.color.normalize('NFD').replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase()
    return a ? `${a}-${b || '01'}` : ''
  }

  const enviar = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    const codigo = (f.codigo || sugerido()).toUpperCase().replace(/[^A-Z0-9-]/g, '')
    if (!/^[A-Z0-9-]{2,16}$/.test(codigo)) { setError('El código lleva de 2 a 16 letras, números o guiones (ej. ROS-ROJ).'); return }
    if (f.nombre.trim().length < 2 || f.grupo.trim().length < 2) { setError('Escribe el nombre y el grupo.'); return }
    setOcupado(true)
    try {
      const fila = { codigo, nombre: f.nombre.trim(), grupo: f.grupo.trim(), color: f.color.trim(), unidad: f.unidad.trim() || 'unidad',
        minimo: Number(f.minimo) || 0, por_paquete: Number(f.por_paquete) > 0 ? Number(f.por_paquete) : 1, costo_paquete: Number(f.costo_paquete) || 0, principal: f.principal, activo: f.activo,
        ...(conTipo ? { tipo: f.tipo } : {}) }
      await guardar(pedir, 'insumos', fila, nuevo ? undefined : `codigo=eq.${encodeURIComponent(insumo.codigo!)}`)
      await listo(nuevo ? `Código ${codigo} creado` : `${codigo} guardado`)
      cerrar()
    } catch (err) { setError((err as Error).message) } finally { setOcupado(false) }
  }

  return (
    <dialog ref={dlg} className="ng-lado ng-lado--chico" onClose={cerrar} onClick={(e) => { if (e.target === dlg.current) dlg.current?.close() }} aria-labelledby="ng-in-t">
      <form className="ng-lado__in" onSubmit={enviar}>
        <header className="ng-lado__top">
          <div><h2 id="ng-in-t">{nuevo ? 'Nuevo código' : insumo.codigo}</h2>{!nuevo && <p>Stock actual: {cant(insumo.stock ?? 0)} {insumo.unidad}</p>}</div>
          <button type="button" className="ng-cerrar" onClick={() => dlg.current?.close()} aria-label="Cerrar">
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="1.4" fill="none" strokeLinecap="round" /></svg>
          </button>
        </header>
        <fieldset className="ng-grupo">
          <legend>Datos</legend>
          <div className="ng-seg ng-seg--ancho" role="radiogroup" aria-label="Qué es">
            {([['flor', 'Flor o follaje'], ['articulo', 'Artículo (papel, lazo, caja…)']] as const).map(([id, t]) => (
              <label key={id}><input type="radio" name="tipo-ins" checked={f.tipo === id} onChange={() => pon('tipo', id)} /><span>{t}</span></label>
            ))}
          </div>
          <div className="ng-dos">
            <label className="ng-campo"><span>Grupo</span><input list="ng-grupos" value={f.grupo} maxLength={30} onChange={(e) => pon('grupo', e.target.value)} placeholder={f.tipo === 'articulo' ? 'Papel, Lazo, Caja…' : 'Rosa, Girasol, Follaje…'} /><datalist id="ng-grupos">{grupos.map((g) => <option key={g} value={g} />)}</datalist></label>
            <label className="ng-campo"><span>Color</span><input value={f.color} maxLength={30} onChange={(e) => pon('color', e.target.value)} placeholder="roja" /></label>
          </div>
          <div className="ng-dos">
            <label className="ng-campo"><span>Nombre</span><input value={f.nombre} maxLength={60} onChange={(e) => pon('nombre', e.target.value)} placeholder="Rosa roja" /></label>
            <label className="ng-campo"><span>Código {nuevo && sugerido() && !f.codigo && <i>(se usará {sugerido()})</i>}</span>
              <input value={f.codigo} maxLength={16} onChange={(e) => pon('codigo', e.target.value.toUpperCase())} placeholder={sugerido() || 'ROS-ROJ'} autoCapitalize="characters" />
            </label>
          </div>
          <div className="ng-dos">
            <label className="ng-campo"><span>Se cuenta por</span><input value={f.unidad} maxLength={20} onChange={(e) => pon('unidad', e.target.value)} placeholder="unidad, pliego, vara…" /></label>
            <label className="ng-campo"><span>Avisar con ({unidades(f.unidad, 2)})</span><input type="number" inputMode="decimal" min={0} step="0.01" value={f.minimo} onChange={(e) => pon('minimo', e.target.value)} /></label>
          </div>
          <div className="pn-editor__checks">
            <label className="pn-check"><input type="checkbox" checked={f.principal} onChange={(e) => pon('principal', e.target.checked)} /> Usar si el pedido no dice color</label>
            <label className="pn-check"><input type="checkbox" checked={f.activo} onChange={(e) => pon('activo', e.target.checked)} /> Activo</label>
          </div>
        </fieldset>
        <fieldset className="ng-grupo">
          <legend>Paquete y costo</legend>
          <div className="ng-dos">
            <label className="ng-campo"><span>El paquete trae</span><input type="number" inputMode="decimal" min={1} step="1" value={f.por_paquete} onChange={(e) => pon('por_paquete', e.target.value)} /></label>
            <label className="ng-campo"><span>Precio del paquete $</span><input type="number" inputMode="decimal" min={0} step="0.01" value={f.costo_paquete} onChange={(e) => pon('costo_paquete', e.target.value)} /></label>
          </div>
          <p className="pn-nota ng-nota-0">
            {Number(f.costo_paquete) > 0
              ? <>Cada {(f.unidad || 'unidad').trim()} cuesta <b>{usd4((Number(f.costo_paquete) || 0) / (Number(f.por_paquete) > 0 ? Number(f.por_paquete) : 1))}</b>{Number(f.por_paquete) > 1 ? ` (${usd(Number(f.costo_paquete))} ÷ ${cant(Number(f.por_paquete))})` : ''}.</>
              : 'Si no viene en paquetes, deja 1 y escribe el precio de una unidad.'}
          </p>
        </fieldset>
        {error && <p className="pn-error" role="alert">{error}</p>}
        <footer className="ng-lado__pie">
          <span className="ng-esp" />
          <button type="button" className="ik-btn" onClick={() => dlg.current?.close()}>Cancelar</button>
          <button className="ik-btn ik-btn--solid" disabled={ocupado}>{ocupado ? 'Guardando…' : 'Guardar'}</button>
        </footer>
      </form>
    </dialog>
  )
}
