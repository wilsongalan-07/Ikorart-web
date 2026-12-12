/**
 * La flor de Ikorart: crece con el negocio.
 *
 * Cada pedido y cada cliente que escribe siembra una palabra (lo hace la base de datos sola, ver
 * supabase/negocio.sql). Al llegar a la meta (500 por defecto) la flor se completa, se guarda en
 * «Flores que crecieron» y empieza otra desde semilla. Cada `por_ramo` flores forman un ramo: un
 * nuevo comienzo para la floristería.
 *
 * Los visitantes no escriben nada: solo miran. Aquí no hay datos de clientes, solo las palabras.
 */
import { useEffect, useState } from 'react'
import { JARDIN } from './ikorart.config'

export type Crecida = { n: number; desde: string; hasta: string; semillas: number }
export type EstadoJardin = {
  flor: number
  meta: number
  semillas: number
  por_ramo: number
  ultima: number
  crecidas: Crecida[]
}

/** La flor muestra las palabras más recientes; más no caben sin que se ponga lenta. */
export const EN_FLOR = 170
export const jardinCompartido = Boolean(JARDIN.url && JARDIN.clave)

const VACIO: EstadoJardin = { flor: 1, meta: 500, semillas: 0, por_ramo: 12, ultima: 0, crecidas: [] }

type Oyente = {
  estado?: (e: EstadoJardin) => void
  palabras?: (textos: string[]) => void
  completa?: (e: EstadoJardin, anterior: EstadoJardin) => void
}

const oyentes = new Set<Oyente>()
let estado: EstadoJardin | null = null
let palabras: string[] = [] // las de la flor actual (las más recientes), para quien llegue tarde
let vistas = 0 // id de la última palabra que ya repartimos
let timer = 0
let vivo = false

const base = () => JARDIN.url.replace(/\/$/, '')
const cab = () => ({ apikey: JARDIN.clave, Authorization: `Bearer ${JARDIN.clave}` })

async function leerEstado(): Promise<EstadoJardin> {
  const r = await fetch(`${base()}/rest/v1/rpc/jardin_estado`, {
    method: 'POST', headers: { ...cab(), 'Content-Type': 'application/json' }, body: '{}', cache: 'no-store',
  })
  if (!r.ok) throw new Error(`jardín ${r.status}`)
  const e = await r.json()
  return { ...VACIO, ...e, crecidas: Array.isArray(e?.crecidas) ? e.crecidas : [] }
}

async function leerPalabras(flor: number, desde: number): Promise<{ id: number; texto: string }[]> {
  const q = desde > 0
    ? `flor=eq.${flor}&id=gt.${desde}&order=id.asc&limit=300`
    : `flor=eq.${flor}&order=id.desc&limit=${EN_FLOR}`
  const r = await fetch(`${base()}/rest/v1/semillas?select=id,texto&${q}`, { headers: cab(), cache: 'no-store' })
  if (!r.ok) throw new Error(`semillas ${r.status}`)
  const l: { id: number; texto: string }[] = await r.json()
  return desde > 0 ? l : l.reverse()
}

async function ciclo() {
  try {
    const e = await leerEstado()
    const anterior = estado
    estado = e
    if (anterior && e.flor !== anterior.flor) {
      // la flor se completó: estalla y empieza otra
      palabras = []
      vistas = 0
      oyentes.forEach((o) => o.completa?.(e, anterior))
    }
    oyentes.forEach((o) => o.estado?.(e))
    if (e.ultima > vistas) {
      const nuevas = await leerPalabras(e.flor, vistas)
      if (nuevas.length) {
        vistas = Math.max(...nuevas.map((x) => x.id))
        const textos = nuevas.map((x) => x.texto)
        palabras = [...palabras, ...textos].slice(-EN_FLOR)
        oyentes.forEach((o) => o.palabras?.(textos))
      }
    }
  } catch { /* sin conexión: otra vez en el próximo ciclo */ }
  if (vivo) timer = window.setTimeout(ciclo, document.hidden ? 90000 : 20000)
}

/** Escucha la flor. Quien llega tarde recibe enseguida el estado y las palabras que ya hay. */
export function escucharJardin(o: Oyente): () => void {
  oyentes.add(o)
  if (estado) {
    o.estado?.(estado)
    if (palabras.length) o.palabras?.(palabras)
  }
  if (!vivo) {
    vivo = true
    if (jardinCompartido) ciclo()
    else if (!estado) { estado = VACIO; o.estado?.(VACIO) }
  }
  return () => {
    oyentes.delete(o)
    if (!oyentes.size) { vivo = false; clearTimeout(timer) }
  }
}

/** Estado de la flor para componentes (null mientras carga). */
export function useJardin() {
  const [e, setE] = useState<EstadoJardin | null>(estado)
  useEffect(() => escucharJardin({ estado: setE }), [])
  return e
}

/** Cuánto lleva la flor, sin decir cuántas palabras le faltan: «0 %», «0,6 %», «34 %». */
export function avance(semillas: number, meta: number) {
  const p = Math.min(100, (Math.max(0, semillas) / Math.max(1, meta)) * 100)
  const t = p > 0 && p < 10 ? p.toLocaleString('es-VE', { maximumFractionDigits: 1 }) : String(Math.floor(p))
  return { p, texto: `${t} %` }
}

export type Lugar = Crecida | 'creciendo' | null

/** Flores agrupadas en ramos de `por_ramo` lugares; el último incluye la flor que está creciendo. */
export function ramosDe(e: EstadoJardin) {
  const n = Math.max(1, e.por_ramo)
  const total = e.crecidas.length + 1
  const ramos: { numero: number; flores: Lugar[]; completo: boolean }[] = []
  for (let r = 0; r * n < total; r++) {
    const flores: Lugar[] = []
    for (let i = 0; i < n; i++) {
      const k = r * n + i
      flores.push(k < e.crecidas.length ? e.crecidas[k] : k === e.crecidas.length ? 'creciendo' : null)
    }
    ramos.push({ numero: r + 1, flores, completo: (r + 1) * n <= e.crecidas.length })
  }
  return ramos
}
