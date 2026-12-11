/**
 * Últimas publicaciones de Instagram, actualizadas solas.
 *
 * Por defecto muestra las publicaciones guardadas en src/instagram-posts.ts (fotos dentro de la
 * página, se actualizan leyendo la cuenta con Composio). Opcional: con un feed JSON en
 * INSTAGRAM_FEED se cargan en vivo cuando la sección se acerca a la pantalla (caché de una hora);
 * si el feed falla, se vuelve a las guardadas.
 */
import { useEffect, useRef, useState } from 'react'
import { Flecha } from './comun'
import { registrar } from './metricas'
import { POSTS_INSTAGRAM } from './instagram-posts'

type Post = { id: string; enlace: string; img: string; texto: string; video: boolean }

const CACHE_KEY = 'ikorart:instagram'
const CACHE_MS = 60 * 60 * 1000
const MAX = 6

type BeholdPost = {
  id?: string
  permalink?: string
  mediaType?: string
  mediaUrl?: string
  thumbnailUrl?: string
  caption?: string
  prunedCaption?: string
  sizes?: Record<string, { mediaUrl?: string }>
}

function normalizar(data: unknown): Post[] {
  const lista: BeholdPost[] = Array.isArray(data)
    ? data
    : Array.isArray((data as { posts?: unknown })?.posts) ? (data as { posts: BeholdPost[] }).posts : []
  return lista
    .map((p, i) => {
      const video = p.mediaType === 'VIDEO'
      const img = p.sizes?.medium?.mediaUrl || p.sizes?.small?.mediaUrl || (video ? p.thumbnailUrl : p.mediaUrl) || p.thumbnailUrl || ''
      return {
        id: p.id || String(i),
        enlace: p.permalink || '',
        img,
        texto: (p.prunedCaption || p.caption || '').replace(/\s+/g, ' ').trim(),
        video,
      }
    })
    .filter((p) => p.img && p.img.startsWith('https://') && /^https:\/\/(www\.)?instagram\.com\//.test(p.enlace))
    .slice(0, MAX)
}

function leerCache(feed: string): Post[] | null {
  try {
    const c = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null')
    if (c && c.feed === feed && Date.now() - c.t < CACHE_MS && Array.isArray(c.posts)) return c.posts
  } catch { /* nada */ }
  return null
}

export function Instagram({ feed, usuario, enlace }: { feed: string; usuario: string; enlace: string }) {
  const ref = useRef<HTMLElement>(null)
  const guardadas: Post[] = POSTS_INSTAGRAM.map((p) => ({ id: p.id, enlace: p.enlace, img: p.img, texto: p.texto, video: p.video }))
  const [posts, setPosts] = useState<Post[] | null>(() => (feed ? leerCache(feed) : guardadas))
  const [cerca, setCerca] = useState(false)

  // espera a que la sección esté cerca de la pantalla antes de pedir nada
  useEffect(() => {
    if (!feed || posts) return
    const el = ref.current
    if (!el || !('IntersectionObserver' in window)) { setCerca(true); return }
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setCerca(true); io.disconnect() } }, { rootMargin: '600px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [feed, posts])

  useEffect(() => {
    if (!feed || !cerca || posts) return
    const ctrl = new AbortController()
    fetch(feed, { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((data) => {
        const lista = normalizar(data)
        setPosts(lista)
        try { localStorage.setItem(CACHE_KEY, JSON.stringify({ feed, t: Date.now(), posts: lista })) } catch { /* nada */ }
      })
      .catch(() => { if (!ctrl.signal.aborted) setPosts(guardadas) })
    return () => ctrl.abort()
  }, [feed, cerca, posts])

  const seguir = (
    <a className="ik-btn" href={enlace} target="_blank" rel="noopener" onClick={() => registrar('instagram', { desde: 'seccion' })}>
      Seguir a @{usuario} <Flecha />
    </a>
  )
  const conFotos = Boolean(posts && posts.length)

  return (
    <section ref={ref} id="instagram" className="ik-sec ik-ig" aria-labelledby="ig-t">
      <div className="ik-ig__head">
        <h2 id="ig-t" className="ik-h2">Recién salidos del estudio</h2>
        <p className="ik-lead">
          {conFotos
            ? 'Nuestras publicaciones más recientes en Instagram.'
            : 'Ramos nuevos, entregas y detalles de cada semana en nuestro Instagram.'}
        </p>
        {conFotos && seguir}
      </div>

      {conFotos ? (
        <ul className="ik-ig__grid">
          {posts!.map((p) => (
            <li key={p.id} className="ik-ig__tile ik-marco ik-escena">
              <a href={p.enlace} target="_blank" rel="noopener" onClick={() => registrar('instagram', { desde: 'publicacion' })}>
                <img src={p.img} alt={p.texto ? p.texto.slice(0, 120) : `Publicación de @${usuario}`} width={600} height={600} loading="lazy" decoding="async" />
                {p.video && (
                  <svg className="ik-ig__play" viewBox="0 0 16 16" width="16" height="16" aria-label="Video">
                    <path d="M5 3.5v9l7.5-4.5z" fill="currentColor" />
                  </svg>
                )}
                {p.texto && <span className="ik-ig__cap">{p.texto}</span>}
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <a className="ik-ig__cta ik-marco ik-escena" href={enlace} target="_blank" rel="noopener"
          onClick={() => registrar('instagram', { desde: 'seccion' })}>
          <span className="ik-ig__user">@{usuario}</span>
          <span className="ik-ig__txt">Donde el amor se vuelve flor. Rosas eternas, ramos, box y modelos de colección.</span>
          <span className="ik-lista__a">Ver Instagram <Flecha /></span>
        </a>
      )}
    </section>
  )
}
