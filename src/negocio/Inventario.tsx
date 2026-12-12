/**
 * Negocio → Inventario: cada flor o material tiene un código (ROS-ROJ = rosa roja). Las recetas dicen qué lleva
 * cada ramo; cuando un pedido pasa a «Pagado», la base de datos descuenta solo esas flores (y las devuelve si
 * se cancela). Aquí se registran las compras, las mermas y los conteos.
 */
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import type { Ramo } from '../ikorart.config'
import { Cifra } from '../panel-graficas'
import type { Comun } from './PanelNegocio'
import {
  MOTIVOS, borrar, cant, descargarCSV, diaDe, fechaHora, guardar, hoy, lunesDe, usd, type Insumo, type Movimiento, type Receta,
} from './datos'

const CUENTAS_PAGO = [['efectivo_usd', 'Efectivo $'], ['pago_movil', 'Pago Móvil'], ['zelle', 'Zelle'], ['binance', 'Binance'], ['efectivo_bs', 'Efectivo Bs'], ['otro', 'Otro']] as const

export function Inventario({ pedir, datos, recargar, avisar, ramos }: Comun & { ramos: Ramo[] }) {
  const { insumos, recetas, movimientos, pedidos } = datos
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
    ['minimo', 'Mínimo'], ['costo', 'Costo $'], ['valor', 'Valor $'],
  ], lista)

  return (
    <>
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
              <thead><tr><th>Código</th><th>Nombre</th><th>Grupo</th><th className="ng-num">Stock</th><th className="ng-num">Mínimo</th><th className="ng-num">Costo</th><th className="ng-num">Valor</th><th>Último movimiento</th></tr></thead>
              <tbody>
                {lista.map((i) => (
                  <tr key={i.codigo} className={`ng-fila${i.activo ? '' : ' is-inactivo'}`} onClick={() => setEditando(i)}>
                    <td className="ng-cod"><button type="button" onClick={() => setEditando(i)}>{i.codigo}</button></td>
                    <td>{i.nombre}{i.principal && <span className="ng-sub">principal del grupo</span>}</td>
                    <td>{i.grupo}</td>
                    <td className="ng-num ng-mono">
                      <span className={i.stock <= 0 && i.activo ? 'ng-malo' : ''}>{cant(i.stock)}</span>
                      {bajo(i) && <span className={`ng-pill ${i.stock <= 0 ? 'is-cancelado' : 'is-por_verificar'}`}>{i.stock <= 0 ? 'Agotado' : 'Bajo'}</span>}
                      <span className="ng-sub">{i.unidad}</span>
                    </td>
                    <td className="ng-num ng-mono">{cant(i.minimo)}</td>
                    <td className="ng-num ng-mono">{usd(i.costo)}</td>
                    <td className="ng-num ng-mono">{usd(i.valor)}</td>
                    <td className="ng-mono">{i.ultimo_movimiento ? fechaHora(i.ultimo_movimiento) : <span className="ng-tenue">—</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Recetas recetas={recetas} insumos={insumos} ramos={ramos} pedir={pedir} listo={async (t) => { await recargar(); avisar(t) }} />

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

      {editando && <EditorInsumo insumo={editando} pedir={pedir} cerrar={() => setEditando(null)} listo={async (t) => { await recargar(); avisar(t) }} grupos={[...new Set(insumos.map((i) => i.grupo))]} />}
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
  const [cantidad, setCantidad] = useState('')
  const [costo, setCosto] = useState('')
  const [conGasto, setConGasto] = useState(true)
  const [cuenta, setCuenta] = useState('efectivo_usd')
  const [proveedor, setProveedor] = useState('')
  const [nota, setNota] = useState('')
  const [error, setError] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const ins = insumos.find((i) => i.codigo === codigo)
  useEffect(() => { if (ins && tipo === 'compra' && !costo && ins.costo) setCosto(String(ins.costo)) }, [ins, tipo, costo])

  const n = Number(cantidad)
  const total = tipo === 'compra' ? n * (Number(costo) || 0) : 0

  const enviar = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    if (!ins) { setError('Elige el código.'); return }
    if (!(n >= 0) || cantidad === '' || (tipo !== 'conteo' && n <= 0)) { setError('Escribe una cantidad válida.'); return }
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
            categoria: 'Flores e insumos', descripcion: `${cant(n)} × ${ins.nombre}`, monto: Math.round(total * 100) / 100, cuenta, proveedor: proveedor.trim(),
          })
          gasto_id = g.id
        }
        await guardar(pedir, 'movimientos', { insumo: ins.codigo, cantidad: n, motivo: 'compra', costo_unit: Number(costo) || null, gasto_id, nota: nota.trim() || proveedor.trim() })
        if (Number(costo) > 0 && Number(costo) !== ins.costo) await guardar(pedir, 'insumos', { costo: Number(costo) }, `codigo=eq.${encodeURIComponent(ins.codigo)}`)
        await listo(`Entraron ${cant(n)} ${ins.nombre.toLowerCase()}${gasto_id ? ' y se anotó el gasto' : ''}`)
      }
      setCantidad(''); setNota(''); setProveedor('')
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
        <label className="ng-campo"><span>{tipo === 'conteo' ? 'Hay en total' : tipo === 'merma' ? 'Se dañaron' : 'Entraron'}</span>
          <input type="number" inputMode="decimal" min={0} step="0.01" value={cantidad} onChange={(e) => setCantidad(e.target.value)} />
        </label>
        {tipo === 'compra' && <label className="ng-campo"><span>Costo c/u $</span><input type="number" inputMode="decimal" min={0} step="0.01" value={costo} onChange={(e) => setCosto(e.target.value)} /></label>}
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
      {tipo === 'conteo' && ins && cantidad !== '' && <p className="pn-nota ng-nota-0">El sistema dice {cant(ins.stock)}; se anotará un ajuste de {Number(cantidad) - ins.stock > 0 ? '+' : ''}{cant(Number(cantidad) - ins.stock)}.</p>}
      {error && <p className="pn-error" role="alert">{error}</p>}
      <div className="ng-entrada__acc"><button className="ik-btn ik-btn--solid" disabled={ocupado}>{ocupado ? 'Guardando…' : 'Registrar'}</button></div>
    </form>
  )
}

/* ------------------------------------------------------------------ recetas */
function Recetas({ recetas, insumos, ramos, pedir, listo }: { recetas: Receta[]; insumos: Insumo[]; ramos: Ramo[]; pedir: Comun['pedir']; listo: (t: string) => Promise<void> }) {
  const grupos = [...new Set(insumos.filter((i) => i.activo).map((i) => i.grupo))].sort()
  const [abierta, setAbierta] = useState<string | null>(null)
  const [grupo, setGrupo] = useState('')
  const [fijo, setFijo] = useState('')
  const [n, setN] = useState('1')
  const [error, setError] = useState('')
  const porRamo = useMemo(() => {
    const m = new Map<string, Receta[]>()
    for (const r of recetas) m.set(r.ramo_id, [...(m.get(r.ramo_id) ?? []), r])
    return m
  }, [recetas])
  const nombreIns = new Map(insumos.map((i) => [i.codigo, i.nombre]))
  const sinReceta = ramos.filter((r) => !porRamo.has(r.id)).length

  const agregar = async (ramo: Ramo) => {
    setError('')
    const g = fijo ? insumos.find((i) => i.codigo === fijo)?.grupo ?? grupo : grupo
    if (!g || !(Number(n) > 0)) { setError('Elige qué lleva y cuántas.'); return }
    try {
      await guardar(pedir, 'recetas', { ramo_id: ramo.id, grupo: g, insumo: fijo || null, cantidad: Number(n) })
      setGrupo(''); setFijo(''); setN('1')
      await listo(`${ramo.nombre}: receta actualizada`)
    } catch (e) { setError((e as Error).message) }
  }

  return (
    <section className="pn-marco pn-card">
      <h2>Recetas de los ramos</h2>
      <p className="pn-nota">Lo que lleva cada ramo. Por grupo (Rosa) usa el color del pedido; con un código fijo (PAP-NEG) usa siempre ese.{sinReceta ? ` ${sinReceta} ${sinReceta === 1 ? 'ramo no tiene' : 'ramos no tienen'} receta: no descuentan nada.` : ''}</p>
      <ul className="ng-recetas">
        {ramos.map((ramo) => {
          const lineas = porRamo.get(ramo.id) ?? []
          const ab = abierta === ramo.id
          return (
            <li key={ramo.id} className={ab ? 'is-abierta' : ''}>
              <button type="button" className="ng-receta__fila" aria-expanded={ab} onClick={() => { setAbierta(ab ? null : ramo.id); setError('') }}>
                <span className="ng-receta__n">{ramo.nombre}</span>
                <span className="ng-receta__l">{lineas.length ? lineas.map((l) => `${cant(l.cantidad)} × ${l.insumo ? nombreIns.get(l.insumo) ?? l.insumo : l.grupo}`).join(' · ') : <em>Sin receta</em>}</span>
                <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="1.4" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
              </button>
              {ab && (
                <div className="ng-receta__ed">
                  {lineas.map((l) => (
                    <div key={l.id} className="ng-receta__linea">
                      <span className="ng-mono">{cant(l.cantidad)} ×</span>
                      <span>{l.insumo ? `${nombreIns.get(l.insumo) ?? l.insumo} (${l.insumo})` : `${l.grupo} del color del pedido`}</span>
                      <button type="button" className="pn-link" onClick={async () => { await borrar(pedir, 'recetas', `id=eq.${l.id}`); await listo(`${ramo.nombre}: línea quitada`) }}>Quitar</button>
                    </div>
                  ))}
                  <div className="ng-receta__nueva">
                    <label className="ng-campo"><span>Cuántas</span><input type="number" inputMode="decimal" min={0.01} step="0.01" value={n} onChange={(e) => setN(e.target.value)} /></label>
                    <label className="ng-campo"><span>Grupo</span>
                      <select value={grupo} onChange={(e) => { setGrupo(e.target.value); setFijo('') }}>
                        <option value="">Elige…</option>{grupos.map((g) => <option key={g} value={g}>{g}</option>)}
                      </select>
                    </label>
                    <label className="ng-campo"><span>o código fijo</span>
                      <select value={fijo} onChange={(e) => setFijo(e.target.value)}>
                        <option value="">Según el color</option>
                        {insumos.filter((i) => i.activo && (!grupo || i.grupo === grupo)).map((i) => <option key={i.codigo} value={i.codigo}>{i.codigo} · {i.nombre}</option>)}
                      </select>
                    </label>
                    <button type="button" className="ik-btn ng-btn-s" onClick={() => agregar(ramo)}>Agregar</button>
                  </div>
                  {error && <p className="pn-error">{error}</p>}
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/* ------------------------------------------------------------------ editor de código */
function EditorInsumo({ insumo, pedir, cerrar, listo, grupos }: { insumo: Partial<Insumo>; pedir: Comun['pedir']; cerrar: () => void; listo: (t: string) => Promise<void>; grupos: string[] }) {
  const nuevo = !insumo.codigo
  const [f, setF] = useState({
    codigo: insumo.codigo ?? '', nombre: insumo.nombre ?? '', grupo: insumo.grupo ?? '', color: insumo.color ?? '', unidad: insumo.unidad ?? 'unidad',
    minimo: String(insumo.minimo ?? 0), costo: String(insumo.costo ?? 0), principal: insumo.principal ?? false, activo: insumo.activo ?? true,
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
        minimo: Number(f.minimo) || 0, costo: Number(f.costo) || 0, principal: f.principal, activo: f.activo }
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
          <div className="ng-dos">
            <label className="ng-campo"><span>Grupo</span><input list="ng-grupos" value={f.grupo} maxLength={30} onChange={(e) => pon('grupo', e.target.value)} placeholder="Rosa, Papel, Lazo…" /><datalist id="ng-grupos">{grupos.map((g) => <option key={g} value={g} />)}</datalist></label>
            <label className="ng-campo"><span>Color</span><input value={f.color} maxLength={30} onChange={(e) => pon('color', e.target.value)} placeholder="roja" /></label>
          </div>
          <div className="ng-dos">
            <label className="ng-campo"><span>Nombre</span><input value={f.nombre} maxLength={60} onChange={(e) => pon('nombre', e.target.value)} placeholder="Rosa roja" /></label>
            <label className="ng-campo"><span>Código {nuevo && sugerido() && !f.codigo && <i>(se usará {sugerido()})</i>}</span>
              <input value={f.codigo} maxLength={16} onChange={(e) => pon('codigo', e.target.value.toUpperCase())} placeholder={sugerido() || 'ROS-ROJ'} autoCapitalize="characters" />
            </label>
          </div>
          <div className="ng-tres">
            <label className="ng-campo"><span>Unidad</span><input value={f.unidad} maxLength={20} onChange={(e) => pon('unidad', e.target.value)} /></label>
            <label className="ng-campo"><span>Avisar con</span><input type="number" inputMode="decimal" min={0} step="0.01" value={f.minimo} onChange={(e) => pon('minimo', e.target.value)} /></label>
            <label className="ng-campo"><span>Costo c/u $</span><input type="number" inputMode="decimal" min={0} step="0.01" value={f.costo} onChange={(e) => pon('costo', e.target.value)} /></label>
          </div>
          <div className="pn-editor__checks">
            <label className="pn-check"><input type="checkbox" checked={f.principal} onChange={(e) => pon('principal', e.target.checked)} /> Usar si el pedido no dice color</label>
            <label className="pn-check"><input type="checkbox" checked={f.activo} onChange={(e) => pon('activo', e.target.checked)} /> Activo</label>
          </div>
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
