/** Panel → Asistente: el bot de WhatsApp e Instagram. Encenderlo, su horario, lo que sabe, las comandas que toma, quién espera a una persona y las conversaciones. */
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { errorSupabase, type Pedir } from './panel-api'

type Canal = 'whatsapp' | 'instagram'
type Conexion = { estado: string; conectado: boolean; visto: string }
type Ajustes = {
  activo: boolean; desde: number; hasta: number; conocimiento: string; whatsapp: boolean; instagram: boolean
  visto: string | null; estado: string | null; conexiones: Partial<Record<Canal, Conexion>> | null
}
type EstadoComanda = 'nueva' | 'pago_enviado' | 'confirmada' | 'entregada' | 'cancelada'
type Comanda = { id: number; codigo: string; creado: string; canal: Canal; cliente: string; usuario: string | null; estado: EstadoComanda; total: number; total_bs: number | null; resumen: string; nota: string }
type Atencion = { canal: Canal; cliente: string; usuario: string | null; atencion: string; motivo: string | null }
type Mensaje = { id: number; creado: string; canal: Canal; cliente: string; usuario: string | null; de: 'cliente' | 'bot' | 'humano'; texto: string }

const CANALES: { id: Canal; nombre: string }[] = [{ id: 'whatsapp', nombre: 'WhatsApp' }, { id: 'instagram', nombre: 'Instagram' }]
const reciente = (s?: string | null) => Boolean(s) && Date.now() - new Date(s as string).getTime() < 3 * 60000
// WhatsApp guarda el número como 58412…@s.whatsapp.net
const numeroWa = (cliente: string) => (cliente.endsWith('@s.whatsapp.net') ? cliente.split('@')[0] : '')

const ZONA = 'America/Caracas'
const hora12 = (h: number) => `${h % 12 || 12}:00 ${h < 12 ? 'a. m.' : 'p. m.'}`
const fecha = (s: string) =>
  new Date(s).toLocaleString('es-VE', { timeZone: ZONA, day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' })
const hace = (s: string) => {
  const min = Math.round((Date.now() - new Date(s).getTime()) / 60000)
  return min < 1 ? 'hace un momento' : min < 60 ? `hace ${min} min` : min < 1440 ? `hace ${Math.round(min / 60)} h` : fecha(s)
}
const ESTADOS: { id: EstadoComanda; nombre: string }[] = [
  { id: 'nueva', nombre: 'Nueva (sin pagar)' }, { id: 'pago_enviado', nombre: 'Pago por verificar' }, { id: 'confirmada', nombre: 'Confirmada' },
  { id: 'entregada', nombre: 'Entregada' }, { id: 'cancelada', nombre: 'Cancelada' },
]
const FALTA = 'El asistente aún no está instalado (o está desactualizado): en el servidor ejecuta scripts/bot-vps.sh.'
const AYUDA = `Una línea por respuesta. Formato: palabras: respuesta
girasoles, girasol: Esta semana los girasoles tienen 20% de descuento.
boda, bodas: Para bodas te damos cita por WhatsApp con el equipo.
Los domingos no hacemos delivery.`

export function PanelAsistente({ pedir }: { pedir: Pedir }) {
  const [aj, setAj] = useState<Ajustes | null>(null)
  const [form, setForm] = useState<Ajustes | null>(null)
  const [mensajes, setMensajes] = useState<Mensaje[] | null>(null)
  const [comandas, setComandas] = useState<Comanda[]>([])
  const [esperan, setEsperan] = useState<Atencion[]>([])
  const [verTodas, setVerTodas] = useState(false)
  const [abierta, setAbierta] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [toast, setToast] = useState('')

  const cargar = useCallback(async () => {
    setError('')
    const [ra, rm] = await Promise.all([
      pedir('/rest/v1/bot_ajustes?id=eq.1&select=activo,desde,hasta,conocimiento,whatsapp,instagram,visto,estado,conexiones'),
      pedir('/rest/v1/bot_mensajes?select=id,creado,canal,cliente,usuario,de,texto&order=creado.desc&limit=600'),
    ])
    // 404: no existen las tablas; 400: existen pero sin las columnas nuevas (falta volver a ejecutar bot-vps.sh)
    if ([404, 400].includes(ra.status) || [404, 400].includes(rm.status)) { setError(FALTA); setMensajes([]); return }
    if (!ra.ok) { setError(await errorSupabase(ra, 'bot_ajustes')); setMensajes([]); return }
    const a = (await ra.json())[0] as Ajustes | undefined
    if (!a) { setError(FALTA); setMensajes([]); return }
    setAj(a); setForm((f) => f ?? a)
    setMensajes(rm.ok ? await rm.json() : [])
    // comandas y quién espera a una persona (tablas nuevas: si faltan, el panel sigue funcionando)
    const [rc, rp] = await Promise.all([
      pedir('/rest/v1/bot_comandas?select=id,codigo,creado,canal,cliente,usuario,estado,total,total_bs,resumen,nota&order=creado.desc&limit=100'),
      pedir('/rest/v1/bot_conversaciones?atencion=not.is.null&select=canal,cliente,usuario,atencion,motivo&order=atencion.desc&limit=50'),
    ])
    if ([404, 400].includes(rc.status) || [404, 400].includes(rp.status)) setError(FALTA)
    setComandas(rc.ok ? await rc.json() : [])
    setEsperan(rp.ok ? await rp.json() : [])
  }, [pedir])
  useEffect(() => { cargar() }, [cargar])

  // conversaciones: la más reciente primero
  const conversaciones = useMemo(() => {
    const m = new Map<string, Mensaje[]>()
    for (const x of mensajes ?? []) { const k = `${x.canal}|${x.cliente}`; m.set(k, [...(m.get(k) ?? []), x]) }
    return [...m.entries()].map(([clave, lista]) => {
      const orden = [...lista].reverse()
      const { canal, cliente } = lista[0]
      return { clave, canal, cliente, lista: orden, ultimo: lista[0], usuario: lista.find((x) => x.usuario)?.usuario ?? null }
    })
  }, [mensajes])

  const guardar = async (e: FormEvent) => {
    e.preventDefault()
    if (!form) return
    setGuardando(true); setError('')
    const { activo, desde, hasta, conocimiento, whatsapp, instagram } = form
    const cambios = { activo, desde, hasta, conocimiento, whatsapp, instagram }
    const r = await pedir('/rest/v1/bot_ajustes?id=eq.1', { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(cambios) })
    setGuardando(false)
    if (!r.ok) return setError(await errorSupabase(r, 'bot_ajustes'))
    setAj((a) => (a ? { ...a, ...cambios } : a))
    setToast('Guardado: el bot lo usa en menos de un minuto'); setTimeout(() => setToast(''), 2600)
  }
  const borrar = async (canal: Canal, cliente: string) => {
    if (!window.confirm(`¿Borrar esta conversación del panel? En ${canal === 'whatsapp' ? 'WhatsApp' : 'Instagram'} sigue igual.`)) return
    const r = await pedir(`/rest/v1/bot_mensajes?canal=eq.${canal}&cliente=eq.${encodeURIComponent(cliente)}`, { method: 'DELETE' })
    if (!r.ok) return setError(await errorSupabase(r, 'bot_mensajes'))
    // y el punto en que iba (menú, pedido a medias): el bot empieza de cero con ese cliente
    await pedir(`/rest/v1/bot_conversaciones?canal=eq.${canal}&cliente=eq.${encodeURIComponent(cliente)}`, { method: 'DELETE' })
    setMensajes((l) => (l ?? []).filter((x) => !(x.canal === canal && x.cliente === cliente)))
    setEsperan((l) => l.filter((x) => !(x.canal === canal && x.cliente === cliente)))
  }
  const atendido = async (x: Atencion) => {
    const r = await pedir(`/rest/v1/bot_conversaciones?canal=eq.${x.canal}&cliente=eq.${encodeURIComponent(x.cliente)}`, {
      method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ atencion: null, motivo: null }),
    })
    if (!r.ok) return setError(await errorSupabase(r, 'bot_conversaciones'))
    setEsperan((l) => l.filter((y) => !(y.canal === x.canal && y.cliente === x.cliente)))
  }
  const cambiarComanda = async (c: Comanda, cambios: Partial<Pick<Comanda, 'estado' | 'nota'>>) => {
    const r = await pedir(`/rest/v1/bot_comandas?id=eq.${c.id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(cambios) })
    if (!r.ok) return setError(await errorSupabase(r, 'bot_comandas'))
    setComandas((l) => l.map((y) => (y.id === c.id ? { ...y, ...cambios } : y)))
    setToast('Comanda actualizada'); setTimeout(() => setToast(''), 2000)
  }
  const borrarComanda = async (c: Comanda) => {
    if (!window.confirm(`¿Borrar la comanda #${c.codigo}?`)) return
    const r = await pedir(`/rest/v1/bot_comandas?id=eq.${c.id}`, { method: 'DELETE' })
    if (!r.ok) return setError(await errorSupabase(r, 'bot_comandas'))
    setComandas((l) => l.filter((y) => y.id !== c.id))
  }

  const nucleo = reciente(aj?.visto)
  const cambiado = form && aj && (['activo', 'desde', 'hasta', 'conocimiento', 'whatsapp', 'instagram'] as const).some((k) => form[k] !== aj[k])
  const nombre = (c: { canal: Canal; cliente: string; usuario: string | null }) => {
    if (c.canal === 'instagram') return c.usuario ? `@${c.usuario}` : `Cliente …${c.cliente.slice(-4)}`
    const n = numeroWa(c.cliente)
    return c.usuario ? `${c.usuario}${n ? ` · +${n}` : ''}` : n ? `+${n}` : `Cliente …${c.cliente.slice(-6, -4)}`
  }
  const abrirChat = (c: { canal: Canal; cliente: string; usuario: string | null }) =>
    c.canal === 'instagram' ? (c.usuario ? `https://ig.me/m/${c.usuario}` : '') : numeroWa(c.cliente) ? `https://wa.me/${numeroWa(c.cliente)}` : ''
  const activas = comandas.filter((c) => c.estado === 'nueva' || c.estado === 'pago_enviado' || c.estado === 'confirmada')
  const visibles = verTodas ? comandas : activas

  return (
    <>
      <div className="pn-head">
        <h1>Asistente</h1>
        <div className="pn-filtros"><button type="button" onClick={cargar}>Actualizar</button></div>
      </div>
      <p className="pn-nota pn-nota--top">
        Atiende WhatsApp e Instagram en su horario como el chat de una floristería: saluda, muestra un menú numerado,
        envía el catálogo (con su tarjeta «Ver catálogo») y la foto y el precio de cada ramo, da delivery por zona,
        pagos y la tasa euro del BCV, y toma <b>comandas</b> paso a paso. Lo que no sabe se lo pasa a una persona: lo ves
        abajo en «Esperan a una persona» y llega al grupo de WhatsApp «Bot Registro Ikorart»,
        junto con cada comanda, cada pago por verificar y su avance. Si alguien del equipo contesta desde el
        teléfono, el bot deja de responder en esa conversación. En el grupo, a cualquier hora, el equipo puede
        preguntarle por ventas, visitas, inventario, finanzas y pedidos (escriban <b>bot</b> para ver la lista).
      </p>
      {error && <p className="pn-error pn-marco" role="alert">{error}</p>}
      {toast && <p className="pn-toast" role="status"><span>{toast}</span></p>}
      {!aj && !error && <p className="pn-vacio">Cargando…</p>}

      {aj && form && (
        <div className="pn-bot">
          <form className="pn-marco pn-bot__aj pn-editor__campos" onSubmit={guardar}>
            <p className={`pn-bot__estado${nucleo ? ' is-ok' : ''}`}>
              <b aria-hidden="true" /> {nucleo ? 'Bot encendido en el servidor' : aj.visto ? `Bot sin señal desde ${hace(aj.visto)}` : 'El bot aún no se ha conectado'}
              {aj.estado && <span>{aj.estado}</span>}
            </p>
            {CANALES.map(({ id, nombre: red }) => {
              const c = aj.conexiones?.[id]
              const ok = Boolean(nucleo && c?.conectado && reciente(c.visto))
              return (
                <p key={id} className={`pn-bot__estado pn-bot__red${ok ? ' is-ok' : ''}`}>
                  <b aria-hidden="true" /> {red}: {ok ? 'vinculado' : c && reciente(c.visto) ? 'sin conexión' : 'sin señal'}
                  <span>{c?.estado || `Para vincular, en el servidor: bash bot-vps.sh ${id}`}</span>
                </p>
              )
            })}
            <label className="pn-check"><input type="checkbox" checked={form.activo} onChange={(e) => setForm({ ...form, activo: e.target.checked })} /> Responder automáticamente</label>
            <div className="pn-bot__redes">
              {CANALES.map(({ id, nombre: red }) => (
                <label key={id} className="pn-check">
                  <input type="checkbox" checked={form[id]} disabled={!form.activo} onChange={(e) => setForm({ ...form, [id]: e.target.checked })} /> {red}
                </label>
              ))}
            </div>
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
            <p className="pn-nota">Hora de Venezuela. {form.desde === form.hasta ? 'Misma hora en los dos: responde todo el día.' : `Responde de ${hora12(form.desde)} a ${hora12(form.hasta)}. El resto del día WhatsApp sigue conectado y guarda los mensajes, sin responder ni marcarlos como leídos.`}</p>
            <label><span>Respuestas del equipo <i>(tienen prioridad sobre las de la web)</i></span>
              <textarea rows={7} maxLength={4000} value={form.conocimiento} placeholder={AYUDA}
                onChange={(e) => setForm({ ...form, conocimiento: e.target.value })} />
            </label>
            <p className="pn-nota">
              «palabras: respuesta»: si el cliente escribe alguna de esas palabras, el bot contesta eso. Una línea sin
              «:» es un aviso que se añade cuando el cliente pregunta por ese tema (ej. «delivery»).
            </p>
            <div className="pn-editor__acc">
              <button type="submit" className="ik-btn ik-btn--solid" disabled={guardando || !cambiado}>{guardando ? 'Guardando…' : 'Guardar'}</button>
            </div>
          </form>

          <section className="pn-bot__conv" aria-label="Comandas y conversaciones">
            {esperan.length > 0 && (
              <>
                <h2>Esperan a una persona <span className="pn-mono">({esperan.length})</span></h2>
                <ul className="pn-bot__lista pn-bot__bloque">
                  {esperan.map((x) => (
                    <li key={`${x.canal}|${x.cliente}`} className="pn-marco pn-bot__espera">
                      <p><strong><i className={`pn-bot__canal is-${x.canal}`}>{x.canal === 'whatsapp' ? 'WhatsApp' : 'Instagram'}</i> {nombre(x)}</strong> <time dateTime={x.atencion}>{hace(x.atencion)}</time></p>
                      {x.motivo && <p className="pn-bot__motivo">{x.motivo}</p>}
                      <div className="pn-resena__acc">
                        {abrirChat(x) && <a className="ik-btn" href={abrirChat(x)} target="_blank" rel="noopener noreferrer">Responder</a>}
                        <button type="button" className="pn-link" onClick={() => atendido(x)}>Ya lo atendí</button>
                      </div>
                    </li>
                  ))}
                </ul>
              </>
            )}

            <h2>Comandas <span className="pn-mono">({activas.length} activas)</span></h2>
            {!comandas.length && <p className="pn-vacio">Todavía no hay comandas. Cuando un cliente confirme un pedido con el bot, aparece aquí.</p>}
            {comandas.length > activas.length && (
              <p className="pn-nota"><button type="button" className="pn-link" onClick={() => setVerTodas(!verTodas)}>{verTodas ? 'Ver solo las activas' : `Ver también entregadas y canceladas (${comandas.length - activas.length})`}</button></p>
            )}
            <ul className="pn-bot__lista pn-bot__bloque">
              {visibles.map((c) => (
                <li key={c.id} className={`pn-marco pn-bot__comanda is-${c.estado}`}>
                  <p className="pn-bot__ccab">
                    <strong>#{c.codigo}</strong>
                    <span><i className={`pn-bot__canal is-${c.canal}`}>{c.canal === 'whatsapp' ? 'WhatsApp' : 'Instagram'}</i> {nombre(c)}</span>
                    <time dateTime={c.creado}>{hace(c.creado)}</time>
                  </p>
                  <p className="pn-bot__resumen">{c.resumen}</p>
                  <div className="pn-bot__cacc">
                    <label className="pn-bot__est"><span>Estado</span>
                      <select value={c.estado} onChange={(e) => cambiarComanda(c, { estado: e.target.value as EstadoComanda })}>
                        {ESTADOS.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
                      </select>
                    </label>
                    {abrirChat(c) && <a className="ik-btn" href={abrirChat(c)} target="_blank" rel="noopener noreferrer">Escribir al cliente</a>}
                    <button type="button" className="pn-link" onClick={() => borrarComanda(c)}>Borrar</button>
                  </div>
                  <label className="pn-bot__nota"><span>Nota del equipo</span>
                    <input defaultValue={c.nota} maxLength={1000} placeholder="ej. pagó Bs 42.600, ref. 1234"
                      onBlur={(e) => { if (e.target.value !== c.nota) cambiarComanda(c, { nota: e.target.value }) }} />
                  </label>
                </li>
              ))}
            </ul>

            <h2>Conversaciones <span className="pn-mono">({conversaciones.length})</span></h2>
            {mensajes && !conversaciones.length && <p className="pn-vacio">Todavía no hay mensajes.</p>}
            <ul className="pn-bot__lista">
              {conversaciones.map((c) => (
                <li key={c.clave} className="pn-marco pn-bot__c">
                  <button type="button" className="pn-bot__cab" aria-expanded={abierta === c.clave} onClick={() => setAbierta(abierta === c.clave ? null : c.clave)}>
                    <strong><i className={`pn-bot__canal is-${c.canal}`}>{c.canal === 'whatsapp' ? 'WhatsApp' : 'Instagram'}</i> {nombre(c)}</strong>
                    <span>{c.ultimo.texto}</span>
                    <time dateTime={c.ultimo.creado}>{hace(c.ultimo.creado)}</time>
                  </button>
                  {abierta === c.clave && (
                    <div className="pn-bot__hilo">
                      {c.lista.map((m) => (
                        <p key={m.id} className={`pn-bot__m is-${m.de}`}>
                          {m.texto}
                          <small>{m.de === 'cliente' ? 'Cliente' : m.de === 'bot' ? 'Bot' : 'Equipo'} · {fecha(m.creado)}</small>
                        </p>
                      ))}
                      <div className="pn-resena__acc">
                        {c.canal === 'instagram' && c.usuario && <a className="ik-btn" href={`https://ig.me/m/${c.usuario}`} target="_blank" rel="noopener noreferrer">Abrir en Instagram</a>}
                        {c.canal === 'whatsapp' && numeroWa(c.cliente) && <a className="ik-btn" href={`https://wa.me/${numeroWa(c.cliente)}`} target="_blank" rel="noopener noreferrer">Abrir en WhatsApp</a>}
                        <button type="button" className="pn-link" onClick={() => borrar(c.canal, c.cliente)}>Borrar del panel</button>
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
