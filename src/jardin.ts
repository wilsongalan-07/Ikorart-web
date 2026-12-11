/**
 * Jardín compartido: las dedicatorias que siembra cualquier visitante se suman a la misma flor.
 *
 * Con Supabase configurado (JARDIN.url y JARDIN.clave en ikorart.config.ts) las palabras se guardan
 * en la tabla `dedicatorias` y todos las ven. La base de datos se reinicia sola al llegar a
 * JARDIN.limite palabras (ver supabase/jardin.sql). Sin configurar, la flor guarda las
 * dedicatorias solo en este navegador, como antes.
 */
import { JARDIN } from './ikorart.config'

export type Dedicatoria = { id: number; texto: string }

const LOCAL_KEY = 'ikorart:dedicatorias'
const ULTIMA_KEY = 'ikorart:ultima-siembra'
export const MAX_LARGO = 40
const ESPERA_MS = 8000 // una dedicatoria cada 8 s por visitante

export const jardinCompartido = Boolean(JARDIN.url && JARDIN.clave)

/* Filtro básico: el jardín es público, así que no se siembran insultos ni enlaces. */
const VETADAS = [
  'mierda', 'puta', 'puto', 'coño', 'cono', 'verga', 'marico', 'marica', 'mamaguevo', 'mamahuevo',
  'pendejo', 'pendeja', 'carajo', 'joder', 'gonorrea', 'malparido', 'hijueputa', 'perra', 'zorra',
  'culo', 'pinga', 'cabron', 'cabrón', 'idiota', 'imbecil', 'imbécil', 'estupido', 'estúpido',
  'fuck', 'shit', 'bitch', 'nazi',
]
export const normal = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
export const VETADAS_N = VETADAS.map(normal)

export function revisar(texto: string): string | null {
  const t = texto.replace(/\s+/g, ' ').trim()
  if (!t) return 'Escribe una palabra o una frase corta.'
  if (t.length > MAX_LARGO) return `Máximo ${MAX_LARGO} caracteres.`
  if (/(https?:|www\.|\.com|@)/i.test(t)) return 'Sin enlaces ni usuarios, solo palabras.'
  const palabras = normal(t).split(/[^a-zñ0-9]+/)
  if (palabras.some((p) => VETADAS_N.includes(p))) return 'Esa palabra no florece aquí. Prueba con otra.'
  try {
    const ultima = Number(localStorage.getItem(ULTIMA_KEY) || 0)
    if (Date.now() - ultima < ESPERA_MS) return 'Espera un momento antes de sembrar otra.'
  } catch { /* sin almacenamiento: no limitamos */ }
  return null
}

const marcarSiembra = () => {
  try { localStorage.setItem(ULTIMA_KEY, String(Date.now())) } catch { /* nada */ }
}

/* ------------------------------------------------------------ local */
function leerLocal(): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(LOCAL_KEY) || '[]')
    return Array.isArray(list) ? list.filter((s) => typeof s === 'string').slice(-60) : []
  } catch {
    return []
  }
}
function guardarLocal(texto: string) {
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify([...leerLocal(), texto].slice(-60)))
  } catch { /* nada */ }
}

/* --------------------------------------------------------- supabase */
const rest = (q: string) => `${JARDIN.url.replace(/\/$/, '')}/rest/v1/dedicatorias${q}`
const cabeceras = () => ({ apikey: JARDIN.clave, Authorization: `Bearer ${JARDIN.clave}` })

async function pedir(q: string): Promise<Dedicatoria[]> {
  const r = await fetch(rest(q), { headers: cabeceras(), cache: 'no-store' })
  if (!r.ok) throw new Error(`jardín ${r.status}`)
  return r.json()
}

/**
 * Se conecta al jardín. `alLlegar` recibe palabras nuevas (de cualquiera); `alReiniciar` avisa
 * que el jardín volvió a empezar desde cero. Devuelve la función para desconectarse.
 */
export function conectarJardin(alLlegar: (textos: string[]) => void, alReiniciar: () => void): () => void {
  if (!jardinCompartido) {
    const locales = leerLocal()
    if (locales.length) alLlegar(locales)
    return () => {}
  }

  let primera = 0 // id más antiguo que tenemos: si desaparece, el jardín se reinició
  let ultima = 0
  let vivo = true
  let timer = 0

  const ciclo = async () => {
    try {
      if (ultima === 0) {
        const todas = await pedir(`?select=id,texto&order=id.asc&limit=${JARDIN.limite}`)
        if (!vivo) return
        if (todas.length) {
          primera = todas[0].id
          ultima = todas[todas.length - 1].id
          alLlegar(todas.map((d) => d.texto))
        } else {
          ultima = -1 // jardín vacío: seguimos preguntando por las nuevas
        }
      } else {
        const [nuevas, inicio] = await Promise.all([
          pedir(`?select=id,texto&id=gt.${Math.max(0, ultima)}&order=id.asc&limit=200`),
          primera ? pedir('?select=id,texto&order=id.asc&limit=1') : Promise.resolve([]),
        ])
        if (!vivo) return
        if (primera && (!inicio.length || inicio[0].id > primera)) {
          // se alcanzó el límite y la base de datos se vació: empezamos una flor nueva
          primera = 0
          ultima = 0
          pendientes.length = 0
          alReiniciar()
          return ciclo()
        }
        const ajenas = nuevas.filter((d) => {
          const i = pendientes.indexOf(d.texto) // las que sembró este visitante ya están en la flor
          if (i < 0) return true
          pendientes.splice(i, 1)
          return false
        })
        if (nuevas.length) {
          if (!primera) primera = nuevas[0].id
          ultima = nuevas[nuevas.length - 1].id
        }
        if (ajenas.length) alLlegar(ajenas.map((d) => d.texto))
      }
    } catch {
      /* sin conexión: lo intentamos de nuevo en el próximo ciclo */
    }
    if (vivo) timer = window.setTimeout(ciclo, document.hidden ? 60000 : 15000)
  }
  ciclo()

  return () => {
    vivo = false
    clearTimeout(timer)
  }
}

const pendientes: string[] = []

/** Guarda una dedicatoria (ya revisada). Devuelve false si no se pudo guardar en el jardín compartido. */
export async function sembrar(texto: string): Promise<boolean> {
  const limpio = texto.replace(/\s+/g, ' ').trim().slice(0, MAX_LARGO)
  marcarSiembra()
  if (!jardinCompartido) {
    guardarLocal(limpio)
    return true
  }
  pendientes.push(limpio)
  try {
    const r = await fetch(rest(''), {
      method: 'POST',
      headers: { ...cabeceras(), 'Content-Type': 'application/json', Prefer: 'return=minimal' },
      body: JSON.stringify({ texto: limpio }),
    })
    if (r.ok) return true
  } catch { /* sin conexión */ }
  pendientes.splice(pendientes.indexOf(limpio), 1)
  return false
}
