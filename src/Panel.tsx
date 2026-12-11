/**
 * Panel ejecutivo de Ikorart (privado). No está enlazado desde la página y no se indexa.
 * Inicia sesión con el usuario administrador de Supabase (Authentication → Users) y lee la
 * tabla `visitas`, que solo ese usuario puede consultar (ver supabase/metricas.sql).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { precio } from './ikorart.config'
import { API, NO_ADMIN, TZ, base, crearPedir, esAdmin, guardarSesion, leerSesion, pedirToken, type Sesion } from './panel-api'
import { PanelCatalogo } from './PanelCatalogo'
import { PanelResenas } from './PanelResenas'
import { PanelJardin } from './PanelJardin'
import { PanelClientes } from './PanelClientes'
import { PanelChat } from './PanelChat'
import { EXCLUIR_KEY } from './metricas'
import logoCrema from './assets/logo-crema.png'

type Fila = {
  id: number
  creada: string
  visitante: string
  sesion: string
  pagina: string
  evento: string
  dato: Record<string, unknown> | null
  origen: string | null
  dispositivo: string | null
  navegador: string | null
  sistema: string | null
  idioma: string | null
  zona_horaria: string | null
  pantalla: string | null
  ip: string | null
  pais: string | null
}
/* ------------------------------------------------------------------ datos */
async function leerVisitas(token: string, desde: Date): Promise<Fila[]> {
  const todas: Fila[] = []
  const paso = 1000
  for (let i = 0; i < 200; i++) {
    const r = await fetch(
      `${API}/rest/v1/visitas?select=*&creada=gte.${encodeURIComponent(desde.toISOString())}&order=creada.desc,id.desc`,
      { headers: { ...base, Authorization: `Bearer ${token}`, Range: `${i * paso}-${(i + 1) * paso - 1}`, 'Range-Unit': 'items' } },
    )
    if (r.status === 404 || r.status === 400) {
      const j = await r.json().catch(() => ({}))
      throw new Error(/visitas/.test(JSON.stringify(j)) ? 'La tabla de métricas aún no existe: ejecuta supabase/metricas.sql en Supabase.' : 'No se pudieron leer las métricas.')
    }
    if (r.status === 401) throw new Error('sesion')
    if (!r.ok && r.status !== 206) throw new Error('No se pudieron leer las métricas.')
    const lote: Fila[] = await r.json()
    todas.push(...lote)
    if (lote.length < paso) break
  }
  return todas
}

/* --------------------------------------------------------------- utilidades */
const fmtNum = (n: number) => n.toLocaleString('es-VE')
const fmtPct = (n: number) => `${(n * 100).toLocaleString('es-VE', { maximumFractionDigits: 1 })} %`
const diaISO = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: TZ })
const fmtDia = (iso: string) => {
  const [, m, d] = iso.split('-')
  return `${d}/${m}`
}
const fmtHora = (s: string) =>
  new Date(s).toLocaleString('es-VE', { timeZone: TZ, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

function contar<T>(lista: T[], clave: (x: T) => string | null | undefined) {
  const m = new Map<string, number>()
  for (const x of lista) {
    const k = clave(x)
    if (!k) continue
    m.set(k, (m.get(k) ?? 0) + 1)
  }
  return [...m.entries()].sort((a, b) => b[1] - a[1])
}
const unicos = (lista: Fila[], k: 'visitante' | 'sesion') => new Set(lista.map((f) => f[k])).size
const txt = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '')

const PAGS: Record<string, string> = { inicio: 'Inicio', catalogo: 'Catálogo', pagos: 'Pagos', cuidados: 'Cuidados', resenas: 'Reseñas', preguntas: 'Preguntas', cuenta: 'Mi cuenta' }
const nombrePagina = (p: string) => PAGS[p] ?? p
const NOMBRES: Record<string, string> = {
  vista: 'Visita', catalogo: 'Ir al catálogo', ramo: 'Abrió un ramo', whatsapp: 'Clic a WhatsApp',
  pedido: 'Pedido enviado', siembra: 'Sembró una palabra', instagram: 'Clic a Instagram',
  compartir: 'Compartió un ramo', resena: 'Dejó una reseña',
}
function detalle(f: Fila) {
  const d = f.dato ?? {}
  const partes = [txt(d.ramo), d.total != null ? precio(Number(d.total)) : '', txt(d.metodo),
    d.entrega ? `${d.entrega}${d.zona ? ` · ${d.zona}` : ''}` : '', d.tarjeta ? 'con tarjeta' : '', d.estrellas ? `${d.estrellas} estrellas` : '', txt(d.desde) && `desde ${txt(d.desde)}`]
  return partes.filter(Boolean).join(' · ')
}

/* ---------------------------------------------------------------- gráficas */
/** Visitas por día: una línea (una sola serie, sin leyenda) con cruz y globo al pasar el cursor. */
function LineaDias({ puntos }: { puntos: { dia: string; v: number }[] }) {
  const [hover, setHover] = useState<number | null>(null)
  const svg = useRef<SVGSVGElement>(null)
  const W = 720, H = 220, L = 36, R = 16, T = 16, B = 28
  const max = Math.max(4, ...puntos.map((p) => p.v))
  const paso = max <= 10 ? Math.ceil(max / 4) : Math.ceil(max / 4 / 5) * 5
  const top = paso * 4
  const x = (i: number) => L + (puntos.length <= 1 ? 0 : (i * (W - L - R)) / (puntos.length - 1))
  const y = (v: number) => T + (H - T - B) * (1 - v / top)
  const d = puntos.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join('')
  const area = puntos.length ? `${d}L${x(puntos.length - 1)},${y(0)}L${x(0)},${y(0)}Z` : ''
  const cadaEtiqueta = Math.max(1, Math.ceil(puntos.length / 8))
  const ultimo = puntos.length - 1

  const mover = (e: React.PointerEvent) => {
    const r = svg.current?.getBoundingClientRect()
    if (!r || !puntos.length) return
    const px = ((e.clientX - r.left) / r.width) * W
    const i = Math.round(((px - L) / (W - L - R)) * (puntos.length - 1))
    setHover(Math.min(ultimo, Math.max(0, i)))
  }
  const h = hover != null ? puntos[hover] : null

  return (
    <div className="pn-chart">
      <svg ref={svg} viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Visitas por día" onPointerMove={mover} onPointerLeave={() => setHover(null)}>
        {[0, 1, 2, 3, 4].map((k) => (
          <g key={k}>
            <line x1={L} x2={W - R} y1={y(k * paso)} y2={y(k * paso)} className="pn-grid" />
            <text x={L - 8} y={y(k * paso) + 4} className="pn-tick" textAnchor="end">{fmtNum(k * paso)}</text>
          </g>
        ))}
        {puntos.map((p, i) => ((i % cadaEtiqueta === 0 && ultimo - i >= cadaEtiqueta * 0.6) || i === ultimo) && (
          <text key={p.dia} x={x(i)} y={H - 8} className="pn-tick" textAnchor={i === 0 ? 'start' : i === ultimo ? 'end' : 'middle'}>{fmtDia(p.dia)}</text>
        ))}
        <path d={area} className="pn-area" />
        <path d={d} className="pn-line" />
        {ultimo >= 0 && (
          <>
            <circle cx={x(ultimo)} cy={y(puntos[ultimo].v)} r={4} className="pn-dot" />
            <text x={x(ultimo) - 8} y={y(puntos[ultimo].v) - 10} className="pn-endlabel" textAnchor="end">{fmtNum(puntos[ultimo].v)}</text>
          </>
        )}
        {h && hover != null && (
          <g>
            <line x1={x(hover)} x2={x(hover)} y1={T} y2={y(0)} className="pn-cross" />
            <circle cx={x(hover)} cy={y(h.v)} r={5} className="pn-dot" />
          </g>
        )}
      </svg>
      {h && hover != null && (
        <div className="pn-tip" style={{ left: `${(x(hover) / W) * 100}%`, top: `${(y(h.v) / H) * 100}%` }}>
          <strong>{fmtNum(h.v)}</strong> visitas · {fmtDia(h.dia)}
        </div>
      )}
    </div>
  )
}

/** Barras horizontales (una serie): valor en la punta, globo con la proporción al pasar el cursor. */
function Barras({ datos, total, vacio = 'Sin datos todavía.' }: { datos: [string, number][]; total?: number; vacio?: string }) {
  if (!datos.length) return <p className="pn-vacio">{vacio}</p>
  const max = Math.max(...datos.map((d) => d[1]))
  const suma = total ?? datos.reduce((a, d) => a + d[1], 0)
  return (
    <ul className="pn-bars">
      {datos.slice(0, 8).map(([k, v]) => (
        <li key={k} tabIndex={0}>
          <span className="pn-bars__k" title={k}>{k}</span>
          <span className="pn-bars__track">
            <span className="pn-bars__bar" style={{ width: `${Math.max(2, (v / max) * 100)}%` }} />
            <span className="pn-bars__v">{fmtNum(v)}</span>
          </span>
          <span className="pn-bars__tip">{k}: {fmtNum(v)} · {fmtPct(v / (suma || 1))}</span>
        </li>
      ))}
    </ul>
  )
}

function Cifra({ k, v, nota }: { k: string; v: string; nota?: string }) {
  return (
    <div className="pn-cifra">
      <p className="pn-cifra__k">{k}</p>
      <p className="pn-cifra__v">{v}</p>
      {nota && <p className="pn-cifra__n">{nota}</p>}
    </div>
  )
}

/* ------------------------------------------------------------------ vistas */
function Entrar({ onOk, aviso = '' }: { onOk: (s: Sesion) => void; aviso?: string }) {
  const [email, setEmail] = useState('')
  const [clave, setClave] = useState('')
  const [error, setError] = useState(aviso)
  const [cargando, setCargando] = useState(false)
  const entrar = async (e: FormEvent) => {
    e.preventDefault()
    setCargando(true)
    setError('')
    try {
      const s = await pedirToken({ email: email.trim(), password: clave }, 'password')
      // solo el administrador pasa: una cuenta de cliente se cierra al momento
      if (!(await esAdmin(s.access_token))) {
        fetch(`${API}/auth/v1/logout`, { method: 'POST', headers: { ...base, Authorization: `Bearer ${s.access_token}` } }).catch(() => {})
        throw new Error(NO_ADMIN)
      }
      onOk(s)
    } catch (err) {
      setError(/Invalid login/i.test(String(err)) ? 'Correo o contraseña incorrectos.' : String((err as Error).message || err))
    } finally {
      setCargando(false)
    }
  }
  return (
    <main className="pn-login">
      <form className="pn-marco pn-login__f" onSubmit={entrar}>
        <img src={logoCrema} alt="Ikorart — Estudio Floral" width={1200} height={379} />
        <h1>Panel ejecutivo</h1>
        <p>Acceso solo para el equipo de Ikorart.</p>
        <label><span>Correo</span><input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
        <label><span>Contraseña</span><input type="password" autoComplete="current-password" value={clave} onChange={(e) => setClave(e.target.value)} required /></label>
        {error && <p className="pn-error" role="alert">{error}</p>}
        <button className="ik-btn ik-btn--solid ik-btn--wide" disabled={cargando}>{cargando ? 'Entrando…' : 'Entrar'}</button>
      </form>
    </main>
  )
}

const PERIODOS = [
  { id: 'hoy', nombre: 'Hoy', dias: 0 },
  { id: '7', nombre: '7 días', dias: 6 },
  { id: '30', nombre: '30 días', dias: 29 },
  { id: '90', nombre: '90 días', dias: 89 },
] as const

function Tablero({ sesion, onSalir, renovar }: { sesion: Sesion; onSalir: () => void; renovar: () => Promise<Sesion | null> }) {
  const [periodo, setPeriodo] = useState<(typeof PERIODOS)[number]['id']>('30')
  const [filas, setFilas] = useState<Fila[] | null>(null)
  const [error, setError] = useState('')
  const [act, setAct] = useState(0)
  const [verFilas, setVerFilas] = useState(40)
  const dias = PERIODOS.find((p) => p.id === periodo)!.dias
  const [pestana, setPestana] = useState<'metricas' | 'catalogo' | 'resenas' | 'jardin' | 'clientes' | 'chat'>(() => {
    const h = location.hash.slice(1)
    return h === 'catalogo' || h === 'resenas' || h === 'jardin' || h === 'clientes' || h === 'chat' ? h : 'metricas'
  })
  const [chatCon, setChatCon] = useState<string | null>(null)
  const [sinLeer, setSinLeer] = useState(0)
  const irA = (p: typeof pestana) => { setPestana(p); history.replaceState(null, '', p === 'metricas' ? location.pathname : `#${p}`) }
  const pedir = useMemo(() => crearPedir(sesion, renovar, onSalir), [sesion, renovar, onSalir])

  // mensajes de clientes sin leer: el número aparece en la pestaña Chat
  const contarSinLeer = useCallback(async () => {
    const r = await pedir('/rest/v1/mensajes?select=id&de=eq.cliente&leido=eq.false', { headers: { Prefer: 'count=exact', Range: '0-0' } }).catch(() => null)
    const total = Number(r?.headers.get('content-range')?.split('/')[1])
    if (r && (r.ok || r.status === 206) && Number.isFinite(total)) setSinLeer(total)
  }, [pedir])
  useEffect(() => {
    contarSinLeer()
    const t = window.setInterval(() => { if (!document.hidden) contarSinLeer() }, 30000)
    return () => window.clearInterval(t)
  }, [contarSinLeer])

  useEffect(() => {
    let vivo = true
    const desde = new Date()
    desde.setHours(0, 0, 0, 0)
    desde.setDate(desde.getDate() - dias)
    setError('')
    setFilas(null)
    const cargar = async (s: Sesion, reintento: boolean): Promise<void> => {
      try {
        const f = await leerVisitas(s.access_token, desde)
        if (vivo) setFilas(f)
      } catch (e) {
        if ((e as Error).message === 'sesion' && reintento) {
          const n = await renovar()
          if (n) return cargar(n, false)
          if (vivo) onSalir()
          return
        }
        if (vivo) setError((e as Error).message === 'sesion' ? 'La sesión expiró.' : (e as Error).message)
      }
    }
    cargar(sesion, true)
    return () => { vivo = false }
  }, [dias, act, sesion, renovar, onSalir])

  const m = useMemo(() => {
    const f = filas ?? []
    const vistas = f.filter((x) => x.evento === 'vista')
    const pedidos = f.filter((x) => x.evento === 'pedido')
    const sesiones = unicos(f, 'sesion')
    const sesPedido = new Set(pedidos.map((x) => x.sesion)).size
    const hoy = new Date()
    const serie: { dia: string; v: number }[] = []
    const porDia = new Map(contar(vistas, (x) => diaISO(new Date(x.creada))))
    for (let i = dias; i >= 0; i--) {
      const d = new Date(hoy)
      d.setDate(d.getDate() - i)
      const k = diaISO(d)
      serie.push({ dia: k, v: porDia.get(k) ?? 0 })
    }
    const vistasPorSesion = new Map<string, Fila>()
    for (const v of [...vistas].reverse()) if (!vistasPorSesion.has(v.sesion)) vistasPorSesion.set(v.sesion, v)
    const primeras = [...vistasPorSesion.values()]
    const ventas = pedidos.reduce((a, x) => a + (Number(x.dato?.total) || 0), 0)
    return {
      vistas: vistas.length,
      visitantes: unicos(f, 'visitante'),
      sesiones,
      ramos: f.filter((x) => x.evento === 'ramo').length,
      whatsapp: f.filter((x) => x.evento === 'whatsapp').length,
      pedidos: pedidos.length,
      ventas,
      conversion: sesiones ? sesPedido / sesiones : 0,
      serie,
      ramosVistos: contar(f.filter((x) => x.evento === 'ramo'), (x) => txt(x.dato?.ramo)),
      ramosPedidos: contar(pedidos, (x) => txt(x.dato?.ramo) || null),
      origen: contar(primeras, (x) => x.origen),
      dispositivo: contar(primeras, (x) => x.dispositivo),
      navegador: contar(primeras, (x) => x.navegador),
      sistema: contar(primeras, (x) => x.sistema),
      pais: contar(primeras, (x) => x.pais || x.zona_horaria),
      entrega: contar(pedidos, (x) => (x.dato?.entrega === 'delivery' ? `Delivery${x.dato?.zona ? ` · ${txt(x.dato.zona)}` : ''}` : x.dato?.entrega ? 'Pick-up' : null)),
      metodo: contar(pedidos, (x) => txt(x.dato?.metodo) || (x.dato?.desde === 'ficha' ? 'Desde la ficha (sin método)' : null)),
      ips: contar(f, (x) => x.ip),
      paginas: contar(vistas, (x) => nombrePagina(x.pagina)),
      siembras: f.filter((x) => x.evento === 'siembra').length,
    }
  }, [filas, dias])

  const csv = () => {
    if (!filas) return
    const cols: (keyof Fila)[] = ['creada', 'evento', 'pagina', 'visitante', 'sesion', 'origen', 'dispositivo', 'navegador', 'sistema', 'idioma', 'zona_horaria', 'pantalla', 'ip', 'pais', 'dato']
    const esc = (v: unknown) => `"${(v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v)).replace(/"/g, '""')}"`
    const out = [cols.join(','), ...filas.map((f) => cols.map((c) => esc(f[c])).join(','))].join('\n')
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob(['﻿' + out], { type: 'text/csv;charset=utf-8' }))
    a.download = `ikorart-metricas-${diaISO(new Date())}.csv`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 2000)
  }

  return (
    <div className="pn">
      <header className="pn-top">
        <img src={logoCrema} alt="Ikorart — Estudio Floral" width={1200} height={379} />
        <nav className="pn-tabs" aria-label="Secciones del panel">
          {([['metricas', 'Métricas'], ['clientes', 'Clientes'], ['chat', 'Chat'], ['catalogo', 'Catálogo'], ['resenas', 'Reseñas'], ['jardin', 'Jardín']] as const).map(([id, n]) => (
            <button key={id} type="button" aria-pressed={pestana === id} onClick={() => irA(id)}>
              {n}{id === 'chat' && sinLeer > 0 && <span className="pn-tabs__b" aria-label={`${sinLeer} sin leer`}>{sinLeer}</span>}
            </button>
          ))}
        </nav>
        <div className="pn-top__r">
          <span className="pn-top__u">{sesion.email}</span>
          <button type="button" className="ik-btn" onClick={onSalir}>Salir</button>
        </div>
      </header>

      {pestana === 'catalogo' && <main className="pn-main pn-cambio"><PanelCatalogo pedir={pedir} /></main>}
      {pestana === 'resenas' && <main className="pn-main pn-cambio"><PanelResenas pedir={pedir} /></main>}
      {pestana === 'jardin' && <main className="pn-main pn-cambio"><PanelJardin pedir={pedir} /></main>}
      {pestana === 'clientes' && <main className="pn-main pn-cambio"><PanelClientes pedir={pedir} abrirChat={(id) => { setChatCon(id); irA('chat') }} /></main>}
      {pestana === 'chat' && <main className="pn-main pn-cambio"><PanelChat pedir={pedir} inicial={chatCon} alLeer={contarSinLeer} /></main>}
      {pestana === 'metricas' && <main className="pn-main pn-cambio">
        <div className="pn-head">
          <h1>Métricas del sitio</h1>
          <div className="pn-filtros" role="group" aria-label="Periodo">
            {PERIODOS.map((p) => (
              <button key={p.id} type="button" aria-pressed={periodo === p.id} onClick={() => setPeriodo(p.id)}>{p.nombre}</button>
            ))}
            <button type="button" onClick={() => setAct((n) => n + 1)}>Actualizar</button>
            <button type="button" onClick={csv} disabled={!filas?.length}>Descargar CSV</button>
          </div>
        </div>

        {error && <p className="pn-error pn-marco" role="alert">{error}</p>}
        {!filas && !error && <p className="pn-vacio">Cargando métricas…</p>}

        {filas && (
          <>
            <section className="pn-cifras">
              <Cifra k="Visitas" v={fmtNum(m.vistas)} nota={`${fmtNum(m.sesiones)} sesiones`} />
              <Cifra k="Visitantes únicos" v={fmtNum(m.visitantes)} />
              <Cifra k="Ramos abiertos" v={fmtNum(m.ramos)} />
              <Cifra k="Clics a WhatsApp" v={fmtNum(m.whatsapp)} />
              <Cifra k="Pedidos enviados" v={fmtNum(m.pedidos)} nota={m.ventas ? `${precio(Math.round(m.ventas))} en pedidos` : undefined} />
              <Cifra k="Conversión" v={fmtPct(m.conversion)} nota="sesiones que enviaron un pedido" />
            </section>

            <section className="pn-marco pn-card pn-card--wide">
              <h2>Visitas por día</h2>
              <LineaDias puntos={m.serie} />
            </section>

            <div className="pn-grid2">
              <section className="pn-marco pn-card"><h2>Ramos más vistos</h2><Barras datos={m.ramosVistos} /></section>
              <section className="pn-marco pn-card"><h2>Ramos pedidos</h2><Barras datos={m.ramosPedidos} vacio="Aún no hay pedidos en este periodo." /></section>
              <section className="pn-marco pn-card"><h2>De dónde llegan</h2><Barras datos={m.origen} /></section>
              <section className="pn-marco pn-card"><h2>País o zona horaria</h2><Barras datos={m.pais} /></section>
              <section className="pn-marco pn-card"><h2>Dispositivo</h2><Barras datos={m.dispositivo} /></section>
              <section className="pn-marco pn-card"><h2>Navegador</h2><Barras datos={m.navegador} /></section>
              <section className="pn-marco pn-card"><h2>Entrega elegida</h2><Barras datos={m.entrega} vacio="Aún no hay pedidos en este periodo." /></section>
              <section className="pn-marco pn-card"><h2>Método de pago</h2><Barras datos={m.metodo} vacio="Aún no hay pedidos en este periodo." /></section>
              <section className="pn-marco pn-card"><h2>Páginas vistas</h2><Barras datos={m.paginas} /></section>
              <section className="pn-marco pn-card"><h2>IP con más actividad</h2><Barras datos={m.ips} vacio="Sin IP registradas todavía." /></section>
            </div>

            <section className="pn-marco pn-card pn-card--wide">
              <h2>Actividad reciente</h2>
              <p className="pn-nota">Eventos más recientes del periodo, en hora de Venezuela. {m.siembras ? `${fmtNum(m.siembras)} palabras sembradas en la flor.` : ''}</p>
              <div className="pn-tabla">
                <table>
                  <thead>
                    <tr><th>Fecha</th><th>Evento</th><th>Detalle</th><th>Página</th><th>Origen</th><th>Equipo</th><th>IP</th><th>País</th></tr>
                  </thead>
                  <tbody>
                    {filas.slice(0, verFilas).map((f) => (
                      <tr key={f.id}>
                        <td>{fmtHora(f.creada)}</td>
                        <td>{NOMBRES[f.evento] ?? f.evento}</td>
                        <td>{detalle(f)}</td>
                        <td>{nombrePagina(f.pagina)}</td>
                        <td>{f.origen}</td>
                        <td>{[f.dispositivo, f.sistema, f.navegador].filter(Boolean).join(' · ')}</td>
                        <td className="pn-mono">{f.ip}</td>
                        <td>{f.pais || f.zona_horaria}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {filas.length > verFilas && (
                <button type="button" className="ik-btn pn-mas" onClick={() => setVerFilas((n) => n + 80)}>
                  Ver más ({fmtNum(filas.length - verFilas)} restantes)
                </button>
              )}
            </section>
            <p className="pn-nota">
              Las métricas no incluyen tus propias visitas desde este navegador. Los datos de más de 180 días se borran solos.
            </p>
          </>
        )}
      </main>}
    </div>
  )
}

export default function Panel() {
  const [sesion, setSesion] = useState<Sesion | null>(leerSesion)
  const [aviso, setAviso] = useState('')
  // una sesión guardada de antes también se comprueba: si no es del administrador, se cierra
  const [revisada, setRevisada] = useState(() => !leerSesion())
  useEffect(() => {
    if (revisada || !sesion) return
    ;(async () => {
      let s: Sesion | null = sesion
      if (s.expires_at - Date.now() < 60_000) {
        s = await pedirToken({ refresh_token: s.refresh_token }, 'refresh_token').catch(() => null)
        if (s) { s.email = s.email || sesion.email; guardarSesion(s); setSesion(s) }
      }
      if (!s || !(await esAdmin(s.access_token))) {
        guardarSesion(null)
        setSesion(null)
        if (s) setAviso(NO_ADMIN)
      }
      setRevisada(true)
    })()
  }, [revisada, sesion])

  const entrar = (s: Sesion) => {
    guardarSesion(s)
    setSesion(s)
    // quien administra no cuenta como visitante
    try { localStorage.setItem(EXCLUIR_KEY, '1') } catch { /* nada */ }
  }
  const salir = useCallback(() => {
    guardarSesion(null)
    setSesion(null)
  }, [])
  const renovar = useCallback(async () => {
    const s = leerSesion()
    if (!s) return null
    try {
      const n = await pedirToken({ refresh_token: s.refresh_token }, 'refresh_token')
      n.email = n.email || s.email
      guardarSesion(n)
      setSesion(n)
      return n
    } catch {
      return null
    }
  }, [])

  if (!API || !base.apikey) return <p className="pn-vacio">Falta configurar Supabase en ikorart.config.ts.</p>
  if (sesion && !revisada) return <p className="pn-vacio">Comprobando acceso…</p>
  return sesion ? <Tablero sesion={sesion} onSalir={salir} renovar={renovar} /> : <Entrar onOk={entrar} aviso={aviso} />
}
