/**
 * Catálogo editable. Los ramos de ikorart.config.ts son la base; el panel privado guarda cambios
 * en la tabla `ramos_web` de Supabase (ver supabase/catalogo-resenas.sql):
 *  - una fila con el id de un ramo base cambia sus datos (precio, foto, agotado…);
 *  - una fila con un id nuevo agrega un ramo;
 *  - `oculto` lo saca de la página sin borrarlo.
 * La página muestra al instante la última versión guardada en el navegador y luego se actualiza.
 * Si la tabla no existe todavía, se ve el catálogo base y nada falla.
 */
import { useEffect, useState } from 'react'
import { CATEGORIAS, JARDIN, RAMOS, type Categoria, type Ramo } from './ikorart.config'

export type FilaRamo = {
  id: string
  nombre: string
  categoria: Categoria
  flores: string
  descripcion: string
  precio: number
  foto: string | null
  alt: string | null
  disponible: boolean
  oculto: boolean
  actualizado?: string
}

const CACHE = 'ikorart:ramos-web'
/** El último ramo abierto queda preseleccionado en el formulario de la página de pagos. */
export const ULTIMO_RAMO = 'ikorart:ultimo-ramo'
const API = JARDIN.url
export const catalogoEditable = Boolean(JARDIN.url && JARDIN.clave)

export function combinar(filas: FilaRamo[]): Ramo[] {
  const map = new Map<string, Ramo>(RAMOS.map((r) => [r.id, r]))
  for (const f of filas) {
    if (f.oculto) { map.delete(f.id); continue }
    const b = map.get(f.id)
    map.set(f.id, {
      id: f.id,
      nombre: f.nombre || b?.nombre || f.id,
      categoria: CATEGORIAS.includes(f.categoria) ? f.categoria : (b?.categoria ?? 'Mixto'),
      flores: f.flores || b?.flores || '',
      descripcion: f.descripcion || b?.descripcion || '',
      precio: Number(f.precio),
      foto: f.foto || b?.foto,
      alt: f.alt || (f.foto ? `Ramo ${f.nombre}: ${f.flores}` : b?.alt),
      disponible: f.disponible,
    })
  }
  return [...map.values()].sort((a, b) => a.precio - b.precio)
}

const leerCache = (): FilaRamo[] | null => {
  try {
    const c = JSON.parse(localStorage.getItem(CACHE) || 'null')
    return Array.isArray(c) ? c : null
  } catch { return null }
}

let pedido: Promise<FilaRamo[] | null> | null = null
export function leerFilas(): Promise<FilaRamo[] | null> {
  if (!catalogoEditable) return Promise.resolve(null)
  pedido ??= fetch(`${API}/rest/v1/ramos_web?select=*`, { headers: { apikey: JARDIN.clave } })
    .then(async (r) => {
      if (!r.ok) return null // la tabla aún no existe: catálogo base
      const filas: FilaRamo[] = await r.json()
      try { localStorage.setItem(CACHE, JSON.stringify(filas)) } catch { /* nada */ }
      return filas
    })
    .catch(() => null)
  return pedido
}

/** Ramos visibles en la página, con los cambios del panel. */
export function useRamos(): Ramo[] {
  const [ramos, setRamos] = useState<Ramo[]>(() => {
    const c = leerCache()
    return c ? combinar(c) : RAMOS
  })
  useEffect(() => {
    let vivo = true
    leerFilas().then((f) => { if (vivo && f) setRamos(combinar(f)) })
    return () => { vivo = false }
  }, [])
  return ramos
}
