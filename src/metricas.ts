/**
 * Métricas privadas de Ikorart (solo para el panel ejecutivo).
 *
 * Cada visita y cada acción importante (abrir un ramo, pulsar WhatsApp, enviar un pedido,
 * sembrar una palabra) se guarda como una fila en la tabla `visitas` de Supabase.
 * Los envíos se hacen en segundo plano (requestIdleCallback + fetch keepalive), así que
 * nunca frenan la página. La IP y el país los pone la base de datos, no el navegador
 * (ver supabase/metricas.sql). Quien abre el panel queda excluido de las métricas.
 */
import { JARDIN, METRICAS } from './ikorart.config'

export type Evento = 'vista' | 'catalogo' | 'ramo' | 'whatsapp' | 'pedido' | 'siembra' | 'instagram' | 'compartir' | 'resena'

const VIS_KEY = 'ikorart:visitante'
const SES_KEY = 'ikorart:sesion'
export const EXCLUIR_KEY = 'ikorart:no-metricas'

const activas = () => {
  if (!METRICAS.activas || !JARDIN.url || !JARDIN.clave) return false
  try {
    if (localStorage.getItem(EXCLUIR_KEY)) return false
  } catch { /* sin almacenamiento */ }
  return true
}

const nuevoId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`

function idGuardado(storage: Storage | undefined, clave: string) {
  try {
    if (!storage) return nuevoId()
    let v = storage.getItem(clave)
    if (!v) {
      v = nuevoId()
      storage.setItem(clave, v)
    }
    return v
  } catch {
    return nuevoId()
  }
}

/** Dispositivo, navegador y sistema a partir del user agent (aproximado, sin librerías). */
function equipo() {
  const ua = navigator.userAgent
  const dispositivo = /iPad|Tablet/i.test(ua) ? 'Tablet' : /Mobi|Android|iPhone/i.test(ua) ? 'Móvil' : 'Escritorio'
  const navegador = /Instagram/i.test(ua) ? 'Instagram'
    : /FBAN|FBAV/i.test(ua) ? 'Facebook'
    : /Edg\//.test(ua) ? 'Edge'
    : /OPR\/|Opera/.test(ua) ? 'Opera'
    : /SamsungBrowser/.test(ua) ? 'Samsung'
    : /Firefox|FxiOS/.test(ua) ? 'Firefox'
    : /Chrome|CriOS/.test(ua) ? 'Chrome'
    : /Safari/.test(ua) ? 'Safari' : 'Otro'
  const sistema = /Android/.test(ua) ? 'Android'
    : /iPhone|iPad|iPod/.test(ua) ? 'iOS'
    : /Windows/.test(ua) ? 'Windows'
    : /Mac OS X/.test(ua) ? 'macOS'
    : /Linux/.test(ua) ? 'Linux' : 'Otro'
  return { dispositivo, navegador, sistema }
}

function origen() {
  const p = new URLSearchParams(location.search)
  const utm = p.get('utm_source')
  if (utm) return utm.slice(0, 60)
  try {
    if (!document.referrer) return 'Directo'
    const host = new URL(document.referrer).hostname.replace(/^www\./, '')
    if (host === location.hostname) return 'Interno'
    if (/instagram/.test(host)) return 'Instagram'
    if (/facebook|fb\./.test(host)) return 'Facebook'
    if (/google\./.test(host)) return 'Google'
    if (/whatsapp|wa\.me/.test(host)) return 'WhatsApp'
    return host.slice(0, 60)
  } catch {
    return 'Directo'
  }
}

/** Nombre de la página según el archivo: /catalogo o catalogo.html → catalogo; la raíz → inicio. */
const pagina = () => location.pathname.split('/').pop()?.replace(/\.html$/, '').replace(/^index$/, '') || 'inicio'

const enIdle = (fn: () => void) => {
  const ric = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback
  if (ric) ric(fn, { timeout: 4000 })
  else setTimeout(fn, 1200)
}

/** Registra un evento. Nunca lanza errores ni bloquea la interfaz. */
export function registrar(evento: Evento, dato?: Record<string, string | number | boolean | null | undefined>) {
  if (typeof window === 'undefined' || !activas()) return
  // se capturan ahora (la página puede cambiar al abrir WhatsApp), se envían cuando el navegador esté libre
  const fila = {
    visitante: idGuardado(localStorage, VIS_KEY),
    sesion: idGuardado(sessionStorage, SES_KEY),
    pagina: pagina(),
    evento,
    dato: dato ?? null,
    origen: origen(),
    ...equipo(),
    idioma: (navigator.language || '').slice(0, 20),
    zona_horaria: (Intl.DateTimeFormat().resolvedOptions().timeZone || '').slice(0, 60),
    pantalla: `${screen.width}x${screen.height}`,
  }
  const enviar = () => {
    try {
      fetch(`${JARDIN.url}/rest/v1/visitas`, {
        method: 'POST',
        keepalive: true,
        headers: {
          apikey: JARDIN.clave,
          Authorization: `Bearer ${JARDIN.clave}`,
          'Content-Type': 'application/json',
          Prefer: 'return=minimal',
        },
        body: JSON.stringify(fila),
      }).catch(() => { /* sin red o tabla aún no creada: se ignora */ })
    } catch { /* nada */ }
  }
  // lo que ocurre justo antes de salir hacia WhatsApp se envía ya (keepalive lo completa)
  if (evento === 'pedido' || evento === 'whatsapp') enviar()
  else enIdle(enviar)
}

/** Vista de página: una por carga. */
export function registrarVista() {
  if (typeof window === 'undefined') return
  if (document.readyState === 'complete') registrar('vista')
  else window.addEventListener('load', () => registrar('vista'), { once: true })
}
