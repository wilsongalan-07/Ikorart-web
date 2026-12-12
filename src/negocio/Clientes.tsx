/** Negocio → Clientes: quién compra, cuánto y qué, a partir de los pedidos (se agrupan por teléfono o nombre). */
import { Fragment, useMemo, useState } from 'react'
import { Cifra } from '../panel-graficas'
import type { Comun } from './PanelNegocio'
import { COBRADO, descargarCSV, diaDe, fechaCorta, fechaLarga, hoy, nombreEstado, nombreOrigen, soloDigitos, sumarDias, telWa, usd, type Pedido } from './datos'

type Cliente = {
  clave: string; nombre: string; telefono: string; usuario: string; origen: string
  pedidos: Pedido[]; compras: number; gastado: number; cancelados: number
  primero: string; ultimo: string; favorito: string
}

const claveDe = (p: Pedido) => {
  const d = soloDigitos(p.cliente_telefono)
  if (d.length >= 7) return `t${d.slice(-10)}`
  if (p.cliente_usuario) return `u${p.cliente_usuario.toLowerCase()}`
  return `n${p.cliente_nombre.toLowerCase().trim()}`
}

export function Clientes({ datos }: Comun) {
  const [q, setQ] = useState('')
  const [orden, setOrden] = useState<'gastado' | 'ultimo' | 'compras'>('ultimo')
  const [abierto, setAbierto] = useState<string | null>(null)

  const clientes = useMemo(() => {
    const m = new Map<string, Cliente>()
    for (const p of [...datos.pedidos].reverse()) {           // de más viejo a más nuevo
      const k = claveDe(p)
      if (k === 'n') continue
      const c = m.get(k) ?? { clave: k, nombre: '', telefono: '', usuario: '', origen: nombreOrigen(p.origen), pedidos: [], compras: 0, gastado: 0, cancelados: 0, primero: p.creado, ultimo: p.creado, favorito: '' }
      c.pedidos.unshift(p)
      if (p.cliente_nombre) c.nombre = p.cliente_nombre
      if (p.cliente_telefono) c.telefono = p.cliente_telefono
      if (p.cliente_usuario) c.usuario = p.cliente_usuario
      c.ultimo = p.creado
      if (COBRADO.includes(p.estado)) { c.compras++; c.gastado += p.total }
      if (p.estado === 'cancelado') c.cancelados++
      m.set(k, c)
    }
    for (const c of m.values()) {
      const n = new Map<string, number>()
      for (const p of c.pedidos) if (p.ramo_nombre) n.set(p.ramo_nombre, (n.get(p.ramo_nombre) ?? 0) + p.cantidad)
      c.favorito = [...n.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? ''
    }
    return [...m.values()]
  }, [datos.pedidos])

  const lista = useMemo(() => {
    const t = q.trim().toLowerCase()
    const td = soloDigitos(t)
    const xs = clientes.filter((c) => !t || c.nombre.toLowerCase().includes(t) || c.usuario.toLowerCase().includes(t) || (td.length >= 3 && soloDigitos(c.telefono).includes(td)))
    return xs.sort((a, b) => orden === 'gastado' ? b.gastado - a.gastado : orden === 'compras' ? b.compras - a.compras : b.ultimo.localeCompare(a.ultimo))
  }, [clientes, q, orden])

  const r = useMemo(() => {
    const desde = sumarDias(hoy(), -30)
    const conCompra = clientes.filter((c) => c.compras > 0)
    return {
      total: clientes.length,
      repiten: conCompra.filter((c) => c.compras > 1).length,
      conCompra: conCompra.length,
      nuevos: clientes.filter((c) => diaDe(c.primero) >= desde).length,
      ticket: conCompra.length ? conCompra.reduce((a, c) => a + c.gastado, 0) / conCompra.reduce((a, c) => a + c.compras, 0) : 0,
    }
  }, [clientes])

  const csv = () => descargarCSV('clientes', [
    ['nombre', 'Cliente'], ['telefono', 'Teléfono'], ['usuario', 'Usuario'], ['compras', 'Compras'], ['gastado', 'Gastado $'],
    ['cancelados', 'Cancelados'], ['favorito', 'Ramo favorito'], ['primero', 'Primer pedido'], ['ultimo', 'Último pedido'],
  ], lista.map((c) => ({ ...c, gastado: c.gastado.toFixed(2), primero: fechaLarga(diaDe(c.primero)), ultimo: fechaLarga(diaDe(c.ultimo)) })))

  return (
    <>
      <div className="pn-head">
        <h1>Clientes</h1>
        <div className="ng-acciones"><button type="button" className="ik-btn" onClick={csv} disabled={!lista.length}>Descargar CSV</button></div>
      </div>
      <section className="pn-cifras ng-cifras4" aria-label="Resumen de clientes">
        <Cifra k="Clientes" v={r.total} nota={`${r.conCompra} con al menos una compra`} />
        <Cifra k="Vuelven a comprar" v={r.repiten} nota={r.conCompra ? `${Math.round((r.repiten / r.conCompra) * 100)} % de los que compran` : 'Sin compras aún'} />
        <Cifra k="Nuevos en 30 días" v={r.nuevos} />
        <Cifra k="Compra promedio" v={usd(r.ticket)} />
      </section>

      <section className="pn-marco ng-hoja">
        <div className="ng-hoja__filtros">
          <div className="ng-hoja__fila2">
            <label className="ng-buscar"><span className="ng-sr">Buscar</span>
              <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar nombre, teléfono o usuario" />
            </label>
            <label className="ng-sel"><span>Orden</span>
              <select value={orden} onChange={(e) => setOrden(e.target.value as typeof orden)}>
                <option value="ultimo">Pedido más reciente</option>
                <option value="gastado">Más gastado</option>
                <option value="compras">Más compras</option>
              </select>
            </label>
          </div>
        </div>
        {!lista.length ? (
          <div className="ng-vacio"><p>{clientes.length ? 'Nadie coincide con la búsqueda.' : 'Los clientes aparecen aquí con su primer pedido.'}</p></div>
        ) : (
          <div className="ng-tabla">
            <table>
              <thead><tr><th>Cliente</th><th>Teléfono</th><th className="ng-num">Compras</th><th className="ng-num">Gastado</th><th>Ramo favorito</th><th>Último pedido</th><th /></tr></thead>
              <tbody>
                {lista.map((c) => (
                  <Fragment key={c.clave}>
                    <tr className={`ng-fila${abierto === c.clave ? ' is-abierta' : ''}`} onClick={(e) => { if (!(e.target as HTMLElement).closest('a')) setAbierto(abierto === c.clave ? null : c.clave) }}>
                      <td className="ng-cli"><strong>{c.nombre || c.usuario || 'Sin nombre'}</strong><span>{c.origen}{c.cancelados ? ` · ${c.cancelados} cancelado${c.cancelados > 1 ? 's' : ''}` : ''}</span></td>
                      <td className="ng-mono">{c.telefono || <span className="ng-tenue">—</span>}</td>
                      <td className="ng-num ng-mono">{c.compras}</td>
                      <td className="ng-num ng-mono">{usd(c.gastado)}</td>
                      <td>{c.favorito || <span className="ng-tenue">—</span>}</td>
                      <td className="ng-mono">{fechaCorta(diaDe(c.ultimo))}</td>
                      <td>{soloDigitos(c.telefono).length >= 10 && <a className="pn-link" href={`https://wa.me/${telWa(c.telefono)}`} target="_blank" rel="noopener">WhatsApp</a>}</td>
                    </tr>
                    {abierto === c.clave && (
                      <tr className="ng-detalle"><td colSpan={7}>
                        <ul>
                          {c.pedidos.map((p) => (
                            <li key={p.id}>
                              <span className="ng-mono">#{p.codigo}</span>
                              <span>{fechaLarga(diaDe(p.creado))}</span>
                              <span>{p.ramo_nombre || p.extras}{p.cantidad > 1 ? ` ×${p.cantidad}` : ''}</span>
                              <span className="ng-mono">{usd(p.total)}</span>
                              <span className={`ng-pill is-${p.estado}`}>{nombreEstado(p.estado)}</span>
                            </li>
                          ))}
                        </ul>
                      </td></tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <p className="pn-nota ng-pie-nota">Las cuentas de clientes de la página siguen apagadas para el público; esta lista se arma sola con los pedidos.</p>
    </>
  )
}
