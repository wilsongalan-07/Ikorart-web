/**
 * Tasa euro del BCV (bolívares por euro) para convertir los precios en dólares de la tienda.
 * El monto en bolívares se calcula como: precio en $ × tasa euro BCV.
 *
 * El BCV no ofrece una API pública: se consultan servicios gratuitos que leen la tasa
 * publicada en bcv.org.ve, en orden, hasta que uno responda con un valor válido.
 * La última tasa buena se guarda en el navegador y se usa si todos fallan.
 */
import { createContext, createElement, useContext, useEffect, useState, type ReactNode } from 'react'

export type Tasa = {
  valor: number // Bs por 1 €
  fecha: string // fecha de la tasa según la fuente (ISO), o del momento de la consulta
  fuente: string
  guardada: boolean // true si viene de la copia local porque las fuentes no respondieron
}

type Fuente = { nombre: string; url: string; leer: (j: unknown) => { valor: number; fecha?: string } | null }

const num = (v: unknown) => {
  const n = typeof v === 'string' ? Number(v.replace(/\./g, '').replace(',', '.')) : Number(v)
  return Number.isFinite(n) && n > 1 ? n : NaN
}

/** Busca dentro de un JSON cualquiera el primer número asociado a una clave que diga "eur". */
function buscarEuro(j: unknown, prof = 0): number {
  if (!j || typeof j !== 'object' || prof > 4) return NaN
  for (const [k, v] of Object.entries(j as Record<string, unknown>)) {
    if (/eur/i.test(k)) {
      const n = num(v)
      if (!Number.isNaN(n)) return n
      if (v && typeof v === 'object') {
        const o = v as Record<string, unknown>
        for (const c of ['promedio', 'value', 'valor', 'rate', 'price', 'venta', 'compra']) {
          const m = num(o[c])
          if (!Number.isNaN(m)) return m
        }
      }
    }
    const r = buscarEuro(v, prof + 1)
    if (!Number.isNaN(r)) return r
  }
  return NaN
}

export const FUENTES: Fuente[] = [
  {
    nombre: 'DolarAPI',
    url: 'https://ve.dolarapi.com/v1/euros/oficial',
    leer: (j) => {
      const o = (j ?? {}) as Record<string, unknown>
      const valor = [o.promedio, o.venta, o.compra].map(num).find((n) => !Number.isNaN(n))
      return valor ? { valor, fecha: typeof o.fechaActualizacion === 'string' ? o.fechaActualizacion : undefined } : null
    },
  },
  {
    nombre: 'bcv.today',
    url: 'https://bcv.today/api/rate.json',
    leer: (j) => {
      const valor = buscarEuro(j)
      return Number.isNaN(valor) ? null : { valor }
    },
  },
  {
    nombre: 'AllRatesToday',
    url: 'https://allratestoday.com/api/open/central-bank/bcv',
    leer: (j) => {
      const valor = buscarEuro(j)
      return Number.isNaN(valor) ? null : { valor }
    },
  },
]

const CLAVE = 'ikorart:tasa-euro'
const REFRESCO = 30 * 60 * 1000 // vuelve a consultar cada 30 minutos con la página abierta

function leerGuardada(): Tasa | null {
  try {
    const t = JSON.parse(localStorage.getItem(CLAVE) || 'null')
    return t && num(t.valor) ? { ...t, guardada: true } : null
  } catch {
    return null
  }
}

async function consultar(): Promise<Tasa | null> {
  for (const f of FUENTES) {
    try {
      const ctrl = new AbortController()
      const t = setTimeout(() => ctrl.abort(), 7000)
      const r = await fetch(f.url, { signal: ctrl.signal, cache: 'no-store' })
      clearTimeout(t)
      if (!r.ok) continue
      const res = f.leer(await r.json())
      if (!res) continue
      const tasa: Tasa = { valor: res.valor, fecha: res.fecha ?? new Date().toISOString(), fuente: f.nombre, guardada: false }
      try { localStorage.setItem(CLAVE, JSON.stringify(tasa)) } catch { /* sin almacenamiento: se usa igual */ }
      return tasa
    } catch {
      /* fuente caída o sin permiso: se prueba la siguiente */
    }
  }
  return null
}

export type EstadoTasa = { tasa: Tasa | null; cargando: boolean }

const Ctx = createContext<EstadoTasa>({ tasa: null, cargando: true })

export function TasaProvider({ children }: { children: ReactNode }) {
  const [estado, setEstado] = useState<EstadoTasa>(() => ({ tasa: leerGuardada(), cargando: true }))
  useEffect(() => {
    let vivo = true
    const cargar = async () => {
      const t = await consultar()
      if (!vivo) return
      setEstado((e) => ({ tasa: t ?? (e.tasa ? { ...e.tasa, guardada: true } : null), cargando: false }))
    }
    cargar()
    const id = setInterval(cargar, REFRESCO)
    return () => { vivo = false; clearInterval(id) }
  }, [])
  return createElement(Ctx.Provider, { value: estado }, children)
}

export const useTasa = () => useContext(Ctx)

const fmt = new Intl.NumberFormat('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
export const formatoBs = (n: number) => `${fmt.format(n)} Bs`
export const formatoNum = (n: number) => fmt.format(n)
const fmtTasa = new Intl.NumberFormat('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 4 })
export const formatoTasa = (t: Tasa) => `${fmtTasa.format(t.valor)} Bs`
export const aBs = (usd: number, t: Tasa) => Math.round(usd * t.valor * 100) / 100
export const fechaTasa = (t: Tasa) => {
  const d = new Date(t.fecha)
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleDateString('es-VE', { day: '2-digit', month: '2-digit', year: 'numeric' })
}
