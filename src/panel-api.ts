/* Sesión del administrador y llamadas a Supabase que usa el panel privado. */
import { JARDIN } from './ikorart.config'

export const SES_KEY = 'ikorart:panel'
export const TZ = 'America/Caracas'
/** En panel.ikorart.com y pedidos.ikorart.com la API se pide al propio dominio (Nginx la reenvía a la base de datos). */
export const API = /^(panel|pedidos)\./.test(location.hostname) ? location.origin : JARDIN.url
export const base = { apikey: JARDIN.clave, 'Content-Type': 'application/json' }

export type Sesion = { access_token: string; refresh_token: string; expires_at: number; email: string }


/* ----------------------------------------------------------- autenticación */
export async function pedirToken(body: Record<string, string>, tipo: 'password' | 'refresh_token'): Promise<Sesion> {
  const r = await fetch(`${API}/auth/v1/token?grant_type=${tipo}`, { method: 'POST', headers: base, body: JSON.stringify(body) })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j.error_description || j.msg || 'No se pudo iniciar sesión.')
  return { access_token: j.access_token, refresh_token: j.refresh_token, expires_at: Date.now() + (j.expires_in ?? 3600) * 1000, email: j.user?.email ?? '' }
}
/** Pregunta a la base de datos si esta sesión es la del administrador (función es_admin de metricas.sql). */
export async function esAdmin(token: string): Promise<boolean> {
  const r = await fetch(`${API}/rest/v1/rpc/es_admin`, { method: 'POST', headers: { ...base, Authorization: `Bearer ${token}` }, body: '{}' }).catch(() => null)
  if (!r?.ok) return false
  return (await r.json().catch(() => false)) === true
}
export const NO_ADMIN = 'Esta cuenta no es de administrador.'
export const leerSesion = (): Sesion | null => {
  try { return JSON.parse(sessionStorage.getItem(SES_KEY) || 'null') } catch { return null }
}
export const guardarSesion = (s: Sesion | null) => {
  try {
    if (s) sessionStorage.setItem(SES_KEY, JSON.stringify(s))
    else sessionStorage.removeItem(SES_KEY)
  } catch { /* nada */ }
}


/** Petición con la sesión del administrador; si el token venció, lo renueva una vez y reintenta. */
export type Pedir = (ruta: string, init?: RequestInit) => Promise<Response>
export function crearPedir(sesion: Sesion, renovar: () => Promise<Sesion | null>, onSalir: () => void): Pedir {
  return async (ruta, init = {}) => {
    const hacer = (t: string) => fetch(`${API}${ruta}`, { ...init, headers: { ...base, Authorization: `Bearer ${t}`, ...init.headers } })
    let r = await hacer(sesion.access_token)
    if (r.status === 401) {
      const n = await renovar()
      if (!n) { onSalir(); return r }
      r = await hacer(n.access_token)
    }
    return r
  }
}

/** Mensaje claro cuando falta ejecutar el SQL del catálogo y las reseñas. */
export async function errorSupabase(r: Response, tabla: string): Promise<string> {
  const j = await r.json().catch(() => ({}))
  const txt = JSON.stringify(j)
  if (r.status === 404 || new RegExp(tabla).test(txt) && /does not exist|schema cache|not find/i.test(txt))
    return 'Falta crear las tablas: ejecuta supabase/catalogo-resenas.sql en Supabase (SQL Editor).'
  if (r.status === 401 || r.status === 403) return 'Sin permiso: vuelve a iniciar sesión con el usuario administrador.'
  return j.message || 'Algo salió mal al guardar. Intenta de nuevo.'
}
