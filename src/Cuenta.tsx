/**
 * Mi cuenta: los clientes se registran o inician sesión y ven sus compras, su cashback
 * y un chat directo con Ikorart (que responde desde el panel privado).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { MARCA, horarioTexto, precio, waLink } from './ikorart.config'
import { CATALOGO_URL, Estrellas, Flecha, usePrefersReducedMotion } from './comun'
import { avisarLista, mostrarCarga } from './carga'
import { Pagina, Portada } from './sitio'
import {
  borrarResena, cambiarClave, cuentasActivas, destinoAlEntrar, enviarMensaje, entrar, guardarFicha, leerEnlace, leerSesion,
  marcarLeidos, miFicha, misCompras, misMensajes, misResenas, porcentajeCashback, recuperar, registrarse, saldoDe, salir,
  type Compra, type Ficha, type Mensaje, type MiResena, type SesionCliente,
} from './cliente-api'

/* ------------------------------------------------------------ validación */
const reCorreo = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const digitos = (t: string) => t.replace(/\D/g, '').length
const errClave = (c: string) =>
  c.length < 8 ? 'Usa al menos 8 caracteres.' : !/[a-zA-ZñÑ]/.test(c) || !/\d/.test(c) ? 'Combina letras y números.' : ''
const fechaCorta = (iso: string) => {
  const [a, m, d] = iso.slice(0, 10).split('-')
  return `${d}/${m}/${a}`
}
const hora = (s: string) => new Date(s).toLocaleTimeString('es-VE', { hour: 'numeric', minute: '2-digit' })
const diaDe = (s: string) => {
  const d = new Date(s), hoy = new Date(), ayer = new Date()
  ayer.setDate(hoy.getDate() - 1)
  if (d.toDateString() === hoy.toDateString()) return 'Hoy'
  if (d.toDateString() === ayer.toDateString()) return 'Ayer'
  return d.toLocaleDateString('es-VE', { day: 'numeric', month: 'long' })
}

/* ---------------------------------------------------------------- campos */
function Campo({ etiqueta, obligatorio, error, ayuda, children }: {
  etiqueta: string; obligatorio?: boolean; error?: string | false; ayuda?: ReactNode; children: ReactNode
}) {
  return (
    <label className={`ik-campo${error ? ' is-error' : ''}`}>
      <span>{etiqueta}{obligatorio ? <b aria-hidden="true"> *</b> : <i> (opcional)</i>}</span>
      {children}
      {error ? <small className="ik-campo__err" role="alert">{error}</small> : ayuda ? <small className="ik-campo__ayuda">{ayuda}</small> : null}
    </label>
  )
}

function Clave({ value, onChange, onBlur, autoComplete, invalida, id }: {
  value: string; onChange: (v: string) => void; onBlur?: () => void; autoComplete: string; invalida?: boolean; id?: string
}) {
  const [ver, setVer] = useState(false)
  return (
    <span className="ik-clave">
      <input id={id} type={ver ? 'text' : 'password'} value={value} onChange={(e) => onChange(e.target.value)} onBlur={onBlur}
        autoComplete={autoComplete} required minLength={8} maxLength={72} aria-invalid={invalida || undefined} />
      <button type="button" className="ik-clave__ver" onClick={() => setVer((v) => !v)} aria-pressed={ver}
        aria-label={ver ? 'Ocultar contraseña' : 'Mostrar contraseña'}>
        {ver ? 'Ocultar' : 'Ver'}
      </button>
    </span>
  )
}

function Aviso({ tipo = 'error', children }: { tipo?: 'error' | 'ok'; children: ReactNode }) {
  return <p className={`ik-nota ik-nota--${tipo} ik-cambio`} role={tipo === 'error' ? 'alert' : 'status'}>{children}</p>
}

/* ------------------------------------------------------------- acceso */
type Modo = 'entrar' | 'crear' | 'olvide' | 'confirma' | 'enviado'

function Entrar({ ir, alEntrar, correoInicial }: { ir: (m: Modo, correo?: string) => void; alEntrar: (s: SesionCliente) => void; correoInicial: string }) {
  const [correo, setCorreo] = useState(correoInicial)
  const [clave, setClave] = useState('')
  const [recordar, setRecordar] = useState(true)
  const [error, setError] = useState('')
  const [enviando, setEnviando] = useState(false)
  const enviar = async (e: FormEvent) => {
    e.preventDefault()
    if (!reCorreo.test(correo.trim())) return setError('Escribe tu correo completo, por ejemplo nombre@gmail.com.')
    if (!clave) return setError('Escribe tu contraseña.')
    setEnviando(true)
    setError('')
    try { alEntrar(await entrar(correo, clave, recordar)) } catch (err) { setError((err as Error).message); setEnviando(false) }
  }
  return (
    <form className="ik-form ik-cambio" onSubmit={enviar} noValidate>
      <h2 className="ik-form__t">Qué bueno <em>verte</em></h2>
      <p className="ik-form__sub">Entra con tu correo y tu contraseña.</p>
      <Campo etiqueta="Correo electrónico" obligatorio>
        <input type="email" value={correo} onChange={(e) => setCorreo(e.target.value)} autoComplete="email" inputMode="email" required placeholder="nombre@correo.com" autoFocus={!correoInicial} />
      </Campo>
      <Campo etiqueta="Contraseña" obligatorio>
        <Clave value={clave} onChange={setClave} autoComplete="current-password" />
      </Campo>
      <div className="ik-form__fila">
        <label className="ik-check"><input type="checkbox" checked={recordar} onChange={(e) => setRecordar(e.target.checked)} /> Mantener mi sesión iniciada</label>
        <button type="button" className="ik-link" onClick={() => ir('olvide', correo)}>¿Olvidaste tu contraseña?</button>
      </div>
      {error && <Aviso>{error}</Aviso>}
      <button type="submit" className="ik-btn ik-btn--solid ik-btn--wide" disabled={enviando}>
        {enviando ? 'Entrando…' : <>Iniciar sesión <Flecha dir="e" /></>}
      </button>
      <p className="ik-form__alt">¿Aún no tienes cuenta? <button type="button" className="ik-link" onClick={() => ir('crear')}>Regístrate</button></p>
    </form>
  )
}

function Crear({ ir, alEntrar }: { ir: (m: Modo, correo?: string) => void; alEntrar: (s: SesionCliente) => void }) {
  const [d, setD] = useState({ nombre: '', correo: '', telefono: '', direccion: '', referencia: '', clave: '', clave2: '' })
  const [acepto, setAcepto] = useState(false)
  const [tocado, setTocado] = useState<Record<string, boolean>>({})
  const [intento, setIntento] = useState(false)
  const [error, setError] = useState('')
  const [enviando, setEnviando] = useState(false)
  const cambiar = (k: keyof typeof d) => (v: string) => setD((x) => ({ ...x, [k]: v }))
  const tocar = (k: string) => () => setTocado((t) => ({ ...t, [k]: true }))

  const errores = {
    nombre: d.nombre.trim().length < 3 ? 'Escribe tu nombre y apellido.' : '',
    correo: !reCorreo.test(d.correo.trim()) ? 'Escribe un correo válido, por ejemplo nombre@gmail.com.' : '',
    telefono: digitos(d.telefono) < 10 || digitos(d.telefono) > 13 ? 'Escribe tu número con código, por ejemplo 0412 123 4567.' : '',
    direccion: d.direccion.trim().length < 6 ? 'Escribe tu urbanización, calle o sector.' : '',
    clave: errClave(d.clave),
    clave2: d.clave2 !== d.clave || !d.clave2 ? 'Las contraseñas no coinciden.' : '',
    acepto: !acepto ? 'Necesitamos tu permiso para guardar tus datos.' : '',
  }
  const ver = (k: keyof typeof errores) => (tocado[k] || intento) && errores[k]

  const enviar = async (e: FormEvent) => {
    e.preventDefault()
    setIntento(true)
    const primero = (Object.keys(errores) as (keyof typeof errores)[]).find((k) => errores[k])
    if (primero) {
      setError('Revisa los campos marcados.')
      document.querySelector<HTMLElement>(`.ik-form [data-campo="${primero}"] input`)?.focus()
      return
    }
    setEnviando(true)
    setError('')
    try {
      const s = await registrarse(d)
      if (s) alEntrar(s)
      else ir('confirma', d.correo)
    } catch (err) {
      setError((err as Error).message)
      setEnviando(false)
    }
  }

  return (
    <form className="ik-form ik-cambio" onSubmit={enviar} noValidate>
      <h2 className="ik-form__t">Crea tu <em>cuenta</em></h2>
      <p className="ik-form__sub">Así guardamos tus compras y sumas cashback en cada pedido.</p>
      <div data-campo="nombre">
        <Campo etiqueta="Nombre y apellido" obligatorio error={ver('nombre')}>
          <input value={d.nombre} onChange={(e) => cambiar('nombre')(e.target.value)} onBlur={tocar('nombre')} autoComplete="name" maxLength={60} placeholder="ej. Andrea Pérez" aria-invalid={!!ver('nombre') || undefined} />
        </Campo>
      </div>
      <div className="ik-form__dos">
        <div data-campo="correo">
          <Campo etiqueta="Correo electrónico" obligatorio error={ver('correo')}>
            <input type="email" value={d.correo} onChange={(e) => cambiar('correo')(e.target.value)} onBlur={tocar('correo')} autoComplete="email" inputMode="email" maxLength={160} placeholder="nombre@correo.com" aria-invalid={!!ver('correo') || undefined} />
          </Campo>
        </div>
        <div data-campo="telefono">
          <Campo etiqueta="Teléfono (WhatsApp)" obligatorio error={ver('telefono')}>
            <input type="tel" value={d.telefono} onChange={(e) => cambiar('telefono')(e.target.value)} onBlur={tocar('telefono')} autoComplete="tel" inputMode="tel" maxLength={20} placeholder="0412 123 4567" aria-invalid={!!ver('telefono') || undefined} />
          </Campo>
        </div>
      </div>
      <div data-campo="direccion">
        <Campo etiqueta="Dirección de entrega" obligatorio error={ver('direccion')} ayuda="La usamos para tus deliveries; puedes cambiarla cuando quieras.">
          <input value={d.direccion} onChange={(e) => cambiar('direccion')(e.target.value)} onBlur={tocar('direccion')} autoComplete="street-address" maxLength={200} placeholder="Urbanización, calle y número de casa" aria-invalid={!!ver('direccion') || undefined} />
        </Campo>
      </div>
      <Campo etiqueta="Punto de referencia">
        <input value={d.referencia} onChange={(e) => cambiar('referencia')(e.target.value)} maxLength={160} placeholder="ej. frente a la panadería" />
      </Campo>
      <div className="ik-form__dos">
        <div data-campo="clave">
          <Campo etiqueta="Contraseña" obligatorio error={ver('clave')} ayuda="Mínimo 8 caracteres, con letras y números.">
            <Clave value={d.clave} onChange={cambiar('clave')} onBlur={tocar('clave')} autoComplete="new-password" invalida={!!ver('clave')} />
          </Campo>
        </div>
        <div data-campo="clave2">
          <Campo etiqueta="Repite la contraseña" obligatorio error={ver('clave2')}>
            <Clave value={d.clave2} onChange={cambiar('clave2')} onBlur={tocar('clave2')} autoComplete="new-password" invalida={!!ver('clave2')} />
          </Campo>
        </div>
      </div>
      <div data-campo="acepto">
        <label className={`ik-check${ver('acepto') ? ' is-error' : ''}`}>
          <input type="checkbox" checked={acepto} onChange={(e) => setAcepto(e.target.checked)} />
          <span>Acepto que {MARCA.nombre} guarde mis datos para gestionar mis pedidos, mi cashback y el chat. <b aria-hidden="true">*</b></span>
        </label>
        {ver('acepto') && <small className="ik-campo__err" role="alert">{errores.acepto}</small>}
      </div>
      <p className="ik-form__obl"><b aria-hidden="true">*</b> Campos obligatorios</p>
      {error && <Aviso>{error}</Aviso>}
      <button type="submit" className="ik-btn ik-btn--solid ik-btn--wide" disabled={enviando}>
        {enviando ? 'Creando tu cuenta…' : <>Crear mi cuenta <Flecha dir="e" /></>}
      </button>
      <p className="ik-form__alt">¿Ya tienes cuenta? <button type="button" className="ik-link" onClick={() => ir('entrar', d.correo)}>Inicia sesión</button></p>
    </form>
  )
}

function Olvide({ ir, correoInicial }: { ir: (m: Modo, correo?: string) => void; correoInicial: string }) {
  const [correo, setCorreo] = useState(correoInicial)
  const [error, setError] = useState('')
  const [enviando, setEnviando] = useState(false)
  const enviar = async (e: FormEvent) => {
    e.preventDefault()
    if (!reCorreo.test(correo.trim())) return setError('Escribe el correo con el que te registraste.')
    setEnviando(true)
    setError('')
    try { await recuperar(correo); ir('enviado', correo) } catch (err) { setError((err as Error).message); setEnviando(false) }
  }
  return (
    <form className="ik-form ik-cambio" onSubmit={enviar} noValidate>
      <h2 className="ik-form__t">Recupera tu <em>clave</em></h2>
      <p className="ik-form__sub">Te enviamos un enlace al correo para crear una contraseña nueva.</p>
      <Campo etiqueta="Correo electrónico" obligatorio>
        <input type="email" value={correo} onChange={(e) => setCorreo(e.target.value)} autoComplete="email" inputMode="email" required autoFocus placeholder="nombre@correo.com" />
      </Campo>
      {error && <Aviso>{error}</Aviso>}
      <button type="submit" className="ik-btn ik-btn--solid ik-btn--wide" disabled={enviando}>
        {enviando ? 'Enviando…' : <>Enviar enlace <Flecha dir="e" /></>}
      </button>
      <p className="ik-form__alt"><button type="button" className="ik-link" onClick={() => ir('entrar', correo)}>Volver a iniciar sesión</button></p>
    </form>
  )
}

function Listo({ titulo, children, accion }: { titulo: ReactNode; children: ReactNode; accion: ReactNode }) {
  return (
    <div className="ik-form ik-listo ik-cambio" role="status">
      <svg className="ik-listo__ico" viewBox="0 0 64 64" width="64" height="64" aria-hidden="true">
        <circle cx="32" cy="32" r="30" />
        <path d="M18 24h28v18H18zM18 24l14 10 14-10" />
      </svg>
      <h2 className="ik-form__t">{titulo}</h2>
      <p className="ik-form__sub">{children}</p>
      {accion}
    </div>
  )
}

function Acceso({ alEntrar, aviso }: { alEntrar: (s: SesionCliente) => void; aviso: string }) {
  const [modo, setModo] = useState<Modo>(() => (location.hash === '#registro' ? 'crear' : 'entrar'))
  const [correo, setCorreo] = useState('')
  const [pct, setPct] = useState<number | null>(null)
  useEffect(() => { porcentajeCashback().then(setPct); avisarLista() }, [])
  const ir = (m: Modo, c?: string) => { if (c != null) setCorreo(c); setModo(m) }
  const tab = modo === 'crear' ? 'crear' : 'entrar'

  return (
    <>
      <section className="ik-sec ik-sec--portada" aria-label="Mi cuenta">
        <Portada titulo={<>Mi <em>cuenta</em></>}>
          <p>Guarda tus compras, acumula cashback en cada pedido y escríbenos directo desde aquí.</p>
        </Portada>
      </section>
      <section className="ik-sec ik-acceso" aria-label="Iniciar sesión o registrarte">
        <div className="ik-acceso__card ik-marco ik-escena">
          {(modo === 'entrar' || modo === 'crear') && (
            <div className="ik-tabs ik-tabs--2" role="tablist" aria-label="Acceso">
              {([['entrar', 'Iniciar sesión', 'Ya soy cliente'], ['crear', 'Registrarme', 'Es gratis']] as const).map(([id, n, m]) => (
                <button key={id} type="button" role="tab" className="ik-tab" aria-selected={tab === id} onClick={() => ir(id)}>
                  <span className="ik-tab__n">{n}</span>
                  <span className="ik-tab__m">{m}</span>
                </button>
              ))}
            </div>
          )}
          {aviso && modo === 'entrar' && <Aviso>{aviso}</Aviso>}
          {!cuentasActivas && <Aviso>Las cuentas de clientes aún no están activas.</Aviso>}
          {modo === 'entrar' && <Entrar key="e" ir={ir} alEntrar={alEntrar} correoInicial={correo} />}
          {modo === 'crear' && <Crear key="c" ir={ir} alEntrar={alEntrar} />}
          {modo === 'olvide' && <Olvide key="o" ir={ir} correoInicial={correo} />}
          {modo === 'confirma' && (
            <Listo titulo={<>Revisa tu <em>correo</em></>}
              accion={<button type="button" className="ik-btn" onClick={() => ir('entrar', correo)}>Ya lo confirmé, iniciar sesión</button>}>
              Te enviamos un enlace a <strong>{correo}</strong>. Ábrelo para activar tu cuenta (si no lo ves, revisa spam o promociones).
            </Listo>
          )}
          {modo === 'enviado' && (
            <Listo titulo={<>Enlace <em>enviado</em></>}
              accion={<button type="button" className="ik-btn" onClick={() => ir('entrar', correo)}>Volver a iniciar sesión</button>}>
              Si <strong>{correo}</strong> tiene una cuenta, en unos minutos te llega el enlace para crear tu contraseña nueva.
            </Listo>
          )}
        </div>

        <aside className="ik-acceso__mas" aria-label="Qué ganas con tu cuenta">
          <h2 className="ik-acceso__t ik-escena">Lo que ganas con tu <em>cuenta</em></h2>
          <ol className="ik-beneficios">
            <li className="ik-escena" style={{ ['--i' as string]: 0 }}>
              <span className="ik-beneficios__n">{pct == null ? '…' : `${pct.toLocaleString('es-VE')} %`}</span>
              <span><strong>Cashback en cada compra.</strong> Lo acumulas y lo usas como descuento en tus próximos ramos.</span>
            </li>
            <li className="ik-escena" style={{ ['--i' as string]: 1 }}>
              <span className="ik-beneficios__n" aria-hidden="true">
                <svg viewBox="0 0 32 32" width="34" height="34"><path d="M7 11h18l-1.6 15H8.6zM12 11V9a4 4 0 0 1 8 0v2" /></svg>
              </span>
              <span><strong>Tus compras, guardadas.</strong> Fechas, ramos y montos de cada pedido en un solo lugar.</span>
            </li>
            <li className="ik-escena" style={{ ['--i' as string]: 2 }}>
              <span className="ik-beneficios__n" aria-hidden="true">
                <svg viewBox="0 0 32 32" width="34" height="34"><path d="M6 8h20v13H14l-6 5v-5H6z" /></svg>
              </span>
              <span><strong>Chat directo con {MARCA.nombre}.</strong> Pregunta, cambia una entrega o pide algo especial sin salir de aquí.</span>
            </li>
          </ol>
        </aside>
      </section>
    </>
  )
}

/* ------------------------------------------------------------ área del cliente */
type Pestana = 'resumen' | 'compras' | 'chat' | 'resenas' | 'datos'
const PESTANAS: [Pestana, string][] = [['resumen', 'Resumen'], ['compras', 'Compras'], ['chat', 'Chat'], ['resenas', 'Reseñas'], ['datos', 'Datos']]

/** Cifra que sube desde 0 (una vez, al aparecer). */
function Cifra({ valor, formato }: { valor: number; formato: (n: number) => string }) {
  const reduced = usePrefersReducedMotion()
  const [n, setN] = useState(reduced ? valor : 0)
  useEffect(() => {
    if (reduced) { setN(valor); return }
    let raf = 0
    const t0 = performance.now(), d = 1100
    const paso = (t: number) => {
      const p = Math.min(1, (t - t0) / d)
      setN(valor * (1 - Math.pow(1 - p, 4)))
      if (p < 1) raf = requestAnimationFrame(paso)
    }
    raf = requestAnimationFrame(paso)
    return () => cancelAnimationFrame(raf)
  }, [valor, reduced])
  return <>{formato(n)}</>
}
const dinero = (n: number) => `$${n.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

function ListaCompras({ compras, limite }: { compras: Compra[]; limite?: number }) {
  const ver = limite ? compras.slice(0, limite) : compras
  return (
    <ul className="ik-compras ik-cascada">
      {ver.map((c) => (
        <li key={c.id} className="ik-compra">
          <span className="ik-compra__f">{fechaCorta(c.fecha)}</span>
          <span className="ik-compra__d">{c.detalle}{c.metodo && <small> · {c.metodo}</small>}</span>
          <span className="ik-compra__m">{precio(Number(c.monto))}</span>
          <span className="ik-compra__cb">
            {Number(c.cashback) > 0 && <em>+{dinero(Number(c.cashback))}</em>}
            {Number(c.canje) > 0 && <s>−{dinero(Number(c.canje))} usado</s>}
          </span>
        </li>
      ))}
    </ul>
  )
}

function Resumen({ ficha, compras, pct, ir }: { ficha: Ficha | null; compras: Compra[]; pct: number; ir: (p: Pestana) => void }) {
  const saldo = saldoDe(compras)
  const ganado = compras.reduce((a, c) => a + Number(c.cashback || 0), 0)
  const gastado = compras.reduce((a, c) => a + Number(c.monto || 0), 0)
  const pedirSaldo = waLink(`Hola ${MARCA.nombre}, soy ${ficha?.nombre ?? ''}. Quiero usar mi cashback (${dinero(saldo)}) en mi próximo pedido.`)
  return (
    <div className="ik-mresumen ik-cambio">
      <article className="ik-saldo ik-marco ik-escena" aria-label="Tu cashback">
        <p className="ik-saldo__k">Tu cashback disponible</p>
        <p className="ik-saldo__n"><Cifra valor={saldo} formato={dinero} /></p>
        <p className="ik-saldo__t">
          Ganas <strong>{pct.toLocaleString('es-VE')} %</strong> de cada compra. Úsalo como descuento: al pedir, dinos que quieres
          aplicar tu saldo.
        </p>
        <div className="ik-saldo__acc">
          {saldo > 0
            ? <a className="ik-btn ik-btn--solid" href={pedirSaldo} target="_blank" rel="noopener">Usar mi cashback <Flecha /></a>
            : <a className="ik-btn ik-btn--solid" href={CATALOGO_URL}>Ver catálogo <Flecha dir="e" /></a>}
        </div>
        <svg className="ik-saldo__flor" viewBox="0 0 100 100" aria-hidden="true">
          {[0, 72, 144, 216, 288].map((r) => <ellipse key={r} cx="50" cy="30" rx="13" ry="22" transform={`rotate(${r} 50 50)`} />)}
        </svg>
      </article>

      <dl className="ik-cifras">
        {([['Compras', String(compras.length)], ['Total en compras', precio(gastado)], ['Cashback ganado', dinero(ganado)]] as const).map(([k, v], i) => (
          <div key={k} className="ik-cifras__i ik-marco ik-escena" style={{ ['--i' as string]: i }}>
            <dt>{k}</dt><dd>{v}</dd>
          </div>
        ))}
      </dl>

      <section className="ik-ultimas ik-marco ik-escena" aria-labelledby="ult-t">
        <div className="ik-ultimas__h">
          <h2 id="ult-t">Últimas compras</h2>
          {compras.length > 3 && <button type="button" className="ik-link" onClick={() => ir('compras')}>Ver todas</button>}
        </div>
        {compras.length
          ? <ListaCompras compras={compras} limite={3} />
          : <p className="ik-vacio">Aún no hay compras registradas. Cuando hagas un pedido, lo anotamos aquí y suma a tu cashback.</p>}
      </section>

      <button type="button" className="ik-chatcta ik-marco ik-escena" onClick={() => ir('chat')}>
        <span className="ik-chatcta__t">¿Necesitas algo? <em>Escríbenos</em></span>
        <span className="ik-chatcta__s">Chat directo con {MARCA.nombre}</span>
        <Flecha dir="e" />
      </button>
    </div>
  )
}

function Chat({ ficha, mensajes, setMensajes, id, alSalir }: {
  ficha: Ficha | null; mensajes: Mensaje[]; setMensajes: (f: (m: Mensaje[]) => Mensaje[]) => void; id: string; alSalir: () => void
}) {
  const [texto, setTexto] = useState('')
  const [error, setError] = useState('')
  const [enviando, setEnviando] = useState(false)
  const lista = useRef<HTMLDivElement>(null)
  const area = useRef<HTMLTextAreaElement>(null)
  const nombre = ficha?.nombre.split(' ')[0] ?? ''

  useEffect(() => {
    const el = lista.current
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: mensajes.length > 1 ? 'smooth' : 'auto' })
  }, [mensajes.length])
  useEffect(() => {
    if (mensajes.some((m) => m.de === 'ikorart' && !m.leido)) {
      marcarLeidos()
      setMensajes((ms) => ms.map((m) => (m.de === 'ikorart' ? { ...m, leido: true } : m)))
    }
  }, [mensajes, setMensajes])

  const enviar = async (t = texto) => {
    const limpio = t.trim()
    if (!limpio || enviando) return
    setEnviando(true)
    setError('')
    const temp: Mensaje = { id: -Date.now(), creado: new Date().toISOString(), de: 'cliente', texto: limpio, leido: false }
    setMensajes((m) => [...m, temp])
    setTexto('')
    try {
      const real = await enviarMensaje(id, limpio)
      setMensajes((m) => m.map((x) => (x.id === temp.id ? real : x)))
    } catch (err) {
      setMensajes((m) => m.filter((x) => x.id !== temp.id))
      setTexto(limpio)
      if ((err as Error).message === 'sesion') return alSalir()
      setError((err as Error).message)
    } finally {
      setEnviando(false)
      area.current?.focus()
    }
  }

  let diaPrevio = ''
  return (
    <section className="ik-chat ik-marco ik-cambio" aria-label={`Chat con ${MARCA.nombre}`}>
      <header className="ik-chat__h">
        <span className="ik-chat__av" aria-hidden="true">ik</span>
        <span>
          <strong>{MARCA.nombre}</strong>
          <small>Respondemos de {horarioTexto}</small>
        </span>
      </header>
      <div className="ik-chat__lista" ref={lista} data-lenis-prevent aria-live="polite">
        <div className="ik-burbuja ik-burbuja--ik">
          ¡Hola{nombre ? `, ${nombre}` : ''}! Escríbenos aquí lo que necesites: un pedido especial, cambiar una entrega o
          cualquier duda. Te respondemos por este chat.
        </div>
        {mensajes.map((m) => {
          const dia = diaDe(m.creado)
          const sep = dia !== diaPrevio
          diaPrevio = dia
          return (
            <div key={m.id} className="ik-chat__m">
              {sep && <p className="ik-chat__dia">{dia}</p>}
              <div className={`ik-burbuja ik-burbuja--${m.de === 'ikorart' ? 'ik' : 'yo'}${m.id < 0 ? ' is-enviando' : ''}`}>
                {m.texto}
                <small>{m.id < 0 ? 'Enviando…' : hora(m.creado)}{m.de === 'cliente' && m.id > 0 && (m.leido ? ' · Leído' : ' · Enviado')}</small>
              </div>
            </div>
          )
        })}
        {!mensajes.length && (
          <div className="ik-chat__rapidas">
            {['Quiero hacer un pedido', '¿Cuánto cashback tengo?', 'Quiero cambiar mi dirección'].map((r) => (
              <button key={r} type="button" className="ik-chip" onClick={() => enviar(r)}>{r}</button>
            ))}
          </div>
        )}
      </div>
      {error && <Aviso>{error}</Aviso>}
      <form className="ik-chat__f" onSubmit={(e) => { e.preventDefault(); enviar() }}>
        <textarea ref={area} rows={1} value={texto} maxLength={1000} placeholder="Escribe tu mensaje…" aria-label="Tu mensaje"
          onChange={(e) => setTexto(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); enviar() } }} />
        <button type="submit" className="ik-chat__enviar" disabled={!texto.trim() || enviando} aria-label="Enviar">
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M4 12 20 4l-6 16-2.5-6.5z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" /></svg>
        </button>
      </form>
    </section>
  )
}

function Datos({ ficha, setFicha, sesion, alSalir }: { ficha: Ficha | null; setFicha: (f: Ficha) => void; sesion: SesionCliente; alSalir: () => void }) {
  const [d, setD] = useState({ nombre: ficha?.nombre ?? '', telefono: ficha?.telefono ?? '', direccion: ficha?.direccion ?? '', referencia: ficha?.referencia ?? '' })
  const [msg, setMsg] = useState<{ t: 'ok' | 'error'; m: string } | null>(null)
  const [clave, setClave] = useState({ a: '', b: '' })
  const [msgClave, setMsgClave] = useState<{ t: 'ok' | 'error'; m: string } | null>(null)
  const [guardando, setGuardando] = useState(false)

  const guardar = async (e: FormEvent) => {
    e.preventDefault()
    if (!ficha) return
    if (d.nombre.trim().length < 3) return setMsg({ t: 'error', m: 'Escribe tu nombre y apellido.' })
    if (digitos(d.telefono) < 10 || digitos(d.telefono) > 13) return setMsg({ t: 'error', m: 'Revisa el teléfono, por ejemplo 0412 123 4567.' })
    if (d.direccion.trim().length < 6) return setMsg({ t: 'error', m: 'Escribe tu dirección de entrega.' })
    setGuardando(true)
    try {
      setFicha(await guardarFicha(ficha.id, { ...d, referencia: d.referencia.trim() || null }))
      setMsg({ t: 'ok', m: 'Listo, guardamos tus datos.' })
    } catch (err) {
      if ((err as Error).message === 'sesion') return alSalir()
      setMsg({ t: 'error', m: (err as Error).message })
    } finally { setGuardando(false) }
  }
  const nuevaClave = async (e: FormEvent) => {
    e.preventDefault()
    const err = errClave(clave.a) || (clave.a !== clave.b ? 'Las contraseñas no coinciden.' : '')
    if (err) return setMsgClave({ t: 'error', m: err })
    try {
      await cambiarClave(leerSesion() ?? sesion, clave.a)
      setClave({ a: '', b: '' })
      setMsgClave({ t: 'ok', m: 'Tu contraseña se cambió.' })
    } catch (er) { setMsgClave({ t: 'error', m: (er as Error).message }) }
  }

  return (
    <div className="ik-datos2 ik-cambio">
      <form className="ik-form ik-marco ik-escena" onSubmit={guardar} noValidate>
        <h2 className="ik-form__t">Tus <em>datos</em></h2>
        <Campo etiqueta="Correo electrónico" obligatorio ayuda="Para cambiar tu correo, escríbenos por el chat.">
          <input value={ficha?.correo ?? sesion.email} readOnly aria-readonly="true" />
        </Campo>
        <Campo etiqueta="Nombre y apellido" obligatorio>
          <input value={d.nombre} onChange={(e) => setD({ ...d, nombre: e.target.value })} autoComplete="name" maxLength={60} />
        </Campo>
        <Campo etiqueta="Teléfono (WhatsApp)" obligatorio>
          <input type="tel" value={d.telefono} onChange={(e) => setD({ ...d, telefono: e.target.value })} autoComplete="tel" maxLength={20} />
        </Campo>
        <Campo etiqueta="Dirección de entrega" obligatorio>
          <input value={d.direccion} onChange={(e) => setD({ ...d, direccion: e.target.value })} autoComplete="street-address" maxLength={200} />
        </Campo>
        <Campo etiqueta="Punto de referencia">
          <input value={d.referencia} onChange={(e) => setD({ ...d, referencia: e.target.value })} maxLength={160} />
        </Campo>
        {msg && <Aviso tipo={msg.t}>{msg.m}</Aviso>}
        <button type="submit" className="ik-btn ik-btn--solid" disabled={guardando || !ficha}>{guardando ? 'Guardando…' : 'Guardar cambios'}</button>
      </form>

      <div className="ik-datos2__col">
        <form className="ik-form ik-marco ik-escena" onSubmit={nuevaClave} noValidate>
          <h2 className="ik-form__t">Cambiar <em>contraseña</em></h2>
          <Campo etiqueta="Nueva contraseña" obligatorio ayuda="Mínimo 8 caracteres, con letras y números.">
            <Clave value={clave.a} onChange={(a) => setClave({ ...clave, a })} autoComplete="new-password" />
          </Campo>
          <Campo etiqueta="Repite la contraseña" obligatorio>
            <Clave value={clave.b} onChange={(b) => setClave({ ...clave, b })} autoComplete="new-password" />
          </Campo>
          {msgClave && <Aviso tipo={msgClave.t}>{msgClave.m}</Aviso>}
          <button type="submit" className="ik-btn">Cambiar contraseña</button>
        </form>
        <div className="ik-form ik-marco ik-escena">
          <h2 className="ik-form__t">Cerrar <em>sesión</em></h2>
          <p className="ik-form__sub">Sales de tu cuenta en este dispositivo. Tus compras y tu cashback quedan guardados.</p>
          <button type="button" className="ik-btn" onClick={alSalir}>Cerrar sesión</button>
        </div>
      </div>
    </div>
  )
}

function NuevaClave({ sesion, listo }: { sesion: SesionCliente; listo: () => void }) {
  const [c, setC] = useState({ a: '', b: '' })
  const [error, setError] = useState('')
  const enviar = async (e: FormEvent) => {
    e.preventDefault()
    const err = errClave(c.a) || (c.a !== c.b ? 'Las contraseñas no coinciden.' : '')
    if (err) return setError(err)
    try { await cambiarClave(sesion, c.a); listo() } catch (er) { setError((er as Error).message) }
  }
  return (
    <form className="ik-form ik-marco ik-nuevaclave ik-cambio" onSubmit={enviar} noValidate>
      <h2 className="ik-form__t">Crea tu contraseña <em>nueva</em></h2>
      <div className="ik-form__dos">
        <Campo etiqueta="Nueva contraseña" obligatorio ayuda="Mínimo 8 caracteres, con letras y números.">
          <Clave value={c.a} onChange={(a) => setC({ ...c, a })} autoComplete="new-password" id="nueva-clave" />
        </Campo>
        <Campo etiqueta="Repite la contraseña" obligatorio>
          <Clave value={c.b} onChange={(b) => setC({ ...c, b })} autoComplete="new-password" />
        </Campo>
      </div>
      {error && <Aviso>{error}</Aviso>}
      <button type="submit" className="ik-btn ik-btn--solid">Guardar contraseña</button>
    </form>
  )
}

function MisResenas({ resenas, setResenas, alSalir }: {
  resenas: MiResena[] | null; setResenas: (f: (l: MiResena[] | null) => MiResena[] | null) => void; alSalir: () => void
}) {
  const [error, setError] = useState('')
  const borrar = async (r: MiResena) => {
    if (!window.confirm('¿Borrar esta reseña? Si ya estaba publicada, deja de verse en la página.')) return
    setError('')
    try {
      await borrarResena(r.id)
      setResenas((l) => (l ?? []).filter((x) => x.id !== r.id))
    } catch (e) {
      if ((e as Error).message === 'sesion') return alSalir()
      setError((e as Error).message)
    }
  }
  return (
    <section className="ik-ultimas ik-mresenas ik-marco ik-cambio" aria-labelledby="mres-t">
      <div className="ik-ultimas__h">
        <h2 id="mres-t">Tus reseñas</h2>
        {!!resenas?.length && <a className="ik-link" href="./resenas.html#dejar">Escribir otra</a>}
      </div>
      {error && <Aviso>{error}</Aviso>}
      {resenas === null ? (
        <p className="ik-vacio">Las reseñas con cuenta aún no están activas.</p>
      ) : resenas.length ? (
        <ul className="ik-mresenas__l ik-cascada">
          {resenas.map((r) => (
            <li key={r.id} className="ik-mresena">
              <div className="ik-mresena__h">
                <Estrellas valor={r.estrellas} />
                <span className={`ik-estado${r.aprobada ? ' is-ok' : ''}`}>{r.aprobada ? 'Publicada' : 'En revisión'}</span>
              </div>
              <p className="ik-mresena__t">{r.texto}</p>
              <p className="ik-mresena__m">
                <span>{r.nombre}{r.ramo && ` · ${r.ramo}`} · {fechaCorta(r.creado)}</span>
                <button type="button" className="ik-mresena__b" onClick={() => borrar(r)}>Borrar</button>
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <div className="ik-mresenas__vacio">
          <p className="ik-vacio">Aún no has dejado reseñas. Si ya recibiste uno de nuestros ramos, cuéntanos cómo te fue.</p>
          <a className="ik-btn ik-btn--solid" href="./resenas.html#dejar">Escribir mi reseña <Flecha dir="e" /></a>
        </div>
      )}
      <p className="ik-mresenas__nota">Tus reseñas se ven en la página cuando {MARCA.nombre} las revisa. Aquí ves su estado.</p>
    </section>
  )
}

function Area({ sesion, alSalir, bienvenida, recuperando }: { sesion: SesionCliente; alSalir: () => void; bienvenida: string; recuperando: boolean }) {
  const [pestana, setPestana] = useState<Pestana>(() => {
    const h = location.hash.slice(1) as Pestana
    return PESTANAS.some(([p]) => p === h) ? h : 'resumen'
  })
  const [ficha, setFicha] = useState<Ficha | null>(null)
  const [compras, setCompras] = useState<Compra[]>([])
  const [mensajes, setMensajesRaw] = useState<Mensaje[]>([])
  const [resenas, setResenas] = useState<MiResena[] | null>([])
  const [pct, setPct] = useState(5)
  const [cargado, setCargado] = useState(false)
  const [error, setError] = useState('')
  const [nueva, setNueva] = useState(recuperando)
  const [toast, setToast] = useState(bienvenida)
  const setMensajes = useCallback((f: (m: Mensaje[]) => Mensaje[]) => setMensajesRaw(f), [])

  const ir = (p: Pestana) => {
    setPestana(p)
    history.replaceState(null, '', p === 'resumen' ? location.pathname : `#${p}`)
    document.getElementById('area')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const fallo = useCallback((e: unknown) => {
    if ((e as Error).message === 'sesion') alSalir()
    else setError((e as Error).message)
  }, [alSalir])

  useEffect(() => {
    Promise.all([miFicha(sesion.id), misCompras(), misMensajes(), porcentajeCashback()])
      .then(([f, c, m, p]) => { setFicha(f); setCompras(c); setMensajesRaw(m); setPct(p); setCargado(true) })
      .catch(fallo)
    // las reseñas van aparte: si su tabla aún no está lista, el resto de la cuenta funciona igual
    misResenas(sesion.id).then(setResenas).catch(() => setResenas(null))
  }, [sesion.id, fallo])

  // con los datos listos (o con un error que mostrar) se cierra la flor de carga
  useEffect(() => { if (cargado || error) avisarLista() }, [cargado, error])

  // el chat se revisa más seguido cuando está abierto; con la pestaña del navegador oculta, no se pide nada
  useEffect(() => {
    if (!cargado) return
    const cada = pestana === 'chat' ? 6000 : 25000
    const t = window.setInterval(() => {
      if (document.hidden) return
      misMensajes().then((m) => setMensajesRaw((prev) => {
        const temporales = prev.filter((x) => x.id < 0)
        return [...m, ...temporales]
      })).catch(() => {})
    }, cada)
    return () => window.clearInterval(t)
  }, [cargado, pestana])

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(''), 3600)
    return () => clearTimeout(t)
  }, [toast])

  const noLeidos = mensajes.filter((m) => m.de === 'ikorart' && !m.leido).length
  const nombre = ficha?.nombre.split(' ')[0] ?? ''
  const saldo = useMemo(() => saldoDe(compras), [compras])

  return (
    <>
      <section className="ik-sec ik-sec--portada" aria-label="Mi cuenta">
        <Portada titulo={<>Hola{nombre ? ',' : ''} <em>{nombre || 'de nuevo'}</em></>}>
          <p>Aquí están tus compras, tu cashback y tu chat con {MARCA.nombre}.</p>
          {cargado && <p className="ik-intro__hora">Tienes <strong>{dinero(saldo)}</strong> de cashback disponible.</p>}
        </Portada>
      </section>

      <section id="area" className="ik-sec ik-area" aria-label="Tu cuenta">
        {nueva && <NuevaClave sesion={sesion} listo={() => { setNueva(false); setToast('Tu contraseña nueva quedó guardada.') }} />}
        <nav className="ik-ctabs ik-escena" aria-label="Secciones de tu cuenta">
          {PESTANAS.map(([id, n]) => (
            <button key={id} type="button" aria-pressed={pestana === id} onClick={() => ir(id)}>
              {n}{id === 'chat' && noLeidos > 0 && <span className="ik-ctabs__b" aria-label={`${noLeidos} sin leer`}>{noLeidos}</span>}
            </button>
          ))}
        </nav>

        {error && <Aviso>{error}</Aviso>}
        {!cargado && !error && <p className="ik-vacio ik-cargando-cuenta">Cargando tu cuenta…</p>}
        {cargado && !ficha && (
          <Aviso>No encontramos tus datos de cliente. Escríbenos por el chat y lo resolvemos.</Aviso>
        )}
        {cargado && pestana === 'resumen' && <Resumen ficha={ficha} compras={compras} pct={pct} ir={ir} />}
        {cargado && pestana === 'compras' && (
          <section className="ik-ultimas ik-marco ik-cambio" aria-labelledby="todas-t">
            <div className="ik-ultimas__h">
              <h2 id="todas-t">Tus compras</h2>
              <span className="ik-ultimas__tot">{compras.length} {compras.length === 1 ? 'compra' : 'compras'}</span>
            </div>
            {compras.length
              ? <ListaCompras compras={compras} />
              : <p className="ik-vacio">Aún no hay compras registradas. Cuando hagas un pedido, {MARCA.nombre} lo anota aquí y suma tu cashback.</p>}
          </section>
        )}
        {cargado && pestana === 'chat' && <Chat ficha={ficha} mensajes={mensajes} setMensajes={setMensajes} id={sesion.id} alSalir={alSalir} />}
        {cargado && pestana === 'resenas' && <MisResenas resenas={resenas} setResenas={setResenas} alSalir={alSalir} />}
        {cargado && pestana === 'datos' && <Datos ficha={ficha} setFicha={setFicha} sesion={sesion} alSalir={alSalir} />}
      </section>
      {toast && <p className="ik-toast" role="status"><span>{toast}</span></p>}
    </>
  )
}

/* ---------------------------------------------------------------- página */
export default function Cuenta() {
  const [estado] = useState(() => {
    const e = leerEnlace()
    if (e && 'error' in e) return { sesion: leerSesion(), aviso: e.error, bienvenida: '', recuperando: false }
    if (e && 'sesion' in e) return { sesion: e.sesion, aviso: '', bienvenida: e.tipo === 'signup' ? '¡Listo! Tu cuenta está activa.' : '', recuperando: e.tipo === 'recovery' }
    return { sesion: leerSesion(), aviso: '', bienvenida: '', recuperando: false }
  })
  const [sesion, setSesion] = useState<SesionCliente | null>(estado.sesion)
  const [destino] = useState(destinoAlEntrar)
  const [aviso, setAviso] = useState(estado.aviso || (destino?.startsWith('./resenas') ? 'Inicia sesión para dejar tu reseña.' : ''))

  // si ya tiene sesión y venía de otra página (p. ej. reseñas), lo devolvemos allí
  useEffect(() => { if (estado.sesion && destino) location.replace(destino) }, [estado.sesion, destino])

  const alSalir = useCallback(() => {
    salir()
    setSesion(null)
    setAviso('')
    window.scrollTo({ top: 0 })
  }, [])

  return (
    <Pagina id="cuenta">
      {sesion
        ? <Area key={sesion.id} sesion={sesion} alSalir={alSalir} bienvenida={estado.bienvenida || ''} recuperando={estado.recuperando} />
        : <Acceso aviso={aviso} alEntrar={(s) => {
            if (destino) { location.href = destino; return }
            mostrarCarga('Abriendo tu cuenta')
            setSesion(s)
            window.scrollTo({ top: 0 })
          }} />}
    </Pagina>
  )
}
