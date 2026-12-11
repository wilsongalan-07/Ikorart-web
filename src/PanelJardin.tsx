/** Panel → Jardín: las palabras sembradas en la flor. Borra una que se pasó o reinicia todo el jardín. */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { errorSupabase, type Pedir } from './panel-api'
import { esOfensivo } from './filtro'
import { EN_FLOR } from './jardin'

type Palabra = { id: number; texto: string; creada: string }

const fecha = (s: string) =>
  new Date(s).toLocaleString('es-VE', { timeZone: 'America/Caracas', day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' })

export function PanelJardin({ pedir }: { pedir: Pedir }) {
  const [lista, setLista] = useState<Palabra[] | null>(null)
  const [error, setError] = useState('')
  const [q, setQ] = useState('')
  const [ver, setVer] = useState(120)
  const [aviso, setAviso] = useState('')
  const [confirmar, setConfirmar] = useState(false)
  const [borrando, setBorrando] = useState<number | 'todo' | null>(null)

  const avisar = (t: string) => { setAviso(t); window.setTimeout(() => setAviso(''), 2400) }

  const cargar = useCallback(async () => {
    setError('')
    const r = await pedir('/rest/v1/dedicatorias?select=id,texto,creada&order=id.desc&limit=2000')
    if (!r.ok) { setError(await errorSupabase(r, 'dedicatorias')); setLista([]); return [] }
    const l: Palabra[] = await r.json()
    setLista(l)
    return l
  }, [pedir])
  useEffect(() => { cargar() }, [cargar])

  const borrar = async (p: Palabra) => {
    setBorrando(p.id)
    const r = await pedir(`/rest/v1/dedicatorias?id=eq.${p.id}`, { method: 'DELETE', headers: { Prefer: 'return=representation' } })
    setBorrando(null)
    const quitadas: Palabra[] = r.ok ? await r.json() : []
    if (!r.ok || !quitadas.length) {
      setError(r.ok ? 'No se pudo borrar: ejecuta supabase/jardin-panel.sql en Supabase para dar permiso al panel.' : await errorSupabase(r, 'dedicatorias'))
      return
    }
    setLista((l) => (l ?? []).filter((x) => x.id !== p.id))
    avisar(`«${p.texto}» se quitó de la flor.`)
  }

  const reiniciar = async () => {
    setBorrando('todo')
    const r = await pedir('/rest/v1/dedicatorias?id=gt.0', { method: 'DELETE', headers: { Prefer: 'return=minimal' } })
    setBorrando(null)
    setConfirmar(false)
    if (!r.ok) { setError(await errorSupabase(r, 'dedicatorias')); return }
    const quedan = await cargar()
    if (quedan.length) setError('No se pudo reiniciar: ejecuta supabase/jardin-panel.sql en Supabase para dar permiso al panel.')
    else avisar('Jardín reiniciado: la flor empieza de nuevo.')
  }

  const filtradas = useMemo(() => {
    const t = q.trim().toLowerCase()
    return (lista ?? []).filter((p) => !t || p.texto.toLowerCase().includes(t))
  }, [lista, q])
  const sospechosas = useMemo(() => (lista ?? []).filter((p) => esOfensivo(p.texto)).length, [lista])

  return (
    <>
      <div className="pn-head">
        <h1>Jardín</h1>
        {!confirmar ? (
          <button type="button" className="ik-btn" disabled={!lista?.length} onClick={() => setConfirmar(true)}>Reiniciar jardín</button>
        ) : (
          <div className="pn-confirma pn-cambio" role="alert">
            <span>¿Borrar las {lista?.length} palabras? No se puede deshacer.</span>
            <button type="button" className="ik-btn" onClick={() => setConfirmar(false)}>Cancelar</button>
            <button type="button" className="ik-btn pn-btn-peligro" onClick={reiniciar} disabled={borrando === 'todo'}>
              {borrando === 'todo' ? 'Borrando…' : 'Sí, reiniciar'}
            </button>
          </div>
        )}
      </div>
      <p className="pn-nota pn-nota--top">
        La flor de la portada muestra las {EN_FLOR} palabras más recientes. Las que tienen groserías ya no se pueden sembrar;
        si alguna se pasó, bórrala aquí.
      </p>
      {error && <p className="pn-error pn-marco" role="alert">{error}</p>}
      <p className="pn-toast" role="status" aria-live="polite">{aviso && <span key={aviso}>{aviso}</span>}</p>

      {lista && (
        <section className="pn-cifras pn-cifras--3">
          <div className="pn-cifra"><p className="pn-cifra__k">Palabras sembradas</p><p className="pn-cifra__v">{lista.length.toLocaleString('es-VE')}</p></div>
          <div className="pn-cifra"><p className="pn-cifra__k">En la flor ahora</p><p className="pn-cifra__v">{Math.min(lista.length, EN_FLOR)}</p></div>
          <div className="pn-cifra"><p className="pn-cifra__k">Con groserías</p><p className="pn-cifra__v">{sospechosas}</p>
            {sospechosas > 0 && <p className="pn-cifra__n">Aparecen marcadas abajo</p>}</div>
        </section>
      )}

      <section className="pn-marco pn-card">
        <label className="pn-buscar">
          <span>Buscar palabra</span>
          <input type="search" value={q} onChange={(e) => { setQ(e.target.value); setVer(120) }} placeholder="ej. amor" />
        </label>
        {!lista && !error && <p className="pn-vacio">Cargando palabras…</p>}
        {lista && !filtradas.length && <p className="pn-vacio">{q ? 'Ninguna palabra coincide.' : 'El jardín está vacío.'}</p>}
        <ul className="pn-palabras">
          {filtradas.slice(0, ver).map((p) => {
            const mala = esOfensivo(p.texto)
            return (
              <li key={p.id} className={mala ? 'is-mala' : ''}>
                <span className="pn-palabras__t">{p.texto}</span>
                <span className="pn-palabras__f">{fecha(p.creada)}</span>
                <button type="button" className="pn-palabras__x" onClick={() => borrar(p)} disabled={borrando === p.id} aria-label={`Borrar «${p.texto}»`}>
                  <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M3.5 3.5l9 9M12.5 3.5l-9 9" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" /></svg>
                </button>
              </li>
            )
          })}
        </ul>
        {filtradas.length > ver && (
          <button type="button" className="ik-btn pn-mas" onClick={() => setVer((v) => v + 200)}>Ver más ({filtradas.length - ver})</button>
        )}
      </section>
    </>
  )
}
