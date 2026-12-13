/**
 * Panel → Costos (pestaña propia). Cuatro partes:
 *   · Ramos: cuánto cuesta hacer cada ramo del catálogo, en cuánto se vende, cuánto queda de ganancia y el margen.
 *     Al tocar uno se ve su receta (lo que lleva, precio por unidad y subtotal) y se puede cambiar.
 *   · Flores: cada flor con lo que trae el paquete, el precio del paquete y el precio por unidad.
 *   · Artículos: lo mismo para papel coreano, lazos, cintas, cajas…
 *   · Cotizar: arma un ramo a mano (o parte de uno del catálogo) y da costo, ganancia y precio sugerido.
 * Las recetas son las mismas que descuentan el inventario cuando un pedido pasa a «Pagado».
 */
import { Fragment, useMemo, useState } from 'react'
import type { Ramo } from '../ikorart.config'
import { Cifra } from '../panel-graficas'
import type { Comun } from './PanelNegocio'
import { EditorInsumo } from './Inventario'
import { borrar, cant, descargarCSV, enPaquetes, guardar, pct, unidades, usd, usd4, type Insumo, type Receta } from './datos'

const normal = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
const unidadDe = (i: Insumo) => (i.unidad || 'unidad').trim()

/** El material con el que se calcula una línea: el código fijo o, si es «por grupo», el principal del grupo. */
function materialDe(l: Receta, insumos: Insumo[]): Insumo | undefined {
  if (l.insumo) return insumos.find((i) => i.codigo === l.insumo)
  const g = insumos.filter((i) => i.activo && normal(i.grupo) === normal(l.grupo))
  return g.find((i) => i.principal) ?? g[0]
}

export type CostoRamo = {
  ramo: Ramo
  lineas: { l: Receta; ins?: Insumo; costo: number }[]
  costo: number
  ganancia: number
  margen: number
  /** nombres de lo que no tiene precio: el costo real es mayor */
  faltan: string[]
}

export function costear(ramos: Ramo[], recetas: Receta[], insumos: Insumo[]): CostoRamo[] {
  return ramos.map((ramo) => {
    const lineas = recetas.filter((r) => r.ramo_id === ramo.id).map((l) => {
      const ins = materialDe(l, insumos)
      return { l, ins, costo: ins ? l.cantidad * ins.costo : 0 }
    })
    const costo = lineas.reduce((a, x) => a + x.costo, 0)
    const ganancia = ramo.precio - costo
    return {
      ramo, lineas, costo, ganancia,
      margen: ramo.precio > 0 ? ganancia / ramo.precio : 0,
      faltan: lineas.filter((x) => !x.ins || !x.ins.costo).map((x) => x.ins?.nombre ?? x.l.grupo),
    }
  })
}

const VISTAS = [['ramos', 'Ramos'], ['flores', 'Flores'], ['articulos', 'Artículos'], ['cotizar', 'Cotizar un ramo']] as const
type Vista = (typeof VISTAS)[number][0]

export function Costos({ pedir, datos, recargar, avisar, ramos }: Comun & { ramos: Ramo[] }) {
  const { insumos, recetas } = datos
  const [vista, setVista] = useState<Vista>(() => {
    const v = location.hash.split('/')[1]
    return VISTAS.some(([id]) => id === v) ? (v as Vista) : 'ramos'
  })
  const ir = (v: Vista) => { setVista(v); history.replaceState(null, '', `#costos/${v}`) }
  const [editando, setEditando] = useState<Partial<Insumo> | null>(null)
  const listo = async (t: string) => { await recargar(); avisar(t) }
  const filas = useMemo(() => costear(ramos, recetas, insumos), [ramos, recetas, insumos])

  const nuevo = vista === 'articulos' ? 'Nuevo artículo' : vista === 'flores' ? 'Nueva flor' : ''

  return (
    <>
      <div className="pn-head">
        <h1>Costos</h1>
        {nuevo && (
          <div className="ng-acciones">
            <button type="button" className="ik-btn" onClick={() => setEditando({ tipo: vista === 'articulos' ? 'articulo' : 'flor', unidad: 'unidad', por_paquete: 1 })}>{nuevo}</button>
          </div>
        )}
      </div>

      {datos.faltaActualizar && (
        <div className="pn-marco ng-falla" role="alert">
          <p className="pn-error">
            La base de datos del servidor todavía no tiene los paquetes, los precios por paquete ni la separación entre flores y artículos,
            por eso aquí faltan precios. En el servidor ejecuta: <code>bash /opt/ikorart/scripts/negocio-vps.sh</code> y recarga esta página.
          </p>
        </div>
      )}

      <nav className="ng-subvistas" aria-label="Partes de Costos">
        {VISTAS.map(([id, n]) => (
          <button key={id} type="button" aria-pressed={vista === id} onClick={() => ir(id)}>{n}</button>
        ))}
      </nav>

      {vista === 'ramos' && <Ramos filas={filas} insumos={insumos} pedir={pedir} listo={listo} />}
      {vista === 'flores' && <Materiales tipo="flor" insumos={insumos} editar={setEditando} />}
      {vista === 'articulos' && <Materiales tipo="articulo" insumos={insumos} editar={setEditando} />}
      {vista === 'cotizar' && <Cotizar insumos={insumos} filas={filas} />}

      {editando && (
        <EditorInsumo insumo={editando} pedir={pedir} cerrar={() => setEditando(null)} listo={listo}
          grupos={[...new Set(insumos.map((i) => i.grupo))]} conTipo={!datos.faltaActualizar} />
      )}
    </>
  )
}

/* ------------------------------------------------------------------ ramos */
function Ramos({ filas, insumos, pedir, listo }: { filas: CostoRamo[]; insumos: Insumo[]; pedir: Comun['pedir']; listo: (t: string) => Promise<void> }) {
  const [abierto, setAbierto] = useState<string | null>(null)
  // solo los que tienen algún precio: con costo 0 la ganancia y el margen serían falsos
  const conReceta = filas.filter((f) => f.lineas.length && f.costo > 0)
  const r = useMemo(() => {
    const orden = [...conReceta].sort((a, b) => b.margen - a.margen)
    const venta = conReceta.reduce((a, f) => a + f.ramo.precio, 0)
    const gan = conReceta.reduce((a, f) => a + f.ganancia, 0)
    return {
      ganancia: conReceta.length ? gan / conReceta.length : 0,
      margen: venta > 0 ? gan / venta : 0,
      mejor: orden[0], peor: orden[orden.length - 1],
    }
  }, [conReceta])

  const csv = () => descargarCSV('costos-ramos', [
    ['ramo', 'Ramo'], ['lleva', 'Lleva'], ['costo', 'Cuesta hacerlo $'], ['precio', 'Se vende en $'], ['ganancia', 'Ganancia $'], ['margen', 'Margen %'], ['falta', 'Falta precio de'],
  ], filas.map((f) => ({
    ramo: f.ramo.nombre,
    lleva: f.lineas.map((x) => `${cant(x.l.cantidad)} ${x.ins ? x.ins.nombre : x.l.grupo}`).join(' + '),
    costo: f.costo.toFixed(2), precio: f.ramo.precio.toFixed(2), ganancia: f.ganancia.toFixed(2), margen: (f.margen * 100).toFixed(1),
    falta: f.faltan.join(', '),
  })))

  return (
    <>
      <section className="pn-cifras ng-cifras4" aria-label="Resumen de los ramos">
        <Cifra k="Ganancia promedio" v={conReceta.length ? usd(r.ganancia) : '—'} nota="por ramo vendido" />
        <Cifra k="Margen promedio" v={conReceta.length ? pct(r.margen) : '—'} nota="de cada $ que se cobra" />
        <Cifra k="Más rentable" v={r.mejor ? r.mejor.ramo.nombre : '—'} nota={r.mejor ? `${pct(r.mejor.margen)} · te quedan ${usd(r.mejor.ganancia)}` : ''} />
        <Cifra k="Menor margen" v={r.peor ? r.peor.ramo.nombre : '—'} nota={r.peor ? `${pct(r.peor.margen)} · te quedan ${usd(r.peor.ganancia)}` : ''} />
      </section>

      <section className="pn-marco ng-hoja">
        <div className="ng-hoja__titulo">
          <div>
            <h2>Cuánto cuesta cada ramo y cuánto te queda</h2>
            <p className="pn-nota">Costo de los materiales de la receta (sin delivery ni mano de obra). Toca un ramo para ver el detalle y cambiar su receta.</p>
          </div>
          <button type="button" className="ik-btn" onClick={csv}>Descargar CSV</button>
        </div>
        <div className="ng-tabla ng-tabla--libre">
          <table className="ng-tabla-ramos">
            <thead>
              <tr><th>Ramo</th><th className="ng-ramo-l">Lleva</th><th className="ng-num">Cuesta hacerlo</th><th className="ng-num">Se vende en</th><th className="ng-num">Te queda</th><th className="ng-num">Margen</th></tr>
            </thead>
            <tbody>
              {filas.map((f) => {
                const ab = abierto === f.ramo.id
                const hay = f.lineas.length > 0 && f.costo > 0
                return (
                  <Fragment key={f.ramo.id}>
                    <tr className={`ng-fila${ab ? ' is-abierta' : ''}`} onClick={() => setAbierto(ab ? null : f.ramo.id)}>
                      <td className="ng-ramo-n">
                        <button type="button" aria-expanded={ab}>{f.ramo.nombre}</button>
                      </td>
                      <td className="ng-ramo-l" data-k="Lleva">{f.lineas.length ? f.lineas.map((x) => `${cant(x.l.cantidad)} ${(x.l.insumo && x.ins ? x.ins.nombre : x.l.grupo).toLowerCase()}`).join(' · ') : <em className="ng-malo">Sin receta</em>}</td>
                      <td className="ng-num ng-mono" data-k="Cuesta hacerlo">
                        {hay ? usd(f.costo) : '—'}
                        {f.faltan.length > 0 && <span className="ng-sub ng-malo">sin precio: {f.faltan.join(', ').toLowerCase()}</span>}
                      </td>
                      <td className="ng-num ng-mono" data-k="Se vende en">{usd(f.ramo.precio)}</td>
                      <td data-k="Te queda" className={`ng-num ng-mono ng-fuerte ${hay ? (f.ganancia >= 0 ? 'ng-bien' : 'ng-malo') : 'ng-tenue'}`}>{hay ? usd(f.ganancia) : '—'}</td>
                      <td className="ng-num ng-mono" data-k="Margen">
                        {hay ? pct(f.margen) : '—'}
                        {hay && <i className="ng-margen__barra" aria-hidden="true"><b style={{ width: `${Math.max(0, Math.min(100, f.margen * 100))}%` }} /></i>}
                      </td>
                    </tr>
                    {ab && (
                      <tr className="ng-detalle-fila">
                        <td colSpan={6}><Receta f={f} insumos={insumos} pedir={pedir} listo={listo} /></td>
                      </tr>
                    )}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>
    </>
  )
}

/** Detalle de un ramo: cada línea con su precio, el total y el formulario para cambiar la receta. */
function Receta({ f, insumos, pedir, listo }: { f: CostoRamo; insumos: Insumo[]; pedir: Comun['pedir']; listo: (t: string) => Promise<void> }) {
  const [codigo, setCodigo] = useState('')
  const [n, setN] = useState('1')
  const [porColor, setPorColor] = useState(true)
  const [error, setError] = useState('')
  const { ramo } = f
  const ins = insumos.find((i) => i.codigo === codigo)

  const agregar = async () => {
    setError('')
    if (!ins || !(Number(n) > 0)) { setError('Elige qué lleva y cuántas.'); return }
    // las flores de un grupo con colores (Rosa) pueden ir «según el color del pedido»
    const variosColores = insumos.filter((i) => i.activo && i.grupo === ins.grupo).length > 1
    try {
      await guardar(pedir, 'recetas', { ramo_id: ramo.id, grupo: ins.grupo, insumo: variosColores && porColor ? null : ins.codigo, cantidad: Number(n) })
      setCodigo(''); setN('1')
      await listo(`${ramo.nombre}: receta actualizada`)
    } catch (e) { setError((e as Error).message) }
  }

  return (
    <div className="ng-receta-det">
      {f.lineas.length > 0 && (
        <table className="ng-receta-tabla">
          <thead><tr><th>Lleva</th><th className="ng-num">Cantidad</th><th className="ng-num">Precio por unidad</th><th className="ng-num">Subtotal</th><th /></tr></thead>
          <tbody>
            {f.lineas.map((x) => (
              <tr key={x.l.id}>
                <td>
                  {x.ins ? x.ins.nombre : x.l.grupo}
                  <span className="ng-sub">{x.l.insumo ? 'siempre este' : 'del color que pida el cliente'}{x.ins && x.ins.por_paquete > 1 ? ` · paquete de ${cant(x.ins.por_paquete)} a ${usd(x.ins.costo_paquete)}` : ''}</span>
                </td>
                <td className="ng-num ng-mono" data-k="Cantidad">{cant(x.l.cantidad)} {x.ins ? unidades(unidadDe(x.ins), x.l.cantidad) : ''}</td>
                <td className="ng-num ng-mono" data-k="Por unidad">{x.ins?.costo ? usd4(x.ins.costo) : <span className="ng-malo">sin precio</span>}</td>
                <td className="ng-num ng-mono" data-k="Subtotal">{usd(x.costo)}</td>
                <td><button type="button" className="pn-link" onClick={async () => { await borrar(pedir, 'recetas', `id=eq.${x.l.id}`); await listo(`${ramo.nombre}: línea quitada`) }}>Quitar</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {f.costo > 0 && (
        <dl className="ng-costo__total">
          <div><dt>Cuesta hacerlo</dt><dd className="ng-mono">{usd(f.costo)}</dd></div>
          <div><dt>Se vende en</dt><dd className="ng-mono">{usd(ramo.precio)}</dd></div>
          <div><dt>Te queda</dt><dd className={`ng-mono ${f.ganancia >= 0 ? 'ng-bien' : 'ng-malo'}`}>{usd(f.ganancia)}</dd></div>
          <div><dt>Margen</dt><dd className="ng-mono">{pct(f.margen)}</dd></div>
        </dl>
      )}
      {f.faltan.length > 0 && <p className="pn-nota ng-nota-0 ng-malo">Falta el precio de {f.faltan.join(', ').toLowerCase()}: ponlo en Flores o Artículos para que el costo sea exacto.</p>}
      <div className="ng-receta__nueva ng-receta__nueva--3">
        <label className="ng-campo"><span>Agregar</span>
          <select value={codigo} onChange={(e) => setCodigo(e.target.value)}>
            <option value="">Elige una flor o artículo…</option>
            <OpcionesMateriales insumos={insumos} />
          </select>
        </label>
        <label className="ng-campo"><span>Cuántas</span><input type="number" inputMode="decimal" min={0.01} step="0.01" value={n} onChange={(e) => setN(e.target.value)} /></label>
        <button type="button" className="ik-btn ng-btn-s" onClick={agregar}>Agregar</button>
      </div>
      {ins && insumos.filter((i) => i.activo && i.grupo === ins.grupo).length > 1 && (
        <label className="pn-check"><input type="checkbox" checked={porColor} onChange={(e) => setPorColor(e.target.checked)} /> Usar el {ins.grupo.toLowerCase()} del color que pida el cliente (para el inventario)</label>
      )}
      {error && <p className="pn-error">{error}</p>}
    </div>
  )
}

function OpcionesMateriales({ insumos }: { insumos: Insumo[] }) {
  const activos = insumos.filter((i) => i.activo)
  const orden = (a: Insumo, b: Insumo) => a.nombre.localeCompare(b.nombre)
  return (
    <>
      <optgroup label="Flores">{activos.filter((i) => i.tipo === 'flor').sort(orden).map((i) => <option key={i.codigo} value={i.codigo}>{i.nombre} · {i.costo ? usd4(i.costo) : 'sin precio'}</option>)}</optgroup>
      <optgroup label="Artículos">{activos.filter((i) => i.tipo === 'articulo').sort(orden).map((i) => <option key={i.codigo} value={i.codigo}>{i.nombre} · {i.costo ? usd4(i.costo) : 'sin precio'}</option>)}</optgroup>
    </>
  )
}

/* ------------------------------------------------------------------ flores y artículos */
function Materiales({ tipo, insumos, editar }: { tipo: 'flor' | 'articulo'; insumos: Insumo[]; editar: (i: Insumo) => void }) {
  const [q, setQ] = useState('')
  const [inactivos, setInactivos] = useState(false)
  const todos = insumos.filter((i) => i.tipo === tipo)
  const t = normal(q)
  const lista = todos
    .filter((i) => (inactivos || i.activo) && (!t || normal(`${i.nombre} ${i.grupo} ${i.codigo}`).includes(t)))
    .sort((a, b) => a.nombre.localeCompare(b.nombre))
  const sinPrecio = todos.filter((i) => i.activo && !i.costo).length
  const nombre = tipo === 'flor' ? 'flores' : 'artículos'

  const csv = () => descargarCSV(`costos-${nombre}`, [
    ['nombre', 'Nombre'], ['codigo', 'Código'], ['grupo', 'Grupo'], ['por_paquete', 'El paquete trae'], ['unidad', 'Unidad'],
    ['costo_paquete', 'Precio del paquete $'], ['costo', 'Precio por unidad $'], ['stock', 'Hay'],
  ], lista)

  return (
    <section className="pn-marco ng-hoja">
      <div className="ng-hoja__titulo">
        <div>
          <h2>{tipo === 'flor' ? 'Flores' : 'Artículos'}: paquete y precio por unidad</h2>
          <p className="pn-nota">
            {tipo === 'flor' ? 'Rosas, girasoles, follaje…' : 'Papel coreano, lazos, cintas, cajas…'} Escribe lo que trae el paquete y lo que cuesta; el precio por unidad se calcula solo. Toca uno para cambiarlo.
            {sinPrecio ? <b className="ng-malo"> {sinPrecio} sin precio.</b> : null}
          </p>
        </div>
        <button type="button" className="ik-btn" onClick={csv} disabled={!lista.length}>Descargar CSV</button>
      </div>
      <div className="ng-hoja__filtros">
        <div className="ng-hoja__fila2">
          <label className="ng-buscar"><span className="ng-sr">Buscar</span>
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Buscar en ${nombre}`} />
          </label>
          <label className="pn-check"><input type="checkbox" checked={inactivos} onChange={(e) => setInactivos(e.target.checked)} /> Ver también los inactivos</label>
        </div>
      </div>
      {!lista.length ? <div className="ng-vacio"><p>{todos.length ? 'Nada coincide.' : `Aún no hay ${nombre}.`}</p></div> : (
        <div className="ng-tabla">
          <table>
            <thead><tr><th>{tipo === 'flor' ? 'Flor' : 'Artículo'}</th><th className="ng-num">El paquete trae</th><th className="ng-num">Precio del paquete</th><th className="ng-num">Precio por unidad</th><th className="ng-num">Hay en inventario</th></tr></thead>
            <tbody>
              {lista.map((i) => (
                <tr key={i.codigo} className={`ng-fila${i.activo ? '' : ' is-inactivo'}`} onClick={() => editar(i)}>
                  <td><button type="button" className="ng-nombre-btn" onClick={() => editar(i)}>{i.nombre}</button><span className="ng-sub">{i.codigo} · {i.grupo}</span></td>
                  <td className="ng-num ng-mono">{cant(i.por_paquete)} {unidades(unidadDe(i), i.por_paquete)}</td>
                  <td className="ng-num ng-mono">{i.costo_paquete ? usd(i.costo_paquete) : <span className="ng-malo">Sin precio</span>}</td>
                  <td className="ng-num ng-mono ng-fuerte">{i.costo ? usd4(i.costo) : <span className="ng-tenue">—</span>}<span className="ng-sub">por {unidadDe(i)}</span></td>
                  <td className="ng-num ng-mono">{cant(Math.max(0, i.stock))}{enPaquetes(i.stock, i.por_paquete) && <span className="ng-sub">{enPaquetes(i.stock, i.por_paquete)}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

/* ------------------------------------------------------------------ cotizar */
function Cotizar({ insumos, filas }: { insumos: Insumo[]; filas: CostoRamo[] }) {
  const [lineas, setLineas] = useState<{ codigo: string; n: number }[]>([])
  const [codigo, setCodigo] = useState('')
  const [n, setN] = useState('1')
  const [precio, setPrecio] = useState('')
  const porCodigo = new Map(insumos.map((i) => [i.codigo, i]))

  const partir = (id: string) => {
    const f = filas.find((x) => x.ramo.id === id)
    if (!f) return
    setLineas(f.lineas.filter((x) => x.ins).map((x) => ({ codigo: x.ins!.codigo, n: x.l.cantidad })))
    setPrecio(String(f.ramo.precio))
  }
  const agregar = () => {
    if (!codigo || !(Number(n) > 0)) return
    setLineas((ls) => {
      const ya = ls.find((l) => l.codigo === codigo)
      return ya ? ls.map((l) => (l.codigo === codigo ? { ...l, n: l.n + Number(n) } : l)) : [...ls, { codigo, n: Number(n) }]
    })
    setCodigo(''); setN('1')
  }
  const costo = lineas.reduce((a, l) => a + l.n * (porCodigo.get(l.codigo)?.costo ?? 0), 0)
  const venta = Number(precio) || 0
  const gan = venta - costo
  const sugerido = (m: number) => (costo > 0 ? Math.ceil(costo / (1 - m)) : 0)

  return (
    <section className="pn-marco pn-card ng-cotizar">
      <div className="ng-hoja__titulo ng-hoja__titulo--0">
        <div>
          <h2>Cotizar un ramo</h2>
          <p className="pn-nota">Arma un ramo con las flores y artículos que quieras (o parte de uno del catálogo) y mira cuánto cuesta, cuánto te queda y en cuánto venderlo. No se guarda: es solo para calcular.</p>
        </div>
        {lineas.length > 0 && <button type="button" className="ik-btn" onClick={() => { setLineas([]); setPrecio('') }}>Empezar de cero</button>}
      </div>

      <div className="ng-receta__nueva ng-receta__nueva--cot">
        <label className="ng-campo"><span>Partir de un ramo del catálogo</span>
          <select value="" onChange={(e) => partir(e.target.value)}>
            <option value="">Elige un ramo…</option>
            {filas.map((f) => <option key={f.ramo.id} value={f.ramo.id}>{f.ramo.nombre} ({usd(f.ramo.precio)})</option>)}
          </select>
        </label>
        <label className="ng-campo"><span>Agregar flor o artículo</span>
          <select value={codigo} onChange={(e) => setCodigo(e.target.value)}>
            <option value="">Elige…</option>
            <OpcionesMateriales insumos={insumos} />
          </select>
        </label>
        <label className="ng-campo"><span>Cuántas</span><input type="number" inputMode="decimal" min={0.01} step="0.01" value={n} onChange={(e) => setN(e.target.value)} /></label>
        <button type="button" className="ik-btn ng-btn-s" onClick={agregar} disabled={!codigo}>Agregar</button>
      </div>

      {!lineas.length ? <p className="pn-vacio">Todavía no hay nada en este ramo.</p> : (
        <table className="ng-receta-tabla">
          <thead><tr><th>Lleva</th><th className="ng-num">Cantidad</th><th className="ng-num">Precio por unidad</th><th className="ng-num">Subtotal</th><th /></tr></thead>
          <tbody>
            {lineas.map((l) => {
              const i = porCodigo.get(l.codigo)
              return (
                <tr key={l.codigo}>
                  <td>{i?.nombre ?? l.codigo}<span className="ng-sub">{i?.tipo === 'articulo' ? 'Artículo' : 'Flor'}</span></td>
                  <td className="ng-num" data-k="Cantidad">
                    <input className="ng-cant" type="number" inputMode="decimal" min={0.01} step="0.01" value={l.n}
                      onChange={(e) => setLineas((ls) => ls.map((x) => (x.codigo === l.codigo ? { ...x, n: Number(e.target.value) || 0 } : x)))} aria-label={`Cantidad de ${i?.nombre ?? l.codigo}`} />
                  </td>
                  <td className="ng-num ng-mono" data-k="Por unidad">{i?.costo ? usd4(i.costo) : <span className="ng-malo">sin precio</span>}</td>
                  <td className="ng-num ng-mono" data-k="Subtotal">{usd(l.n * (i?.costo ?? 0))}</td>
                  <td><button type="button" className="pn-link" onClick={() => setLineas((ls) => ls.filter((x) => x.codigo !== l.codigo))}>Quitar</button></td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}

      <div className="ng-cot-res">
        <dl className="ng-costo__total">
          <div><dt>Cuesta hacerlo</dt><dd className="ng-mono">{usd(costo)}</dd></div>
          <div><dt>Lo vendes en</dt><dd><label className="ng-precio"><span>$</span><input type="number" inputMode="decimal" min={0} step="0.5" value={precio} onChange={(e) => setPrecio(e.target.value)} placeholder="0" aria-label="Precio de venta" /></label></dd></div>
          <div><dt>Te queda</dt><dd className={`ng-mono ${venta ? (gan >= 0 ? 'ng-bien' : 'ng-malo') : 'ng-tenue'}`}>{venta ? usd(gan) : '—'}</dd></div>
          <div><dt>Margen</dt><dd className="ng-mono">{venta ? pct(gan / venta) : '—'}</dd></div>
        </dl>
        {costo > 0 && (
          <p className="pn-nota ng-nota-0">
            Precio sugerido: para quedarte con el 50 % véndelo en <b>{usd(sugerido(0.5))}</b>, con el 60 % en <b>{usd(sugerido(0.6))}</b> y con el 70 % en <b>{usd(sugerido(0.7))}</b>.
          </p>
        )}
      </div>
    </section>
  )
}
