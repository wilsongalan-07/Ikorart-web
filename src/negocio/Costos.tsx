/**
 * Negocio → Costos: el precio de cada material por paquete (la rosa: paquete de 24 a 13 $ → 0,5417 $ cada una),
 * la receta de cada ramo (Granate = 6 rosas + 3 pliegos de papel coreano + 8 varas de rusco) y, con eso, cuánto
 * cuesta hacer cada ramo, cuánto queda de ganancia y el margen sobre el precio de venta.
 * Las recetas son las mismas que descuentan el inventario cuando un pedido pasa a «Pagado».
 */
import { useMemo, useState } from 'react'
import type { Ramo } from '../ikorart.config'
import { Cifra } from '../panel-graficas'
import type { Comun } from './PanelNegocio'
import { EditorInsumo } from './Inventario'
import { borrar, cant, descargarCSV, guardar, pct, unidades, usd, usd4, type Insumo, type Receta } from './datos'

const normal = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()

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
  /** líneas sin material o sin precio: el costo sale más bajo de lo real */
  faltan: number
}

export function costear(ramos: Ramo[], recetas: Receta[], insumos: Insumo[]): CostoRamo[] {
  return ramos.map((ramo) => {
    const lineas = recetas.filter((r) => r.ramo_id === ramo.id).map((l) => {
      const ins = materialDe(l, insumos)
      return { l, ins, costo: ins ? l.cantidad * ins.costo : 0 }
    })
    const costo = lineas.reduce((a, x) => a + x.costo, 0)
    const ganancia = ramo.precio - costo
    return { ramo, lineas, costo, ganancia, margen: ramo.precio > 0 ? ganancia / ramo.precio : 0, faltan: lineas.filter((x) => !x.ins || !x.ins.costo).length }
  })
}

export function Costos({ pedir, datos, recargar, avisar, ramos }: Comun & { ramos: Ramo[] }) {
  const { insumos, recetas } = datos
  const [editando, setEditando] = useState<Partial<Insumo> | null>(null)
  const listo = async (t: string) => { await recargar(); avisar(t) }

  const filas = useMemo(() => costear(ramos, recetas, insumos), [ramos, recetas, insumos])
  // solo los ramos con receta y todos sus materiales con precio: si falta un precio, el margen saldría inflado
  const completos = filas.filter((f) => f.lineas.length && !f.faltan)
  const r = useMemo(() => {
    const orden = [...completos].sort((a, b) => b.margen - a.margen)
    const venta = completos.reduce((a, f) => a + f.ramo.precio, 0)
    return {
      promedio: venta > 0 ? completos.reduce((a, f) => a + f.ganancia, 0) / venta : 0,
      mejor: orden[0],
      peor: orden[orden.length - 1],
      sinPrecio: insumos.filter((i) => i.activo && !i.costo_paquete).length,
    }
  }, [completos, insumos])

  const materiales = [...insumos].filter((i) => i.activo).sort((a, b) => a.grupo.localeCompare(b.grupo) || a.nombre.localeCompare(b.nombre))

  const csv = () => descargarCSV('costos-ramos', [
    ['ramo', 'Ramo'], ['receta', 'Receta'], ['costo', 'Costo $'], ['precio', 'Precio $'], ['ganancia', 'Ganancia $'], ['margen', 'Margen %'],
  ], filas.map((f) => ({
    ramo: f.ramo.nombre,
    receta: f.lineas.map((x) => `${cant(x.l.cantidad)} ${x.ins ? x.ins.nombre : x.l.grupo}`).join(' + '),
    costo: f.costo.toFixed(2), precio: f.ramo.precio.toFixed(2), ganancia: f.ganancia.toFixed(2), margen: (f.margen * 100).toFixed(1),
  })))

  return (
    <>
      <div className="pn-head">
        <h1>Costos</h1>
        <div className="ng-acciones">
          <button type="button" className="ik-btn" onClick={csv} disabled={!filas.length}>Descargar CSV</button>
          <button type="button" className="ik-btn" onClick={() => setEditando({})}>Nuevo material</button>
        </div>
      </div>

      <section className="pn-cifras ng-cifras4" aria-label="Resumen de costos">
        <Cifra k="Ramos con costo" v={`${completos.length} de ${filas.length}`} nota={completos.length < filas.length ? 'a los demás les falta receta o algún precio' : 'todos con costo completo'} />
        <Cifra k="Margen promedio" v={completos.length ? pct(r.promedio) : '—'} nota="ganancia ÷ precio de venta" />
        <Cifra k="Más rentable" v={r.mejor ? r.mejor.ramo.nombre : '—'} nota={r.mejor ? `${pct(r.mejor.margen)} · gana ${usd(r.mejor.ganancia)}` : 'pon los precios en Materiales'} />
        <Cifra k="Menor margen" v={r.peor ? r.peor.ramo.nombre : '—'} nota={r.peor ? `${pct(r.peor.margen)} · gana ${usd(r.peor.ganancia)}` : 'pon los precios en Materiales'} />
      </section>

      <section className="pn-marco pn-card">
        <h2>Materiales</h2>
        <p className="pn-nota">Lo que trae cada paquete y lo que cuesta; el costo de cada unidad se calcula solo. Toca uno para cambiarlo.{r.sinPrecio ? ` ${r.sinPrecio} ${r.sinPrecio === 1 ? 'material no tiene' : 'materiales no tienen'} precio todavía.` : ''}</p>
        <div className="ng-tabla ng-tabla--suave">
          <table>
            <thead><tr><th>Código</th><th>Material</th><th className="ng-num">El paquete trae</th><th className="ng-num">Precio del paquete</th><th className="ng-num">Costo por unidad</th></tr></thead>
            <tbody>
              {materiales.map((i) => (
                <tr key={i.codigo} className="ng-fila" onClick={() => setEditando(i)}>
                  <td className="ng-cod"><button type="button" onClick={() => setEditando(i)}>{i.codigo}</button></td>
                  <td>{i.nombre}<span className="ng-sub">{i.grupo}</span></td>
                  <td className="ng-num ng-mono">{cant(i.por_paquete)} {unidades(i.unidad, i.por_paquete)}</td>
                  <td className="ng-num ng-mono">{i.costo_paquete ? usd(i.costo_paquete) : <span className="ng-malo">Sin precio</span>}</td>
                  <td className="ng-num ng-mono">{i.costo ? usd4(i.costo) : <span className="ng-tenue">—</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <Ramos filas={filas} insumos={insumos} pedir={pedir} listo={listo} />

      {editando && <EditorInsumo insumo={editando} pedir={pedir} cerrar={() => setEditando(null)} listo={listo} grupos={[...new Set(insumos.map((i) => i.grupo))]} />}
    </>
  )
}

/* ------------------------------------------------------------------ ramos: receta + costo */
function Ramos({ filas, insumos, pedir, listo }: { filas: CostoRamo[]; insumos: Insumo[]; pedir: Comun['pedir']; listo: (t: string) => Promise<void> }) {
  const grupos = [...new Set(insumos.filter((i) => i.activo).map((i) => i.grupo))].sort()
  const [abierta, setAbierta] = useState<string | null>(null)
  const [grupo, setGrupo] = useState('')
  const [fijo, setFijo] = useState('')
  const [n, setN] = useState('1')
  const [error, setError] = useState('')
  const sinReceta = filas.filter((f) => !f.lineas.length).length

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

  const nombreLinea = (x: CostoRamo['lineas'][number]) =>
    x.l.insumo ? x.ins?.nombre ?? x.l.insumo : `${x.l.grupo} del color del pedido`

  return (
    <section className="pn-marco pn-card">
      <h2>Ramos: costo, ganancia y margen</h2>
      <p className="pn-nota">
        Lo que lleva cada ramo y lo que cuesta hacerlo (solo materiales: sin delivery ni mano de obra). Toca un ramo para cambiar su receta.
        Por grupo (Rosa) se calcula con el principal del grupo y al vender usa el color del pedido; con un código fijo (PAP-COR) usa siempre ese.
        {sinReceta ? ` ${sinReceta} ${sinReceta === 1 ? 'ramo no tiene' : 'ramos no tienen'} receta: no tienen costo ni descuentan inventario.` : ''}
      </p>
      <div className="ng-costos__cab" aria-hidden="true">
        <span>Ramo</span><span className="ng-num">Costo</span><span className="ng-num">Precio</span><span className="ng-num">Ganancia</span><span className="ng-num">Margen</span><span />
      </div>
      <ul className="ng-recetas ng-costos">
        {filas.map((f) => {
          const { ramo } = f
          const ab = abierta === ramo.id
          const hay = f.lineas.length > 0
          const ok = hay && !f.faltan   // costo completo: se puede dar ganancia y margen
          return (
            <li key={ramo.id} className={ab ? 'is-abierta' : ''}>
              <button type="button" className="ng-receta__fila ng-costo__fila" aria-expanded={ab} onClick={() => { setAbierta(ab ? null : ramo.id); setError('') }}>
                <span>
                  <span className="ng-receta__n">{ramo.nombre}</span>
                  <span className="ng-receta__l">{hay ? f.lineas.map((x) => `${cant(x.l.cantidad)} × ${(x.l.insumo && x.ins ? x.ins.nombre : x.l.grupo).toLowerCase()}`).join(' · ') : <em>Sin receta</em>}</span>
                </span>
                <span className="ng-num ng-mono" data-k="Costo">{hay && f.costo > 0 ? usd(f.costo) : '—'}{f.faltan > 0 && <span className="ng-sub ng-malo">falta precio</span>}</span>
                <span className="ng-num ng-mono" data-k="Precio">{usd(ramo.precio)}</span>
                <span className={`ng-num ng-mono ${ok ? (f.ganancia >= 0 ? 'ng-bien' : 'ng-malo') : 'ng-tenue'}`} data-k="Ganancia">{ok ? usd(f.ganancia) : '—'}</span>
                <span className="ng-num ng-mono ng-margen" data-k="Margen">
                  {ok ? pct(f.margen) : <span className="ng-tenue">—</span>}
                  {ok && <i className="ng-margen__barra" aria-hidden="true"><b style={{ width: `${Math.max(0, Math.min(100, f.margen * 100))}%` }} /></i>}
                </span>
                <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="1.4" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
              </button>
              {ab && (
                <div className="ng-receta__ed">
                  {f.lineas.map((x) => (
                    <div key={x.l.id} className="ng-receta__linea ng-costo__linea">
                      <span className="ng-mono">{cant(x.l.cantidad)} ×</span>
                      <span>
                        {nombreLinea(x)}{x.l.insumo ? ` (${x.l.insumo})` : ''}
                        <span className="ng-sub">
                          {x.ins
                            ? x.ins.costo ? `${usd4(x.ins.costo)} c/${(x.ins.unidad || 'unidad').trim()}${x.ins.por_paquete > 1 ? ` (paquete de ${cant(x.ins.por_paquete)} a ${usd(x.ins.costo_paquete)})` : ''}` : 'Sin precio: ponlo en Materiales'
                            : 'No hay ningún material activo de ese grupo'}
                        </span>
                      </span>
                      <span className="ng-num ng-mono">{usd(x.costo)}</span>
                      <button type="button" className="pn-link" onClick={async () => { await borrar(pedir, 'recetas', `id=eq.${x.l.id}`); await listo(`${ramo.nombre}: línea quitada`) }}>Quitar</button>
                    </div>
                  ))}
                  {hay && !ok && <p className="pn-nota ng-nota-0 ng-malo">Falta el precio de algún material: ponlo en Materiales (arriba) para ver la ganancia y el margen.</p>}
                  {ok && (
                    <dl className="ng-costo__total">
                      <div><dt>Cuesta hacerlo</dt><dd className="ng-mono">{usd(f.costo)}</dd></div>
                      <div><dt>Se vende en</dt><dd className="ng-mono">{usd(ramo.precio)}</dd></div>
                      <div><dt>Ganancia</dt><dd className={`ng-mono ${f.ganancia >= 0 ? 'ng-bien' : 'ng-malo'}`}>{usd(f.ganancia)}</dd></div>
                      <div><dt>Margen</dt><dd className="ng-mono">{pct(f.margen)}</dd></div>
                    </dl>
                  )}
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
