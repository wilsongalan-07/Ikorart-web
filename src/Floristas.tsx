/**
 * pedidos.ikorart.com: el panel de los floristas. Cada uno entra con su cuenta y ve solo los ramos que elaboró,
 * con su comisión (8 % del precio del ramo), más los totales de la empresa del mes. No muestra clientes,
 * teléfonos, direcciones ni datos de pago: esos solo los ve el administrador en panel.ikorart.com.
 */
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { API, base, pedirToken, type Sesion, TZ } from './panel-api'
import logoCrema from './assets/logo-crema.png'
import './negocio/negocio.css'
import './floristas.css'

const SES = 'ikorart:floristas'
type Fila = { codigo: string; dia: string; ramo: string; color: string; cantidad: number; venta: number; costo: number; ganancia: number; comision: number }
type Resumen = { ramos: number; venta: number; ganancia: number; comision: number }
type Empresa = { ramos: number; venta: number; ganancia: number }

const usd = (n: number) => `$${Number(n || 0).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const fechaLarga = (d: string) => d.split('-').reverse().join('/')
const hoyVzla = () => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date())
const mesDe = (d: string) => d.slice(0, 7)
const NOMBRE_MES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const nombreMes = (m: string) => { const [a, n] = m.split('-').map(Number); return `${NOMBRE_MES[n - 1]} ${a}` }
const rangoDe = (m: string) => {
  const [a, n] = m.split('-').map(Number)
  const ultimo = new Date(Date.UTC(a, n, 0)).getUTCDate()
  return { desde: `${m}-01`, hasta: `${m}-${String(ultimo).padStart(2, '0')}` }
}
const meses = () => {
  const out: string[] = []
  let m = mesDe(hoyVzla())
  for (let i = 0; i < 12; i++) {
    out.push(m)
    const [a, n] = m.split('-').map(Number)
    m = `${n === 1 ? a - 1 : a}-${String(n === 1 ? 12 : n - 1).padStart(2, '0')}`
  }
  return out
}

const leerSesion = (): Sesion | null => { try { return JSON.parse(sessionStorage.getItem(SES) || 'null') } catch { return null } }
const guardar = (s: Sesion | null) => { if (s) sessionStorage.setItem(SES, JSON.stringify(s)); else sessionStorage.removeItem(SES) }

/** Llamada a una función de la base de datos con la sesión del florista. Si el token venció, lo renueva una vez. */
async function llamar<T>(sesion: Sesion, fn: string, cuerpo: object): Promise<T> {
  const hacer = (t: string) => fetch(`${API}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { ...base, Authorization: `Bearer ${t}` }, body: JSON.stringify(cuerpo) })
  let r = await hacer(sesion.access_token)
  if (r.status === 401 && sesion.refresh_token) {
    const n = await pedirToken({ refresh_token: sesion.refresh_token }, 'refresh_token').catch(() => null)
    if (n) { guardar(n); r = await hacer(n.access_token) }
  }
  if (!r.ok) throw new Error(r.status === 401 || r.status === 403 ? 'SESION' : 'No se pudo cargar. Intenta de nuevo.')
  return (await r.json()) as T
}

export default function Floristas() {
  const [sesion, setSesion] = useState<Sesion | null>(() => leerSesion())
  const [nombre, setNombre] = useState('')
  const salir = useCallback(() => { guardar(null); setSesion(null); setNombre('') }, [])

  useEffect(() => {
    if (!sesion) return
    llamar<string>(sesion, 'mi_florista', {}).then((n) => {
      if (!n) { salir(); return }
      setNombre(n)
    }).catch(() => salir())
  }, [sesion, salir])

  if (!sesion) return <Entrar onOk={(s) => { guardar(s); setSesion(s) }} />
  if (!nombre) return <main className="pn-login"><p className="pn-nota">Entrando…</p></main>
  return <Tablero sesion={sesion} nombre={nombre} onSalir={() => { fetch(`${API}/auth/v1/logout`, { method: 'POST', headers: { ...base, Authorization: `Bearer ${sesion.access_token}` } }).catch(() => {}); salir() }} />
}

function Entrar({ onOk }: { onOk: (s: Sesion) => void }) {
  const [email, setEmail] = useState('')
  const [clave, setClave] = useState('')
  const [error, setError] = useState('')
  const [cargando, setCargando] = useState(false)

  async function entrar(e: FormEvent) {
    e.preventDefault()
    setError(''); setCargando(true)
    try {
      const s = await pedirToken({ email: email.trim(), password: clave }, 'password')
      // solo entra quien está dado de alta como florista; cualquier otra cuenta se cierra al momento
      const n = await llamar<string>(s, 'mi_florista', {}).catch(() => '')
      if (!n) {
        fetch(`${API}/auth/v1/logout`, { method: 'POST', headers: { ...base, Authorization: `Bearer ${s.access_token}` } }).catch(() => {})
        throw new Error('Esta cuenta no es de florista.')
      }
      onOk(s)
    } catch (err) {
      setError(/Invalid login/i.test(String(err)) ? 'Correo o contraseña incorrectos.' : String((err as Error).message || err))
    } finally { setCargando(false) }
  }

  return (
    <main className="pn-login">
      <form className="pn-marco pn-login__f" onSubmit={entrar}>
        <img src={logoCrema} alt="Ikorart — Estudio Floral" width={1200} height={379} />
        <h1>Mis ramos</h1>
        <p>Entra con tu correo para ver los ramos que elaboraste y tu comisión.</p>
        <label><span>Correo</span><input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
        <label><span>Contraseña</span><input type="password" autoComplete="current-password" value={clave} onChange={(e) => setClave(e.target.value)} required /></label>
        {error && <p className="pn-error" role="alert">{error}</p>}
        <button className="ik-btn ik-btn--solid ik-btn--wide" disabled={cargando}>{cargando ? 'Entrando…' : 'Entrar'}</button>
      </form>
    </main>
  )
}

function Tablero({ sesion, nombre, onSalir }: { sesion: Sesion; nombre: string; onSalir: () => void }) {
  const [mes, setMes] = useState(() => mesDe(hoyVzla()))
  const [filas, setFilas] = useState<Fila[] | null>(null)
  const [mio, setMio] = useState<Resumen | null>(null)
  const [empresa, setEmpresa] = useState<Empresa | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let vivo = true
    const { desde, hasta } = rangoDe(mes)
    setError(''); setFilas(null)
    Promise.all([
      llamar<Fila[]>(sesion, 'florista_pedidos', { desde, hasta }),
      llamar<Resumen[]>(sesion, 'florista_resumen', { desde, hasta }),
      llamar<Empresa[]>(sesion, 'florista_empresa', { desde, hasta }),
    ]).then(([f, r, e]) => {
      if (!vivo) return
      setFilas(f.map((x) => ({ ...x, cantidad: Number(x.cantidad), venta: Number(x.venta), costo: Number(x.costo), ganancia: Number(x.ganancia), comision: Number(x.comision) })))
      const rr = r[0] ?? { ramos: 0, venta: 0, ganancia: 0, comision: 0 }
      setMio({ ramos: Number(rr.ramos), venta: Number(rr.venta), ganancia: Number(rr.ganancia), comision: Number(rr.comision) })
      const ee = e[0] ?? { ramos: 0, venta: 0, ganancia: 0 }
      setEmpresa({ ramos: Number(ee.ramos), venta: Number(ee.venta), ganancia: Number(ee.ganancia) })
    }).catch((err) => {
      if (!vivo) return
      setError(err.message === 'SESION' ? 'Tu sesión venció. Vuelve a entrar.' : err.message)
    })
    return () => { vivo = false }
  }, [sesion, mes])

  const actual = mes === mesDe(hoyVzla())
  const tabla = useMemo(() => filas ?? [], [filas])

  return (
    <div className="fl">
      <header className="fl-top">
        <img src={logoCrema} alt="Ikorart — Estudio Floral" width={1200} height={379} />
        <div className="fl-usuario">
          <span>Hola, <b>{nombre}</b></span>
          <button type="button" className="pn-link" onClick={onSalir}>Salir</button>
        </div>
      </header>

      <main className="fl-main">
        <div className="fl-head">
          <div>
            <h1>Ramos de {nombreMes(mes)}</h1>
            <p className="pn-nota">{actual ? 'Mes en curso. ' : ''}Se cuentan los ramos ya cobrados, por la fecha de entrega.</p>
          </div>
          <label className="fl-mes"><span>Mes</span>
            <select value={mes} onChange={(e) => setMes(e.target.value)}>{meses().map((m) => <option key={m} value={m}>{nombreMes(m)}</option>)}</select>
          </label>
        </div>

        {error && <div className="pn-marco fl-falla" role="alert"><p className="pn-error">{error}</p>{error.includes('sesión') && <button type="button" className="ik-btn" onClick={onSalir}>Volver a entrar</button>}</div>}

        <section className="pn-cifras fl-cifras" aria-label="Mi mes">
          <div className="pn-cifra fl-destacada">
            <p className="pn-cifra__k">Mi comisión</p>
            <p className="pn-cifra__v">{mio ? usd(mio.comision) : '…'}</p>
            <p className="pn-cifra__n">8 % del precio de cada ramo</p>
          </div>
          <div className="pn-cifra">
            <p className="pn-cifra__k">Ramos elaborados</p>
            <p className="pn-cifra__v">{mio ? mio.ramos : '…'}</p>
            <p className="pn-cifra__n">{mio ? `${usd(mio.venta)} en ventas` : ''}</p>
          </div>
          <div className="pn-cifra">
            <p className="pn-cifra__k">Ventas de la empresa</p>
            <p className="pn-cifra__v">{empresa ? usd(empresa.venta) : '…'}</p>
            <p className="pn-cifra__n">{empresa ? `${empresa.ramos} ramos en el mes` : ''}</p>
          </div>
          <div className="pn-cifra">
            <p className="pn-cifra__k">Ganancia de la empresa</p>
            <p className="pn-cifra__v">{empresa ? usd(empresa.ganancia) : '…'}</p>
            <p className="pn-cifra__n">venta menos flores y materiales</p>
          </div>
        </section>

        <section className="pn-marco pn-card">
          <h2>Cada ramo</h2>
          {!filas ? <p className="pn-vacio">Cargando…</p> : !tabla.length ? <p className="pn-vacio">Todavía no hay ramos cobrados en {nombreMes(mes)}.</p> : (
            <div className="ng-tabla ng-tabla--suave fl-tabla">
              <table>
                <thead>
                  <tr><th>Entrega</th><th>Código</th><th>Ramo</th><th>Detalle</th><th className="ng-num">Vale</th><th className="ng-num">Ganancia empresa</th><th className="ng-num">Mi comisión</th></tr>
                </thead>
                <tbody>
                  {tabla.map((f) => (
                    <tr key={f.codigo}>
                      <td data-k="Entrega" className="ng-mono">{fechaLarga(f.dia)}</td>
                      <td data-k="Código" className="ng-mono">#{f.codigo}</td>
                      <td data-k="Ramo">{f.ramo}</td>
                      <td data-k="Detalle">{[f.color, f.cantidad > 1 ? `×${f.cantidad}` : ''].filter(Boolean).join(' · ') || '—'}</td>
                      <td data-k="Vale" className="ng-num ng-mono">{usd(f.venta)}</td>
                      <td data-k="Ganancia" className="ng-num ng-mono">{usd(f.ganancia)}</td>
                      <td data-k="Comisión" className="ng-num ng-mono fl-com">{usd(f.comision)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={4}>{tabla.length} {tabla.length === 1 ? 'ramo' : 'ramos'}</td>
                    <td className="ng-num ng-mono">{usd(tabla.reduce((a, f) => a + f.venta, 0))}</td>
                    <td className="ng-num ng-mono">{usd(tabla.reduce((a, f) => a + f.ganancia, 0))}</td>
                    <td className="ng-num ng-mono fl-com">{usd(tabla.reduce((a, f) => a + f.comision, 0))}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </section>

        <p className="pn-nota">«Vale» es el precio del ramo sin delivery. La comisión se calcula sobre el precio; la ganancia de la empresa resta lo que costaron las flores y los materiales.</p>
      </main>
    </div>
  )
}
