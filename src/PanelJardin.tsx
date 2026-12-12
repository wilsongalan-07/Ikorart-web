/**
 * Panel → Jardín: la flor de la portada, que crece con el negocio. Cada pedido y cada cliente que escribe siembra
 * una palabra; al llegar a la meta la flor se completa y nace otra. Aquí se ven las palabras y las flores que
 * crecieron, se siembra a mano, se borra alguna y se cambian la meta y las flores por ramo.
 */
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { errorSupabase, type Pedir } from './panel-api'
import { esOfensivo } from './filtro'
import { EN_FLOR, type EstadoJardin } from './jardin'

type Semilla = { id: number; texto: string; creado: string; origen: 'pedido' | 'mensaje' | 'equipo' | 'web' }
const ORIGEN: Record<Semilla['origen'], string> = { pedido: 'Pedido', mensaje: 'Mensaje', equipo: 'Equipo', web: 'Web' }

const fecha = (s: string) =>
  new Date(s).toLocaleString('es-VE', { timeZone: 'America/Caracas', day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' })
const dia = (s: string) => new Date(s).toLocaleDateString('es-VE', { timeZone: 'America/Caracas', day: '2-digit', month: 'short', year: 'numeric' })
const FALTA = 'Falta instalar el negocio en el servidor: ejecuta  bash /opt/ikorart/scripts/negocio-vps.sh'
const JSONH = { 'Content-Type': 'application/json' }

export function PanelJardin({ pedir }: { pedir: Pedir }) {
  const [e, setE] = useState<EstadoJardin | null>(null)
  const [lista, setLista] = useState<Semilla[] | null>(null)
  const [error, setError] = useState('')
  const [aviso, setAviso] = useState('')
  const [q, setQ] = useState('')
  const [ver, setVer] = useState(150)
  const [nueva, setNueva] = useState('')
  const [meta, setMeta] = useState('')
  const [porRamo, setPorRamo] = useState('')
  const [ocupado, setOcupado] = useState<string | number | null>(null)

  const avisar = (t: string) => { setAviso(t); window.setTimeout(() => setAviso(''), 2600) }

  const cargar = useCallback(async () => {
    const r = await pedir('/rest/v1/rpc/jardin_estado', { method: 'POST', headers: JSONH, body: '{}' })
    if (!r.ok) { setError(r.status === 404 ? FALTA : await errorSupabase(r, 'semillas')); setLista([]); return }
    const est: EstadoJardin = await r.json()
    setE(est)
    setMeta(String(est.meta))
    setPorRamo(String(est.por_ramo))
    const s = await pedir(`/rest/v1/semillas?select=id,texto,creado,origen&flor=eq.${est.flor}&order=id.desc&limit=2000`)
    if (!s.ok) { setError(await errorSupabase(s, 'semillas')); setLista([]); return }
    setLista(await s.json())
    setError('')
  }, [pedir])
  useEffect(() => { cargar() }, [cargar])

  const sembrar = async (ev: FormEvent) => {
    ev.preventDefault()
    const t = nueva.replace(/\s+/g, ' ').trim().slice(0, 30)
    if (!t) return
    if (esOfensivo(t)) { setError('Esa palabra no florece aquí.'); return }
    setOcupado('sembrar')
    const r = await pedir('/rest/v1/rpc/jardin_sembrar', { method: 'POST', headers: JSONH, body: JSON.stringify({ texto: t }) })
    setOcupado(null)
    if (!r.ok) { setError(await errorSupabase(r, 'semillas')); return }
    setNueva('')
    avisar(`«${t}» sembrada.`)
    cargar()
  }

  const borrar = async (s: Semilla) => {
    setOcupado(s.id)
    const r = await pedir(`/rest/v1/semillas?id=eq.${s.id}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } })
    setOcupado(null)
    if (!r.ok) { setError(await errorSupabase(r, 'semillas')); return }
    setLista((l) => (l ?? []).filter((x) => x.id !== s.id))
    setE((x) => (x ? { ...x, semillas: Math.max(0, x.semillas - 1) } : x))
    avisar(`«${s.texto}» se quitó de la flor.`)
  }

  const guardarMeta = async (ev: FormEvent) => {
    ev.preventDefault()
    const m = Number(meta), p = Number(porRamo)
    if (!(m >= 10 && m <= 100000) || !(p >= 1 && p <= 1000)) { setError('La meta va de 10 a 100.000 palabras y el ramo de 1 a 1.000 flores.'); return }
    setOcupado('meta')
    const r = await pedir('/rest/v1/rpc/jardin_cambiar_meta', { method: 'POST', headers: JSONH, body: JSON.stringify({ nueva: m, por_ramo: p }) })
    setOcupado(null)
    if (!r.ok) { setError(await errorSupabase(r, 'semillas')); return }
    avisar('Meta guardada.')
    cargar()
  }

  const filtradas = useMemo(() => {
    const t = q.trim().toLowerCase()
    return (lista ?? []).filter((p) => !t || p.texto.toLowerCase().includes(t))
  }, [lista, q])
  const porOrigen = useMemo(() => {
    const c = { pedido: 0, mensaje: 0, equipo: 0, web: 0 }
    for (const s of lista ?? []) c[s.origen]++
    return c
  }, [lista])
  const pct = e ? Math.min(100, Math.round((e.semillas / Math.max(1, e.meta)) * 100)) : 0
  const cambiado = e && (meta !== String(e.meta) || porRamo !== String(e.por_ramo))

  return (
    <>
      <div className="pn-head"><h1>Jardín</h1></div>
      <p className="pn-nota pn-nota--top">
        La flor de la portada crece sola: cada pedido y cada cliente nuevo que escribe siembra una palabra. Al llegar a la
        meta se abre, pasa a «Flores que crecieron» y nace otra desde semilla. La portada muestra las {EN_FLOR} más recientes.
      </p>
      {error && <p className="pn-error pn-marco" role="alert">{error}</p>}
      <p className="pn-toast" role="status" aria-live="polite">{aviso && <span key={aviso}>{aviso}</span>}</p>

      {e && (
        <section className="pn-cifras pn-cifras--3">
          <div className="pn-cifra">
            <p className="pn-cifra__k">Flor nº {e.flor}</p>
            <p className="pn-cifra__v">{e.semillas.toLocaleString('es-VE')}<span className="jd-de"> / {e.meta}</span></p>
            <div className="jd-barra" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Avance de la flor"><span style={{ width: `${pct}%` }} /></div>
            <p className="pn-cifra__n">{pct} % · faltan {Math.max(0, e.meta - e.semillas)} palabras</p>
          </div>
          <div className="pn-cifra">
            <p className="pn-cifra__k">Flores que crecieron</p>
            <p className="pn-cifra__v">{e.crecidas.length}</p>
            <p className="pn-cifra__n">{Math.floor(e.crecidas.length / Math.max(1, e.por_ramo))} ramos completos · faltan {e.por_ramo - (e.crecidas.length % e.por_ramo)} para el siguiente</p>
          </div>
          <div className="pn-cifra">
            <p className="pn-cifra__k">De dónde vienen</p>
            <p className="pn-cifra__v">{porOrigen.pedido}<span className="jd-de"> pedidos</span></p>
            <p className="pn-cifra__n">{porOrigen.mensaje} mensajes · {porOrigen.equipo} del equipo</p>
          </div>
        </section>
      )}

      {e && (
        <div className="pn-grid2 jd-ajustes">
          <form className="pn-marco pn-card jd-form" onSubmit={sembrar}>
            <h2>Sembrar a mano</h2>
            <label className="ng-campo"><span>Palabra o frase corta</span>
              <input value={nueva} maxLength={30} onChange={(x) => setNueva(x.target.value)} placeholder="ej. gracias por elegirnos" />
            </label>
            <div><button type="submit" className="ik-btn ik-btn--solid" disabled={!nueva.trim() || ocupado === 'sembrar'}>
              {ocupado === 'sembrar' ? 'Sembrando…' : 'Sembrar'}
            </button></div>
          </form>
          <form className="pn-marco pn-card jd-form" onSubmit={guardarMeta}>
            <h2>Meta</h2>
            <div className="jd-dos">
              <label className="ng-campo"><span>Palabras por flor</span>
                <input type="number" inputMode="numeric" min={10} max={100000} value={meta} onChange={(x) => setMeta(x.target.value)} />
              </label>
              <label className="ng-campo"><span>Flores por ramo</span>
                <input type="number" inputMode="numeric" min={1} max={1000} value={porRamo} onChange={(x) => setPorRamo(x.target.value)} />
              </label>
            </div>
            <div><button type="submit" className="ik-btn" disabled={ocupado === 'meta' || !cambiado}>
              {ocupado === 'meta' ? 'Guardando…' : 'Guardar'}
            </button></div>
            <p className="pn-nota">Si bajas la meta por debajo de las palabras que ya tiene, la flor se completa al guardar.</p>
          </form>
        </div>
      )}

      {e && e.crecidas.length > 0 && (
        <section className="pn-marco pn-card">
          <h2>Flores que crecieron</h2>
          <div className="ng-tabla ng-tabla--suave">
            <table>
              <thead><tr><th>Flor</th><th>Ramo</th><th>Empezó</th><th>Se abrió</th><th className="ng-num">Palabras</th></tr></thead>
              <tbody>
                {e.crecidas.slice().reverse().map((f) => (
                  <tr key={f.n}><td>Nº {f.n}</td><td>Nº {Math.ceil(f.n / Math.max(1, e.por_ramo))}</td><td>{dia(f.desde)}</td><td>{dia(f.hasta)}</td><td className="ng-num">{f.semillas}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className="pn-marco pn-card">
        <h2>Palabras de la flor nº {e?.flor ?? '…'}</h2>
        <label className="pn-buscar">
          <span>Buscar palabra</span>
          <input type="search" value={q} onChange={(x) => { setQ(x.target.value); setVer(150) }} placeholder="ej. Granate" />
        </label>
        {!lista && !error && <p className="pn-vacio">Cargando palabras…</p>}
        {lista && !filtradas.length && <p className="pn-vacio">{q ? 'Ninguna palabra coincide.' : 'Todavía es una semilla: la primera venta o el primer mensaje le dará su primera palabra.'}</p>}
        <ul className="pn-palabras">
          {filtradas.slice(0, ver).map((p) => (
            <li key={p.id} className={esOfensivo(p.texto) ? 'is-mala' : ''}>
              <span className="pn-palabras__t">{p.texto}</span>
              <span className="pn-palabras__f">{ORIGEN[p.origen]} · {fecha(p.creado)}</span>
              <button type="button" className="pn-palabras__x" onClick={() => borrar(p)} disabled={ocupado === p.id} aria-label={`Borrar «${p.texto}»`}>
                <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M3.5 3.5l9 9M12.5 3.5l-9 9" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" /></svg>
              </button>
            </li>
          ))}
        </ul>
        {filtradas.length > ver && (
          <button type="button" className="ik-btn pn-mas" onClick={() => setVer((v) => v + 200)}>Ver más ({filtradas.length - ver})</button>
        )}
      </section>
    </>
  )
}
