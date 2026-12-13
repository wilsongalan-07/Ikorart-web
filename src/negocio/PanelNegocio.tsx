/**
 * Panel → Negocio: pedidos, clientes, inventario, costos de los ramos y finanzas en un mismo lugar.
 * Todo vive en Supabase (supabase/negocio.sql) y el servidor copia cada cambio a Google Drive.
 */
import { useCallback, useEffect, useState } from 'react'
import type { Pedir } from '../panel-api'
import { TasaProvider } from '../tasa'
import { useRamos } from '../ramos'
import { cargarTodo, type Datos } from './datos'
import { Pedidos } from './Pedidos'
import { Clientes } from './Clientes'
import { Inventario } from './Inventario'
import { Costos } from './Costos'
import { Finanzas } from './Finanzas'
import { Capital } from './Capital'
import './negocio.css'

const SECCIONES = [
  ['pedidos', 'Pedidos'], ['clientes', 'Clientes'], ['inventario', 'Inventario'], ['finanzas', 'Finanzas'],
] as const
type Seccion = (typeof SECCIONES)[number][0] | 'costos' | 'capital'

export type Comun = {
  pedir: Pedir
  datos: Datos
  recargar: () => Promise<void>
  avisar: (t: string) => void
}

/** `fija`: muestra solo esa sección, sin la barra (Costos y Capital tienen su propia pestaña arriba en el panel). */
export function PanelNegocio({ pedir, fija }: { pedir: Pedir; fija?: Seccion }) {
  const [elegida, setSec] = useState<Seccion>(() => {
    const s = location.hash.split('/')[1]
    return SECCIONES.some(([id]) => id === s) ? (s as Seccion) : 'pedidos'
  })
  const sec = fija ?? elegida
  const ir = (s: Seccion) => { setSec(s); history.replaceState(null, '', s === 'pedidos' ? location.pathname : `#negocio/${s}`) }
  const [datos, setDatos] = useState<Datos | null>(null)
  const [error, setError] = useState('')
  const [aviso, setAviso] = useState('')
  const avisar = useCallback((t: string) => { setAviso(t); window.setTimeout(() => setAviso(''), 2600) }, [])

  const recargar = useCallback(async () => {
    try {
      setDatos(await cargarTodo(pedir))
      setError('')
    } catch (e) {
      setError((e as Error).message)
    }
  }, [pedir])
  useEffect(() => { recargar() }, [recargar])
  // los pedidos del bot llegan solos: se revisa cada minuto mientras la pestaña está a la vista
  useEffect(() => {
    const t = window.setInterval(() => { if (!document.hidden) recargar() }, 60000)
    return () => clearInterval(t)
  }, [recargar])

  const ramos = useRamos()

  return (
    <TasaProvider>
      {!fija && <div className="ng-barra">
        <nav className="ng-secciones" aria-label="Secciones del negocio">
          {SECCIONES.map(([id, n]) => (
            <button key={id} type="button" aria-pressed={sec === id} onClick={() => ir(id)}>{n}</button>
          ))}
        </nav>
      </div>}

      {error && (
        <div className="pn-marco ng-falla" role="alert">
          <p className="pn-error">{error}</p>
          <button type="button" className="ik-btn" onClick={recargar}>Intentar de nuevo</button>
        </div>
      )}
      {!datos && !error && <Esqueleto />}

      {datos && (
        <div key={sec} className="pn-cambio ng-sec">
          {sec === 'pedidos' && <Pedidos pedir={pedir} datos={datos} recargar={recargar} avisar={avisar} ramos={ramos} />}
          {sec === 'clientes' && <Clientes pedir={pedir} datos={datos} recargar={recargar} avisar={avisar} />}
          {sec === 'inventario' && <Inventario pedir={pedir} datos={datos} recargar={recargar} avisar={avisar} />}
          {sec === 'costos' && <Costos pedir={pedir} datos={datos} recargar={recargar} avisar={avisar} ramos={ramos} />}
          {sec === 'capital' && <Capital pedir={pedir} datos={datos} recargar={recargar} avisar={avisar} />}
          {sec === 'finanzas' && <Finanzas pedir={pedir} datos={datos} recargar={recargar} avisar={avisar} />}
        </div>
      )}
      {aviso && <p className="pn-toast" role="status"><span>{aviso}</span></p>}
    </TasaProvider>
  )
}

function Esqueleto() {
  return (
    <div className="ng-esqueleto" aria-busy="true" aria-label="Cargando el negocio">
      <span /><span /><span /><span />
      <i /><i /><i /><i /><i /><i />
    </div>
  )
}
