/* Cuenta del cliente: registro, inicio de sesión y datos (compras, cashback y chat) en Supabase. */
import { JARDIN } from './ikorart.config'

const API = JARDIN.url
const base = { apikey: JARDIN.clave, 'Content-Type': 'application/json' }
const CLAVE = 'ikorart:cliente'
/** A dónde vuelven los enlaces de confirmación y de cambio de clave que llegan por correo. */
const volver = () => `${location.origin}${location.pathname.replace(/[^/]*$/, '')}cuenta.html`

export type SesionCliente = { access_token: string; refresh_token: string; expires_at: number; email: string; id: string }
export type Ficha = { id: string; nombre: string; correo: string; telefono: string; direccion: string; referencia: string | null; creado: string }
export type Compra = { id: number; fecha: string; detalle: string; monto: number; metodo: string | null; cashback: number; canje: number }
export type Mensaje = { id: number; creado: string; de: 'cliente' | 'ikorart'; texto: string; leido: boolean }
export type Registro = { nombre: string; correo: string; telefono: string; direccion: string; referencia: string; clave: string }

export const cuentasActivas = Boolean(API && JARDIN.clave)

/* ------------------------------------------------------------------ sesión */
const idDe = (token: string) => {
  try { return JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).sub as string } catch { return '' }
}
const aSesion = (j: { access_token: string; refresh_token: string; expires_in?: number; user?: { email?: string } }): SesionCliente => ({
  access_token: j.access_token,
  refresh_token: j.refresh_token,
  expires_at: Date.now() + (j.expires_in ?? 3600) * 1000,
  email: j.user?.email ?? '',
  id: idDe(j.access_token),
})

export function leerSesion(): SesionCliente | null {
  try { return JSON.parse(localStorage.getItem(CLAVE) || sessionStorage.getItem(CLAVE) || 'null') } catch { return null }
}
export function guardarSesion(s: SesionCliente | null, recordar = true) {
  try {
    localStorage.removeItem(CLAVE)
    sessionStorage.removeItem(CLAVE)
    if (s) (recordar ? localStorage : sessionStorage).setItem(CLAVE, JSON.stringify(s))
  } catch { /* nada */ }
  window.dispatchEvent(new Event('ik:cuenta'))
}
const recordada = () => { try { return localStorage.getItem(CLAVE) != null } catch { return false } }

/** Traduce los errores de Supabase a frases claras. */
function traducir(j: Record<string, unknown>, status: number): string {
  const t = String(j.error_description || j.msg || j.message || j.error || '')
  if (/invalid login credentials/i.test(t)) return 'Correo o contraseña incorrectos.'
  if (/email not confirmed/i.test(t)) return 'Aún no confirmas tu correo. Abre el enlace que te enviamos (revisa también spam).'
  if (/already (registered|been registered)|user already exists/i.test(t)) return 'Ese correo ya tiene una cuenta. Inicia sesión o recupera tu contraseña.'
  if (/signups? not allowed|signup.*disabled/i.test(t)) return 'El registro de clientes aún no está activo. Escríbenos por WhatsApp.'
  if (/password.*(at least|short|weak)|weak.?password/i.test(t)) return 'La contraseña es muy débil: usa al menos 8 caracteres con letras y números.'
  if (/rate limit|too many|security purposes/i.test(t) || status === 429) return 'Hiciste muchos intentos seguidos. Espera un minuto y vuelve a intentar.'
  if (/invalid.*email|email.*invalid/i.test(t)) return 'Ese correo no parece válido.'
  if (/same.*password|different from the old/i.test(t)) return 'La nueva contraseña debe ser distinta de la anterior.'
  if (/database error saving new user/i.test(t)) return 'No pudimos guardar tus datos. Revisa el teléfono y la dirección e intenta de nuevo.'
  if (/does not exist|schema cache|not find/i.test(t) || status === 404) return 'Las cuentas de clientes aún no están activas. Escríbenos por WhatsApp.'
  return t || 'Algo salió mal. Intenta de nuevo.'
}
async function auth(ruta: string, body: unknown, token?: string, metodo = 'POST') {
  const r = await fetch(`${API}/auth/v1/${ruta}`, {
    method: metodo,
    headers: { ...base, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  }).catch(() => null)
  if (!r) throw new Error('Sin conexión. Revisa tu internet e intenta de nuevo.')
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(traducir(j, r.status))
  return j
}

export async function entrar(correo: string, clave: string, recordar: boolean) {
  const s = aSesion(await auth('token?grant_type=password', { email: correo.trim().toLowerCase(), password: clave }))
  guardarSesion(s, recordar)
  return s
}

/** Crea la cuenta. Si Supabase pide confirmar el correo, devuelve null (llega un enlace). */
export async function registrarse(d: Registro): Promise<SesionCliente | null> {
  const j = await auth(`signup?redirect_to=${encodeURIComponent(volver())}`, {
    email: d.correo.trim().toLowerCase(),
    password: d.clave,
    data: { nombre: d.nombre.trim(), telefono: d.telefono.trim(), direccion: d.direccion.trim(), referencia: d.referencia.trim() },
  })
  if (j.access_token) {
    const s = aSesion(j)
    guardarSesion(s)
    return s
  }
  // un correo ya registrado y sin confirmar vuelve sin identidades: avisamos igual que si existiera
  if (Array.isArray(j.identities) && j.identities.length === 0) throw new Error(traducir({ msg: 'already registered' }, 400))
  return null
}

export const recuperar = (correo: string) =>
  auth(`recover?redirect_to=${encodeURIComponent(volver())}`, { email: correo.trim().toLowerCase() })

export async function cambiarClave(s: SesionCliente, nueva: string) {
  await auth('user', { password: nueva }, s.access_token, 'PUT')
}

export async function salir() {
  const s = leerSesion()
  guardarSesion(null)
  if (s) fetch(`${API}/auth/v1/logout`, { method: 'POST', headers: { ...base, Authorization: `Bearer ${s.access_token}` } }).catch(() => {})
}

/**
 * Al volver desde el enlace del correo, Supabase deja la sesión en el #hash.
 * Devuelve qué pasó (confirmación de registro o cambio de clave) y limpia la dirección.
 */
export function leerEnlace(): { tipo: 'signup' | 'recovery' | 'otro'; sesion: SesionCliente } | { error: string } | null {
  const h = new URLSearchParams(location.hash.replace(/^#/, ''))
  const limpiar = () => history.replaceState(null, '', location.pathname + location.search)
  if (h.get('error_description') || h.get('error')) {
    limpiar()
    const d = h.get('error_description') || ''
    return { error: /expired|invalid/i.test(d) ? 'Ese enlace ya venció. Pide uno nuevo.' : d || 'No pudimos abrir ese enlace.' }
  }
  const at = h.get('access_token'), rt = h.get('refresh_token')
  if (!at || !rt) return null
  limpiar()
  const tipo = h.get('type')
  const sesion: SesionCliente = { access_token: at, refresh_token: rt, expires_at: Date.now() + Number(h.get('expires_in') || 3600) * 1000, email: '', id: idDe(at) }
  try { sesion.email = JSON.parse(atob(at.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).email ?? '' } catch { /* nada */ }
  guardarSesion(sesion)
  return { tipo: tipo === 'signup' || tipo === 'recovery' ? tipo : 'otro', sesion }
}

/* ------------------------------------------------------------------ datos */
let renovando: Promise<SesionCliente | null> | null = null
async function renovar(s: SesionCliente): Promise<SesionCliente | null> {
  renovando ??= (async () => {
    try {
      const n = aSesion(await auth('token?grant_type=refresh_token', { refresh_token: s.refresh_token }))
      guardarSesion(n, recordada())
      return n
    } catch {
      guardarSesion(null)
      return null
    } finally {
      setTimeout(() => { renovando = null }, 0)
    }
  })()
  return renovando
}

/** Petición con la sesión del cliente; renueva el token si venció. Sin sesión válida lanza 'sesion'. */
export async function pedir(ruta: string, init: RequestInit = {}): Promise<Response> {
  let s = leerSesion()
  if (!s) throw new Error('sesion')
  if (s.expires_at - Date.now() < 60_000) s = await renovar(s)
  if (!s) throw new Error('sesion')
  const hacer = (t: string) => fetch(`${API}${ruta}`, { ...init, headers: { ...base, Authorization: `Bearer ${t}`, ...(init.headers ?? {}) } })
  let r = await hacer(s.access_token)
  if (r.status === 401) {
    const n = await renovar(s)
    if (!n) throw new Error('sesion')
    r = await hacer(n.access_token)
  }
  return r
}
async function leer<T>(ruta: string): Promise<T> {
  const r = await pedir(ruta)
  if (!r.ok) throw new Error(traducir(await r.json().catch(() => ({})), r.status))
  return r.json()
}

export const miFicha = async (id: string) => (await leer<Ficha[]>(`/rest/v1/clientes?id=eq.${id}&select=*`))[0] ?? null
export const misCompras = () => leer<Compra[]>('/rest/v1/compras?select=id,fecha,detalle,monto,metodo,cashback,canje&order=fecha.desc,id.desc')
export const misMensajes = () => leer<Mensaje[]>('/rest/v1/mensajes?select=id,creado,de,texto,leido&order=creado.asc,id.asc&limit=500')
export async function porcentajeCashback(): Promise<number> {
  const r = await fetch(`${API}/rest/v1/ajustes?clave=eq.cashback_pct&select=valor`, { headers: base }).catch(() => null)
  const j = r?.ok ? await r.json().catch(() => []) : []
  return Number(j[0]?.valor ?? 5)
}
export const saldoDe = (c: Compra[]) => Math.max(0, c.reduce((a, x) => a + Number(x.cashback || 0) - Number(x.canje || 0), 0))

export async function guardarFicha(id: string, d: Pick<Ficha, 'nombre' | 'telefono' | 'direccion' | 'referencia'>) {
  const r = await pedir(`/rest/v1/clientes?id=eq.${id}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(d) })
  if (!r.ok) throw new Error(traducir(await r.json().catch(() => ({})), r.status))
  return ((await r.json()) as Ficha[])[0]
}
export async function enviarMensaje(id: string, texto: string): Promise<Mensaje> {
  const r = await pedir('/rest/v1/mensajes', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ cliente_id: id, de: 'cliente', texto }) })
  if (!r.ok) throw new Error(traducir(await r.json().catch(() => ({})), r.status))
  return ((await r.json()) as Mensaje[])[0]
}
export const marcarLeidos = () =>
  pedir('/rest/v1/mensajes?de=eq.ikorart&leido=eq.false', { method: 'PATCH', body: JSON.stringify({ leido: true }) }).catch(() => null)

/** Para los pedidos por WhatsApp: si el cliente tiene sesión, el mensaje dice con qué cuenta pidió. */
export function lineaCuenta(): string | false {
  const s = leerSesion()
  return s?.email ? `Cliente registrado: ${s.email}` : false
}

/* ---------------------------------------------------------------- reseñas */
export type MiResena = { id: number; creado: string; nombre: string; estrellas: number; texto: string; ramo: string | null; aprobada: boolean }

export const misResenas = (id: string) =>
  leer<MiResena[]>(`/rest/v1/resenas?select=id,creado,nombre,estrellas,texto,ramo,aprobada&cliente_id=eq.${id}&order=creado.desc`)

/** Deja una reseña con la sesión del cliente. Llega sin publicar hasta que Ikorart la apruebe. */
export async function dejarResena(d: { nombre: string; estrellas: number; texto: string; ramo: string | null }) {
  const r = await pedir('/rest/v1/resenas', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(d) })
  if (!r.ok) {
    const j = await r.json().catch(() => ({}))
    const t = String(j.message || '')
    if (/Inicia sesión|Ya dejaste|Demasiadas/.test(t)) throw new Error(t)
    if (r.status === 401 || r.status === 403) throw new Error('Inicia sesión para dejar tu reseña.')
    throw new Error('No pudimos enviar tu reseña. Intenta de nuevo en un rato.')
  }
}

export async function borrarResena(id: number) {
  const r = await pedir(`/rest/v1/resenas?id=eq.${id}`, { method: 'DELETE' })
  if (!r.ok) throw new Error(traducir(await r.json().catch(() => ({})), r.status))
}

/** Nombre corto para firmar una reseña: «Andrea Pérez» → «Andrea P.». */
export const firma = (nombre: string) => {
  const [n, a] = nombre.trim().split(/\s+/)
  return a ? `${n} ${a[0].toUpperCase()}.` : n ?? ''
}

/** Página a la que vuelve el cliente después de entrar (cuenta.html?volver=resenas). Solo páginas del sitio. */
const DESTINOS: Record<string, string> = { resenas: './resenas.html#dejar', catalogo: './catalogo.html', pagos: './pagos.html' }
export const destinoAlEntrar = () => DESTINOS[new URLSearchParams(location.search).get('volver') ?? ''] ?? null
