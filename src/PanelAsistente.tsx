/** Panel → Asistente: el bot nocturno de Instagram. Encenderlo, su horario, lo que sabe y las conversaciones. */
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { errorSupabase, type Pedir } from './panel-api'

type Ajustes = { activo: boolean; desde: number; hasta: number; conocimiento: string; visto: string | null; estado: string | null }
type Mensaje = { id: number; creado: string; cliente: string; usuario: string | null; de: 'cliente' | 'bot' | 'humano'; texto: string }

const ZONA = 'America/Caracas'
const hora12 = (h: number) => `${h % 12 || 12}:00 ${h < 12 ? 'a. m.' : 'p. m.'}`
const fecha = (s: string) =>
  new Date(s).toLocaleString('es-VE', { timeZone: ZONA, day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' })
const hace = (s: string) => {
  const min = Math.round((Date.now() - new Date(s).getTime()) / 60000)
  return min < 1 ? 'hace un momento' : min < 60 ? `hace ${min} min` : min < 1440 ? `hace ${Math.round(min / 60)} h` : fecha(s)
}
const FALTA = 'El asistente aún no está instalado: en el servidor ejecuta scripts/bot-vps.sh.'
const AYUDA = `Ejemplos:
- Los domingos no hacemos delivery.
- Esta semana hay girasoles con 20% de descuento.
- Para bodas, piden cita por WhatsApp.`

export function PanelAsistente({ pedir }: { pedir: Pedir }) {
  const [aj, setAj] = useState<Ajustes | null>(null)
  const [form, setForm] = useState<Ajustes | null>(null)
  const [mensajes, setMensajes] = useState<Mensaje[] | null>(null)
  const [abierta, setAbierta] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [toast, setToast] = useState('')

  const cargar = useCallback(async () => {
    setError('')
    const [ra, rm] = await Promise.all([
      pedir('/rest/v1/bot_ajustes?id=eq.1&select=activo,desde,hasta,conocimiento,visto,estado'),
      pedir('/rest/v1/bot_mensajes?select=id,creado,cliente,usuario,de,texto&order=creado.desc&limit=600'),
    ])
    if (ra.status === 404 || rm.status === 404) { setError(FALTA); setMensajes([]); return }
    if (!ra.ok) { setError(await errorSupabase(ra, 'bot_ajustes')); setMensajes([]); return }
    const a = (await ra.json())[0] as Ajustes | undefined
    if (!a) { setError(FALTA); setMensajes([]); return }
    setAj(a); setForm((f) => f ?? a)
    setMensajes(rm.ok ? await rm.json() : [])
  }, [pedir])
  useEffect(() => { cargar() }, [cargar])

  // conversaciones: la más reciente primero
  const conversaciones = useMemo(() => {
    const m = new Map<string, Mensaje[]>()
    for (const x of mensajes ?? []) m.set(x.cliente, [...(m.get(x.cliente) ?? []), x])
    return [...m.entries()].map(([cliente, lista]) => {
      const orden = [...lista].reverse()
      return { cliente, lista: orden, ultimo: lista[0], usuario: lista.find((x) => x.usuario)?.usuario ?? null }
    })
  }, [mensajes])

  const guardar = async (e: FormEvent) => {
    e.preventDefault()
    if (!form) return
    setGuardando(true); setError('')
    const { activo, desde, hasta, conocimiento } = form
    const r = await pedir('/rest/v1/bot_ajustes?id=eq.1', { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ activo, desde, hasta, conocimiento }) })
    setGuardando(false)
    if (!r.ok) return setError(await errorSupabase(r, 'bot_ajustes'))
    setAj((a) => (a ? { ...a, activo, desde, hasta, conocimiento } : a))
    setToast('Guardado: el bot lo usa en menos de un minuto'); setTimeout(() => setToast(''), 2600)
  }
  const borrar = async (cliente: string) => {
    if (!window.confirm('¿Borrar esta conversación del panel? En Instagram sigue igual.')) return
    const r = await pedir(`/rest/v1/bot_mensajes?cliente=eq.${encodeURIComponent(cliente)}`, { method: 'DELETE' })
    if (!r.ok) return setError(await errorSupabase(r, 'bot_mensajes'))
    setMensajes((l) => (l ?? []).filter((x) => x.cliente !== cliente))
  }

  const conectado = aj?.visto && Date.now() - new Date(aj.visto).getTime() < 3 * 60000
  const cambiado = form && aj && (form.activo !== aj.activo || form.desde !== aj.desde || form.hasta !== aj.hasta || form.conocimiento !== aj.conocimiento)

  return (
    <>
      <div className="pn-head">
        <h1>Asistente</h1>
        <div className="pn-filtros"><button type="button" onClick={cargar}>Actualizar</button></div>
      </div>
      <p className="pn-nota pn-nota--top">
        Responde los mensajes de Instagram solo en su horario, con la información de la web (catálogo, precios,
        delivery, pagos y preguntas) y lo que escribas abajo. Si alguien del equipo contesta desde Instagram,
        el bot deja de responder en esa conversación.
      </p>
      {error && <p className="pn-error pn-marco" role="alert">{error}</p>}
      {toast && <p className="pn-toast" role="status"><span>{toast}</span></p>}
      {!aj && !error && <p className="pn-vacio">Cargando…</p>}

      {aj && form && (
        <div className="pn-bot">
          <form className="pn-marco pn-bot__aj pn-editor__campos" onSubmit={guardar}>
            <p className={`pn-bot__estado${conectado ? ' is-ok' : ''}`}>
              <b aria-hidden="true" /> {conectado ? 'Bot conectado' : aj.visto ? `Bot sin señal desde ${hace(aj.visto)}` : 'El bot aún no se ha conectado'}
              {aj.estado && <span>{aj.estado}</span>}
            </p>
            <label className="pn-check"><input type="checkbox" checked={form.activo} onChange={(e) => setForm({ ...form, activo: e.target.checked })} /> Responder automáticamente</label>
            <div className="pn-editor__dos">
              <label><span>Desde</span>
                <select value={form.desde} onChange={(e) => setForm({ ...form, desde: Number(e.target.value) })}>
                  {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{hora12(h)}</option>)}
                </select>
              </label>
              <label><span>Hasta</span>
                <select value={form.hasta} onChange={(e) => setForm({ ...form, hasta: Number(e.target.value) })}>
                  {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{hora12(h)}</option>)}
                </select>
              </label>
            </div>
            <p className="pn-nota">Hora de Venezuela. {form.desde === form.hasta ? 'Misma hora en los dos: responde todo el día.' : `Responde de ${hora12(form.desde)} a ${hora12(form.hasta)}`}</p>
            <label><span>Lo que el bot debe saber <i>(además de la web; tiene prioridad)</i></span>
              <textarea rows={7} maxLength={4000} value={form.conocimiento} placeholder={AYUDA}
                onChange={(e) => setForm({ ...form, conocimiento: e.target.value })} />
            </label>
            <div className="pn-editor__acc">
              <button type="submit" className="ik-btn ik-btn--solid" disabled={guardando || !cambiado}>{guardando ? 'Guardando…' : 'Guardar'}</button>
            </div>
          </form>

          <section className="pn-bot__conv" aria-label="Conversaciones">
            <h2>Conversaciones <span className="pn-mono">({conversaciones.length})</span></h2>
            {mensajes && !conversaciones.length && <p className="pn-vacio">Todavía no hay mensajes.</p>}
            <ul className="pn-bot__lista">
              {conversaciones.map((c) => (
                <li key={c.cliente} className="pn-marco pn-bot__c">
                  <button type="button" className="pn-bot__cab" aria-expanded={abierta === c.cliente} onClick={() => setAbierta(abierta === c.cliente ? null : c.cliente)}>
                    <strong>{c.usuario ? `@${c.usuario}` : `Cliente …${c.cliente.slice(-4)}`}</strong>
                    <span>{c.ultimo.texto}</span>
                    <time dateTime={c.ultimo.creado}>{hace(c.ultimo.creado)}</time>
                  </button>
                  {abierta === c.cliente && (
                    <div className="pn-bot__hilo">
                      {c.lista.map((m) => (
                        <p key={m.id} className={`pn-bot__m is-${m.de}`}>
                          {m.texto}
                          <small>{m.de === 'cliente' ? 'Cliente' : m.de === 'bot' ? 'Bot' : 'Equipo'} · {fecha(m.creado)}</small>
                        </p>
                      ))}
                      <div className="pn-resena__acc">
                        {c.usuario && <a className="ik-btn" href={`https://ig.me/m/${c.usuario}`} target="_blank" rel="noopener noreferrer">Abrir en Instagram</a>}
                        <button type="button" className="pn-link" onClick={() => borrar(c.cliente)}>Borrar del panel</button>
                      </div>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}
    </>
  )
}
