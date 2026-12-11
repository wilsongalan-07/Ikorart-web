/**
 * Panel → Catálogo: cambia precios, fotos, textos y disponibilidad sin tocar código.
 * Guarda en la tabla `ramos_web`; las fotos van a la carpeta pública `ramos` de Supabase Storage.
 */
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { CATEGORIAS, JARDIN, RAMOS, precio, type Categoria } from './ikorart.config'
import type { FilaRamo } from './ramos'
import { errorSupabase, type Pedir } from './panel-api'
import isotipoCrema from './assets/isotipo-crema.png'

const BASE = new Map(RAMOS.map((r) => [r.id, r]))

type Item = FilaRamo & { base: boolean; cambiado: boolean }

const desdeBase = (id: string): FilaRamo => {
  const r = BASE.get(id)!
  return {
    id: r.id, nombre: r.nombre, categoria: r.categoria, flores: r.flores, descripcion: r.descripcion,
    precio: r.precio, foto: null, alt: null, disponible: true, oculto: false,
  }
}

const slug = (s: string) =>
  s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'ramo'

/** Recorta la foto a 4:5 (como las del catálogo) y la guarda en WebP de 1000 × 1250, sin retoques. */
async function prepararFoto(f: File): Promise<Blob> {
  const bmp = await createImageBitmap(f)
  const W = 1000, H = 1250
  const escala = Math.max(W / bmp.width, H / bmp.height)
  const w = bmp.width * escala, h = bmp.height * escala
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const g = c.getContext('2d')!
  g.imageSmoothingQuality = 'high'
  g.drawImage(bmp, (W - w) / 2, (H - h) / 2, w, h)
  bmp.close()
  return new Promise((ok, mal) => c.toBlob((b) => (b ? ok(b) : mal(new Error('No se pudo preparar la foto.'))), 'image/webp', 0.84))
}

/* ------------------------------------------------------------- editor */
function Editor({ item, existentes, onGuardar, onCerrar, pedir }: {
  item: Item | null
  existentes: Set<string>
  onGuardar: (f: FilaRamo) => Promise<void>
  onCerrar: () => void
  pedir: Pedir
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [f, setF] = useState<FilaRamo | null>(null)
  const [nuevo, setNuevo] = useState(false)
  const [subiendo, setSubiendo] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (item) {
      setF({ ...item })
      setNuevo(!item.id)
      setError('')
      if (!d.open) d.showModal()
    } else if (d.open) d.close()
  }, [item])

  if (!item) return <dialog ref={ref} className="pn-editor" onClose={onCerrar} />
  const cambiar = <K extends keyof FilaRamo>(k: K, v: FilaRamo[K]) => setF((x) => (x ? { ...x, [k]: v } : x))
  const fotoActual = f?.foto || (f && BASE.get(f.id)?.foto) || null

  const subir = async (archivo: File | undefined) => {
    if (!archivo || !f) return
    setError('')
    setSubiendo(true)
    try {
      const blob = await prepararFoto(archivo)
      const ruta = `${slug(f.nombre || f.id)}-${Date.now().toString(36)}.webp`
      const r = await pedir(`/storage/v1/object/ramos/${ruta}`, { method: 'POST', headers: { 'Content-Type': 'image/webp', 'x-upsert': 'true' }, body: blob })
      if (!r.ok) throw new Error(await errorSupabase(r, 'ramos'))
      // la dirección pública de la foto es la de la web (ikorart.com), no la del panel
      cambiar('foto', `${JARDIN.url}/storage/v1/object/public/ramos/${ruta}`)
    } catch (e) {
      setError((e as Error).message || 'No se pudo subir la foto.')
    } finally {
      setSubiendo(false)
    }
  }

  const guardar = async (e: FormEvent) => {
    e.preventDefault()
    if (!f) return
    const fila = { ...f, nombre: f.nombre.trim(), flores: f.flores.trim(), descripcion: f.descripcion.trim() }
    if (!fila.nombre) return setError('Ponle un nombre al ramo.')
    if (!(fila.precio >= 0)) return setError('Revisa el precio.')
    if (nuevo) {
      let id = slug(fila.nombre)
      for (let i = 2; existentes.has(id); i++) id = `${slug(fila.nombre)}-${i}`
      fila.id = id
    }
    setGuardando(true)
    setError('')
    try {
      await onGuardar(fila)
      onCerrar()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setGuardando(false)
    }
  }

  return (
    <dialog ref={ref} className="pn-editor" aria-labelledby="ed-t" onClose={onCerrar}
      onClick={(e) => { if (e.target === e.currentTarget) onCerrar() }}>
      {f && (
        <form className="pn-editor__in" onSubmit={guardar}>
          <div className="pn-editor__foto">
            {fotoActual
              ? <img src={fotoActual} alt="" width={1000} height={1250} />
              : <span className="pn-editor__ph"><img src={isotipoCrema} alt="" width={120} height={118} /></span>}
            <label className="ik-btn pn-editor__subir">
              {subiendo ? 'Subiendo…' : fotoActual ? 'Cambiar foto' : 'Subir foto'}
              <input type="file" accept="image/*" onChange={(e) => subir(e.target.files?.[0])} disabled={subiendo} />
            </label>
            {f.foto && BASE.get(f.id)?.foto && (
              <button type="button" className="pn-link" onClick={() => cambiar('foto', null)}>Volver a la foto original</button>
            )}
            <p className="pn-nota">Se recorta a 4:5 como las demás. La foto no se retoca.</p>
          </div>
          <div className="pn-editor__campos">
            <h2 id="ed-t">{nuevo ? 'Nuevo ramo' : `Editar ${item.nombre}`}</h2>
            <label><span>Nombre</span>
              <input value={f.nombre} onChange={(e) => cambiar('nombre', e.target.value)} maxLength={60} required />
            </label>
            <div className="pn-editor__dos">
              <label><span>Precio ($)</span>
                <input type="number" min={0} step="0.5" inputMode="decimal" value={Number.isFinite(f.precio) ? f.precio : ''}
                  onChange={(e) => cambiar('precio', e.target.value === '' ? NaN : Number(e.target.value))} required />
              </label>
              <label><span>Flor</span>
                <select value={f.categoria} onChange={(e) => cambiar('categoria', e.target.value as Categoria)}>
                  {CATEGORIAS.map((c) => <option key={c}>{c}</option>)}
                </select>
              </label>
            </div>
            <label><span>Flores <i>(ej. 12 rosas)</i></span>
              <input value={f.flores} onChange={(e) => cambiar('flores', e.target.value)} maxLength={80} />
            </label>
            <label><span>Descripción</span>
              <textarea value={f.descripcion} rows={3} onChange={(e) => cambiar('descripcion', e.target.value)} maxLength={400} />
            </label>
            <label><span>Descripción de la foto <i>(para lectores de pantalla)</i></span>
              <input value={f.alt ?? ''} onChange={(e) => cambiar('alt', e.target.value || null)} maxLength={300} placeholder="ej. Doce rosas rojas en papel negro" />
            </label>
            <div className="pn-editor__checks">
              <label className="pn-check"><input type="checkbox" checked={f.disponible} onChange={(e) => cambiar('disponible', e.target.checked)} /> Disponible</label>
              <label className="pn-check"><input type="checkbox" checked={!f.oculto} onChange={(e) => cambiar('oculto', !e.target.checked)} /> Visible en la página</label>
            </div>
            {error && <p className="pn-error" role="alert">{error}</p>}
            <div className="pn-editor__acc">
              <button type="button" className="ik-btn" onClick={onCerrar}>Cancelar</button>
              <button type="submit" className="ik-btn ik-btn--solid" disabled={guardando || subiendo}>{guardando ? 'Guardando…' : 'Guardar'}</button>
            </div>
          </div>
        </form>
      )}
    </dialog>
  )
}

/* -------------------------------------------------------------- lista */
export function PanelCatalogo({ pedir }: { pedir: Pedir }) {
  const [filas, setFilas] = useState<FilaRamo[] | null>(null)
  const [error, setError] = useState('')
  const [editando, setEditando] = useState<Item | null>(null)
  const [aviso, setAviso] = useState('')

  const cargar = useCallback(async () => {
    setError('')
    const r = await pedir('/rest/v1/ramos_web?select=*')
    if (!r.ok) { setError(await errorSupabase(r, 'ramos_web')); setFilas([]); return }
    setFilas(await r.json())
  }, [pedir])
  useEffect(() => { cargar() }, [cargar])

  const avisar = (t: string) => { setAviso(t); window.setTimeout(() => setAviso(''), 2400) }

  const guardar = async (f: FilaRamo) => {
    const { actualizado: _a, ...cuerpo } = f
    void _a
    const r = await pedir('/rest/v1/ramos_web?on_conflict=id', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
      body: JSON.stringify(cuerpo),
    })
    if (!r.ok) throw new Error(await errorSupabase(r, 'ramos_web'))
    const [fila]: FilaRamo[] = await r.json()
    setFilas((l) => [...(l ?? []).filter((x) => x.id !== fila.id), fila])
    avisar(`${fila.nombre}: guardado. Ya se ve en la página.`)
  }

  const restaurar = async (it: Item) => {
    const msg = it.base ? `¿Volver ${it.nombre} a como estaba originalmente?` : `¿Eliminar ${it.nombre} del catálogo?`
    if (!window.confirm(msg)) return
    const r = await pedir(`/rest/v1/ramos_web?id=eq.${encodeURIComponent(it.id)}`, { method: 'DELETE' })
    if (!r.ok) { setError(await errorSupabase(r, 'ramos_web')); return }
    setFilas((l) => (l ?? []).filter((x) => x.id !== it.id))
    avisar(it.base ? `${it.nombre}: restaurado.` : `${it.nombre}: eliminado.`)
  }

  const rapido = async (it: Item, cambio: Partial<FilaRamo>) => {
    try { await guardar({ ...it, ...cambio }) } catch (e) { setError((e as Error).message) }
  }

  const porId = new Map((filas ?? []).map((f) => [f.id, f]))
  const items: Item[] = [
    ...RAMOS.map((r) => ({ ...(porId.get(r.id) ?? desdeBase(r.id)), base: true, cambiado: porId.has(r.id) })),
    ...(filas ?? []).filter((f) => !BASE.has(f.id)).map((f) => ({ ...f, base: false, cambiado: true })),
  ].sort((a, b) => a.precio - b.precio)
  const existentes = new Set(items.map((i) => i.id))

  return (
    <>
      <div className="pn-head">
        <h1>Catálogo</h1>
        <button type="button" className="ik-btn ik-btn--solid" disabled={!!error && !filas?.length}
          onClick={() => setEditando({ id: '', nombre: '', categoria: 'Rosas', flores: '', descripcion: '', precio: 10, foto: null, alt: null, disponible: true, oculto: false, base: false, cambiado: false })}>
          Nuevo ramo
        </button>
      </div>
      <p className="pn-nota pn-nota--top">Los cambios se ven en la página al guardar. «Agotado» deja el ramo a la vista con un aviso; «Oculto» lo saca de la página sin borrarlo.</p>
      {error && <p className="pn-error pn-marco" role="alert">{error}</p>}
      <p className="pn-toast" role="status" aria-live="polite">{aviso && <span key={aviso}>{aviso}</span>}</p>
      {!filas && !error && <p className="pn-vacio">Cargando catálogo…</p>}
      {filas && (
        <ul className="pn-ramos">
          {items.map((it) => {
            const foto = it.foto || BASE.get(it.id)?.foto
            return (
              <li key={it.id} className={`pn-ramo pn-marco${it.oculto ? ' is-oculto' : ''}`}>
                {foto ? <img src={foto} alt="" width={1000} height={1250} loading="lazy" /> : <span className="pn-ramo__ph"><img src={isotipoCrema} alt="" width={40} height={39} /></span>}
                <div className="pn-ramo__txt">
                  <p className="pn-ramo__n">{it.nombre}{it.cambiado && <span className="pn-tag">{it.base ? 'Editado' : 'Nuevo'}</span>}</p>
                  <p className="pn-ramo__k">{it.categoria} · {it.flores || '—'}</p>
                </div>
                <p className="pn-ramo__p">{precio(it.precio)}</p>
                <div className="pn-ramo__est">
                  <button type="button" className="pn-chip" aria-pressed={!it.disponible} onClick={() => rapido(it, { disponible: !it.disponible })}>
                    {it.disponible ? 'Disponible' : 'Agotado'}
                  </button>
                  <button type="button" className="pn-chip" aria-pressed={it.oculto} onClick={() => rapido(it, { oculto: !it.oculto })}>
                    {it.oculto ? 'Oculto' : 'Visible'}
                  </button>
                </div>
                <div className="pn-ramo__acc">
                  <button type="button" className="ik-btn" onClick={() => setEditando(it)}>Editar</button>
                  {it.cambiado && <button type="button" className="pn-link" onClick={() => restaurar(it)}>{it.base ? 'Restaurar' : 'Eliminar'}</button>}
                </div>
              </li>
            )
          })}
        </ul>
      )}
      <Editor item={editando} existentes={existentes} pedir={pedir} onGuardar={guardar} onCerrar={() => setEditando(null)} />
    </>
  )
}
