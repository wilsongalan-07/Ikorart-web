/** Panel → Reseñas: publica, oculta o borra las reseñas que dejan los clientes. */
import { useCallback, useEffect, useState } from 'react'
import { errorSupabase, type Pedir } from './panel-api'

type Resena = { id: number; creado: string; nombre: string; estrellas: number; texto: string; ramo: string | null; aprobada: boolean; ip: string | null
  cliente_id?: string | null; clientes?: { nombre: string; correo: string } | null }

const fecha = (s: string) =>
  new Date(s).toLocaleString('es-VE', { timeZone: 'America/Caracas', day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })

export function PanelResenas({ pedir }: { pedir: Pedir }) {
  const [lista, setLista] = useState<Resena[] | null>(null)
  const [error, setError] = useState('')
  const [filtro, setFiltro] = useState<'pendientes' | 'publicadas'>('pendientes')

  const cargar = useCallback(async () => {
    setError('')
    // con el cliente que la escribió (si clientes.sql aún no se ejecutó, sin él)
    let r = await pedir('/rest/v1/resenas?select=*,clientes(nombre,correo)&order=creado.desc&limit=500')
    if (!r.ok) r = await pedir('/rest/v1/resenas?select=*&order=creado.desc&limit=500')
    if (!r.ok) { setError(await errorSupabase(r, 'resenas')); setLista([]); return }
    setLista(await r.json())
  }, [pedir])
  useEffect(() => { cargar() }, [cargar])

  const publicar = async (x: Resena, aprobada: boolean) => {
    const r = await pedir(`/rest/v1/resenas?id=eq.${x.id}`, { method: 'PATCH', body: JSON.stringify({ aprobada }) })
    if (!r.ok) return setError(await errorSupabase(r, 'resenas'))
    setLista((l) => (l ?? []).map((y) => (y.id === x.id ? { ...y, aprobada } : y)))
  }
  const borrar = async (x: Resena) => {
    if (!window.confirm(`¿Borrar la reseña de ${x.nombre}? No se puede deshacer.`)) return
    const r = await pedir(`/rest/v1/resenas?id=eq.${x.id}`, { method: 'DELETE' })
    if (!r.ok) return setError(await errorSupabase(r, 'resenas'))
    setLista((l) => (l ?? []).filter((y) => y.id !== x.id))
  }

  const pendientes = (lista ?? []).filter((x) => !x.aprobada)
  const publicadas = (lista ?? []).filter((x) => x.aprobada)
  const ver = filtro === 'pendientes' ? pendientes : publicadas

  return (
    <>
      <div className="pn-head">
        <h1>Reseñas</h1>
        <div className="pn-filtros" role="group" aria-label="Estado">
          <button type="button" aria-pressed={filtro === 'pendientes'} onClick={() => setFiltro('pendientes')}>Por revisar ({pendientes.length})</button>
          <button type="button" aria-pressed={filtro === 'publicadas'} onClick={() => setFiltro('publicadas')}>Publicadas ({publicadas.length})</button>
        </div>
      </div>
      <p className="pn-nota pn-nota--top">
        Las reseñas nuevas no se ven en la página hasta que las publicas. Solo pueden escribirlas clientes con cuenta,
        y aquí ves quién la envió.
      </p>
      {error && <p className="pn-error pn-marco" role="alert">{error}</p>}
      {!lista && !error && <p className="pn-vacio">Cargando reseñas…</p>}
      {lista && !ver.length && !error && (
        <p className="pn-vacio">{filtro === 'pendientes' ? 'No hay reseñas por revisar.' : 'Aún no has publicado reseñas.'}</p>
      )}
      <ul className="pn-resenas" key={filtro}>
        {ver.map((x) => (
          <li key={x.id} className="pn-resena pn-marco">
            <p className="pn-resena__e" aria-label={`${x.estrellas} de 5 estrellas`}>
              {'★'.repeat(x.estrellas)}<span>{'★'.repeat(5 - x.estrellas)}</span>
            </p>
            <p className="pn-resena__t">{x.texto}</p>
            <p className="pn-resena__m">
              <strong>{x.nombre}</strong>{x.ramo && ` · ${x.ramo}`} · {fecha(x.creado)}
              {x.ip && <span className="pn-mono"> · {x.ip}</span>}
            </p>
            {x.clientes
              ? <p className="pn-resena__c">Cliente: <strong>{x.clientes.nombre}</strong> · {x.clientes.correo}</p>
              : <p className="pn-resena__c">Sin cuenta de cliente (anterior a las cuentas, o la cuenta se borró)</p>}
            <div className="pn-resena__acc">
              {x.aprobada
                ? <button type="button" className="ik-btn" onClick={() => publicar(x, false)}>Ocultar</button>
                : <button type="button" className="ik-btn ik-btn--solid" onClick={() => publicar(x, true)}>Publicar</button>}
              <button type="button" className="pn-link" onClick={() => borrar(x)}>Borrar</button>
            </div>
          </li>
        ))}
      </ul>
    </>
  )
}
