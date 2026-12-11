/** Panel → Chat: conversaciones con los clientes que escriben desde «Mi cuenta». */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Pedir } from './panel-api'
import type { ClientePanel } from './PanelClientes'

type MensajePanel = { id: number; cliente_id: string; creado: string; de: 'cliente' | 'ikorart'; texto: string; leido: boolean }
type Cliente = Pick<ClientePanel, 'id' | 'nombre' | 'correo' | 'telefono'>

const hora = (s: string) =>
  new Date(s).toLocaleString('es-VE', { timeZone: 'America/Caracas', hour: 'numeric', minute: '2-digit' })
const cuando = (s: string) => {
  const d = new Date(s)
  const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Caracas' })
  const dia = d.toLocaleDateString('en-CA', { timeZone: 'America/Caracas' })
  return dia === hoy ? hora(s) : d.toLocaleDateString('es-VE', { timeZone: 'America/Caracas', day: '2-digit', month: 'short' })
}

export function PanelChat({ pedir, inicial, alLeer }: { pedir: Pedir; inicial: string | null; alLeer: () => void }) {
  const [clientes, setClientes] = useState<Cliente[]>([])
  const [mensajes, setMensajes] = useState<MensajePanel[] | null>(null)
  const [activo, setActivo] = useState<string | null>(inicial)
  const [texto, setTexto] = useState('')
  const [error, setError] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [q, setQ] = useState('')
  const lista = useRef<HTMLDivElement>(null)

  const cargar = useCallback(async () => {
    const [rc, rm] = await Promise.all([
      pedir('/rest/v1/clientes?select=id,nombre,correo,telefono&limit=5000'),
      pedir('/rest/v1/mensajes?select=*&order=creado.asc,id.asc&limit=10000'),
    ])
    if (!rc.ok || !rm.ok) {
      const r = rc.ok ? rm : rc
      setError(r.status === 404 ? 'Faltan las tablas de clientes: ejecuta supabase/clientes.sql en Supabase (SQL Editor).' : 'No se pudieron leer los mensajes.')
      setMensajes((m) => m ?? [])
      return
    }
    setError('')
    setClientes(await rc.json())
    setMensajes(await rm.json())
  }, [pedir])

  useEffect(() => {
    cargar()
    const t = window.setInterval(() => { if (!document.hidden) cargar() }, 7000)
    return () => window.clearInterval(t)
  }, [cargar])

  const conversaciones = useMemo(() => {
    const porCliente = new Map<string, MensajePanel[]>()
    for (const m of mensajes ?? []) {
      const l = porCliente.get(m.cliente_id) ?? []
      l.push(m)
      porCliente.set(m.cliente_id, l)
    }
    const t = q.trim().toLowerCase()
    return clientes
      .filter((c) => porCliente.has(c.id) || c.id === activo)
      .filter((c) => !t || c.nombre.toLowerCase().includes(t) || c.correo.includes(t))
      .map((c) => {
        const ms = porCliente.get(c.id) ?? []
        const ultimo = ms[ms.length - 1]
        return { c, ms, ultimo, sinLeer: ms.filter((m) => m.de === 'cliente' && !m.leido).length }
      })
      .sort((a, b) => (b.ultimo?.creado ?? '9').localeCompare(a.ultimo?.creado ?? '9'))
  }, [clientes, mensajes, activo, q])

  const actual = conversaciones.find((x) => x.c.id === activo) ?? null

  // al abrir una conversación, lo que escribió el cliente queda leído
  useEffect(() => {
    if (!actual || !actual.sinLeer) return
    pedir(`/rest/v1/mensajes?cliente_id=eq.${actual.c.id}&de=eq.cliente&leido=eq.false`, { method: 'PATCH', body: JSON.stringify({ leido: true }) })
      .then(() => alLeer()).catch(() => {})
    setMensajes((ms) => (ms ?? []).map((m) => (m.cliente_id === actual.c.id && m.de === 'cliente' ? { ...m, leido: true } : m)))
  }, [actual, pedir, alLeer])

  useEffect(() => {
    const el = lista.current
    if (el) el.scrollTop = el.scrollHeight
  }, [activo, actual?.ms.length])

  const enviar = async () => {
    const t = texto.trim()
    if (!t || !actual || enviando) return
    setEnviando(true)
    const r = await pedir('/rest/v1/mensajes', {
      method: 'POST', headers: { Prefer: 'return=representation' },
      body: JSON.stringify({ cliente_id: actual.c.id, de: 'ikorart', texto: t }),
    })
    setEnviando(false)
    if (!r.ok) { setError('No se pudo enviar. Revisa la sesión e intenta de nuevo.'); return }
    const nuevo: MensajePanel = (await r.json())[0]
    setMensajes((ms) => [...(ms ?? []), nuevo])
    setTexto('')
  }

  return (
    <>
      <div className="pn-head">
        <h1>Chat con clientes</h1>
      </div>
      <p className="pn-nota pn-nota--top">Los clientes escriben desde «Mi cuenta» en la página; lo que respondas aquí les aparece en su chat.</p>
      {error && <p className="pn-error pn-marco" role="alert">{error}</p>}
      <div className={`pn-chat pn-marco${actual ? ' is-abierto' : ''}`}>
        <aside className="pn-chat__lista" aria-label="Conversaciones">
          <label className="pn-chat__buscar">
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar cliente" aria-label="Buscar conversación" />
          </label>
          {!mensajes && <p className="pn-vacio">Cargando…</p>}
          {mensajes && !conversaciones.length && <p className="pn-vacio">Aún no hay mensajes. Cuando un cliente escriba, aparece aquí.</p>}
          <ul>
            {conversaciones.map(({ c, ultimo, sinLeer }) => (
              <li key={c.id}>
                <button type="button" className="pn-conv" aria-pressed={activo === c.id} onClick={() => setActivo(c.id)}>
                  <span className="pn-conv__n">{c.nombre}{sinLeer > 0 && <b className="pn-conv__b">{sinLeer}</b>}</span>
                  <span className="pn-conv__u">{ultimo ? `${ultimo.de === 'ikorart' ? 'Tú: ' : ''}${ultimo.texto}` : 'Sin mensajes: escribe el primero'}</span>
                  {ultimo && <span className="pn-conv__h">{cuando(ultimo.creado)}</span>}
                </button>
              </li>
            ))}
          </ul>
        </aside>

        <section className="pn-chat__hilo" aria-label={actual ? `Conversación con ${actual.c.nombre}` : 'Conversación'}>
          {!actual && <p className="pn-vacio pn-chat__nada">Elige una conversación.</p>}
          {actual && (
            <>
              <header className="pn-chat__h">
                <button type="button" className="pn-link pn-chat__volver" onClick={() => setActivo(null)}>← Volver</button>
                <span><strong>{actual.c.nombre}</strong><small>{actual.c.correo} · {actual.c.telefono}</small></span>
              </header>
              <div className="pn-chat__ms" ref={lista}>
                {actual.ms.map((m) => (
                  <div key={m.id} className={`ik-burbuja ik-burbuja--${m.de === 'ikorart' ? 'yo' : 'ik'}`}>
                    {m.texto}
                    <small>{cuando(m.creado)}{m.de === 'ikorart' && (m.leido ? ' · Leído' : ' · Enviado')}</small>
                  </div>
                ))}
              </div>
              <form className="ik-chat__f" onSubmit={(e) => { e.preventDefault(); enviar() }}>
                <textarea rows={1} value={texto} maxLength={1000} placeholder={`Responder a ${actual.c.nombre.split(' ')[0]}…`} aria-label="Respuesta"
                  onChange={(e) => setTexto(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); enviar() } }} />
                <button type="submit" className="ik-chat__enviar" disabled={!texto.trim() || enviando} aria-label="Enviar">
                  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M4 12 20 4l-6 16-2.5-6.5z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" /></svg>
                </button>
              </form>
            </>
          )}
        </section>
      </div>
    </>
  )
}
