#!/usr/bin/env node
// Ikorart · asistente nocturno (núcleo)
//
// El «cerebro» del bot: decide si hay que responder y qué decir, con respuestas automáticas (sin IA) hechas
// con la información de la web (catálogo, precios, delivery, pagos y preguntas frecuentes), la tasa euro
// del BCV del día y lo que el equipo escriba en el panel (bot/respuestas.mjs). No habla con Instagram ni con WhatsApp: eso lo hacen los conectores
// (bot/whatsapp, bot/instagram), que le preguntan aquí por 127.0.0.1. Solo responde dentro del horario
// del panel (por defecto de 10 p. m. a 6 a. m., hora de Venezuela), solo a quien escribe, y se calla en
// la conversación en la que alguien del equipo conteste.
//
// Sin dependencias: Node 22. La configuración llega por variables de entorno (/etc/ikorart/bot.env).

import { timingSafeEqual } from 'node:crypto'
import { readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { consultarTasa, responder } from './respuestas.mjs'

const E = process.env
const C = {
  puerto: Number(E.PUERTO || 8787),
  clave: E.BOT_CLAVE || '',                     // la usan los conectores para hablar con el núcleo
  supa: (E.SUPABASE_URL || 'http://127.0.0.1:8000').replace(/\/+$/, ''),
  supaClave: E.SUPABASE_SERVICE_KEY || '',
  datos: E.DATOS || '/var/www/ikorart/actual/.bot/datos.json',
  zona: E.ZONA || 'America/Caracas',
  maxPorNoche: Number(E.MAX_POR_NOCHE || 8),    // respuestas del bot por cliente en 12 horas
  tasaArchivo: E.TASA || '/var/lib/ikorart-bot/tasa.json',   // última tasa del BCV que funcionó
}
export const CANALES = ['whatsapp', 'instagram']
const log = (...a) => console.log(new Date().toISOString(), ...a)

/* ------------------------------------------------------------------ base de datos (Supabase local) */
async function db(ruta, init = {}) {
  const r = await fetch(`${C.supa}/rest/v1/${ruta}`, {
    ...init,
    headers: { apikey: C.supaClave, Authorization: `Bearer ${C.supaClave}`, 'Content-Type': 'application/json', ...init.headers },
    signal: AbortSignal.timeout(15000),
  })
  if (!r.ok) throw new Error(`base de datos ${r.status}: ${(await r.text()).slice(0, 200)}`)
  return r.status === 204 || r.headers.get('content-length') === '0' ? null : r.json().catch(() => null)
}
const guardar = (m) => db('bot_mensajes?on_conflict=mid', {
  method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' }, body: JSON.stringify(m),
})

let ajustesCache = { t: 0, v: null }
async function ajustes() {
  if (Date.now() - ajustesCache.t < 30000 && ajustesCache.v) return ajustesCache.v
  const f = await db('bot_ajustes?id=eq.1&select=activo,desde,hasta,conocimiento,whatsapp,instagram')
  ajustesCache = { t: Date.now(), v: f?.[0] ?? { activo: false, desde: 22, hasta: 6, conocimiento: '', whatsapp: false, instagram: false } }
  return ajustesCache.v
}
let avisoActual = 'Funcionando.'
const avisar = (txt) => { if (txt !== avisoActual) log('estado:', txt); avisoActual = txt }
// cada conector avisa cada minuto cómo está; el núcleo lo guarda para el panel
const conexiones = {}
export function anotarConexion(canal, estado, conectado) {
  const antes = conexiones[canal]
  conexiones[canal] = { estado: String(estado || '').slice(0, 300), conectado: Boolean(conectado), visto: new Date().toISOString() }
  return antes?.estado !== conexiones[canal].estado || antes?.conectado !== conexiones[canal].conectado
}
async function latido() {
  try {
    await db('bot_ajustes?id=eq.1', { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ visto: new Date().toISOString(), estado: avisoActual, conexiones }) })
  } catch (e) { log('latido:', e.message) }
}

/* ------------------------------------------------------------------ horario */
export function horaLocal(fecha = new Date(), zona = C.zona) {
  return Number(new Intl.DateTimeFormat('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone: zona }).format(fecha))
}
export function enHorario(a, fecha = new Date(), zona = C.zona) {
  const h = horaLocal(fecha, zona)
  if (a.desde === a.hasta) return true                       // mismo número: todo el día
  return a.desde > a.hasta ? h >= a.desde || h < a.hasta : h >= a.desde && h < a.hasta
}

/* ------------------------------------------------------------------ lo que sabe el bot */
let datosCache = { mtime: 0, v: null }
function datosWeb() {
  try {
    const m = statSync(C.datos).mtimeMs
    if (m !== datosCache.mtime) datosCache = { mtime: m, v: JSON.parse(readFileSync(C.datos, 'utf8')) }
  } catch (e) { if (!datosCache.v) throw new Error(`no encuentro los datos de la web (${C.datos})`, { cause: e }) }
  return datosCache.v
}
// los cambios del panel (precio, agotado, ramos nuevos u ocultos) se aplican sobre el catálogo de la web
export function combinar(base, filas) {
  const map = new Map(base.map((r) => [r.id, { ...r, disponible: r.disponible !== false }]))
  for (const f of filas || []) {
    if (f.oculto) { map.delete(f.id); continue }
    const b = map.get(f.id)
    map.set(f.id, {
      id: f.id, nombre: f.nombre || b?.nombre || f.id, categoria: f.categoria || b?.categoria || 'Mixto',
      flores: f.flores || b?.flores || '', descripcion: f.descripcion || b?.descripcion || '',
      precio: Number(f.precio), disponible: f.disponible !== false,
    })
  }
  return [...map.values()].sort((a, b) => a.precio - b.precio)
}
let ramosCache = { t: 0, v: null }
async function ramos(d) {
  if (Date.now() - ramosCache.t < 120000 && ramosCache.v) return ramosCache.v
  let filas = []
  try { filas = await db('ramos_web?select=id,nombre,categoria,flores,descripcion,precio,disponible,oculto') } catch (e) { log('catálogo del panel:', e.message) }
  ramosCache = { t: Date.now(), v: combinar(d.ramos, filas) }
  return ramosCache.v
}

/* ------------------------------------------------------------------ tasa euro del BCV */
let tasaCache = { t: 0, v: null }
export async function tasaBCV() {
  if (tasaCache.v && Date.now() - tasaCache.t < 30 * 60000) return tasaCache.v
  const nueva = await consultarTasa()
  if (nueva) {
    tasaCache = { t: Date.now(), v: nueva }
    try { writeFileSync(C.tasaArchivo + '.tmp', JSON.stringify(nueva)); renameSync(C.tasaArchivo + '.tmp', C.tasaArchivo) } catch { /* sin disco: solo en memoria */ }
    return nueva
  }
  // sin internet o fuentes caídas: la última buena, si no tiene más de 3 días
  try {
    const g = JSON.parse(readFileSync(C.tasaArchivo, 'utf8'))
    if (g?.valor && Date.now() - new Date(g.fecha).getTime() < 3 * 864e5) { tasaCache = { t: Date.now() - 25 * 60000, v: g }; return g }
  } catch { /* nunca hubo */ }
  tasaCache = { t: Date.now() - 25 * 60000, v: null }   // reintenta en 5 min
  return null
}

/* ------------------------------------------------------------------ conversación */
const texto4000 = (t) => String(t ?? '').slice(0, 4000)
const guardarMsg = (canal, cliente, usuario, de, texto, mid) =>
  guardar({ canal, cliente: String(cliente), usuario: usuario || null, de, texto: texto4000(texto), mid: mid ? `${canal}:${mid}` : null })

async function historial(canal, cliente) {
  const desde = new Date(Date.now() - 12 * 3600e3).toISOString()
  const q = `bot_mensajes?canal=eq.${canal}&cliente=eq.${encodeURIComponent(cliente)}&creado=gte.${encodeURIComponent(desde)}&select=de,texto,creado&order=creado.desc&limit=24`
  return ((await db(q)) || []).reverse()
}

// ¿responde ahora el bot en este canal? (los conectores lo preguntan antes de mirar mensajes)
export async function permitido(canal) {
  if (!CANALES.includes(canal)) return { si: false, motivo: 'canal desconocido' }
  const a = await ajustes()
  if (!a.activo) return { si: false, motivo: 'apagado' }
  if (a[canal] === false) return { si: false, motivo: 'canal apagado' }
  if (!enHorario(a)) return { si: false, motivo: 'fuera de horario' }
  return { si: true }
}

// Guarda lo que escribió el cliente y, si toca, prepara la respuesta. No la envía: eso lo hace el conector,
// con sus pausas, y luego avisa con /enviado.
export async function decidir({ canal, cliente, usuario, mensajes }) {
  if (!CANALES.includes(canal) || !cliente) throw new Error('canal o cliente no válido')
  for (const m of mensajes || []) if (m?.texto) await guardarMsg(canal, cliente, usuario, 'cliente', m.texto, m.mid)
  const p = await permitido(canal)
  if (!p.si) return { texto: null, motivo: p.motivo }
  const hist = await historial(canal, cliente)
  if (!hist.length || hist[hist.length - 1].de !== 'cliente') return { texto: null, motivo: 'nada nuevo' }
  if (hist.some((m) => m.de === 'humano')) return { texto: null, motivo: 'el equipo está en esta conversación' }
  const delBot = hist.filter((m) => m.de === 'bot').length
  if (delBot >= C.maxPorNoche) return { texto: null, motivo: 'límite de respuestas a este cliente' }
  // lo nuevo del cliente: lo que escribió después de la última respuesta
  let i = hist.length
  while (i > 0 && hist[i - 1].de === 'cliente') i--
  const nuevo = hist.slice(i).map((m) => m.texto).join('\n')
  const d = datosWeb()
  const texto = responder({
    texto: nuevo, d, ramos: await ramos(d), conocimiento: (await ajustes()).conocimiento, primera: delBot === 0, canal,
    tasa: await tasaBCV(), anteriores: hist.filter((m) => m.de === 'bot').map((m) => m.texto),
  })
  if (!texto) return { texto: null, motivo: 'no hay nada nuevo que decir (responde el equipo)' }
  avisar('Funcionando.')
  return { texto }
}

/* ------------------------------------------------------------------ servidor (solo 127.0.0.1) */
const igual = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && timingSafeEqual(x, y) }
function leerCuerpo(req, max = 1 << 20) {
  return new Promise((ok, mal) => {
    const partes = []; let n = 0
    req.on('data', (c) => { n += c.length; if (n > max) { mal(new Error('demasiado grande')); req.destroy() } else partes.push(c) })
    req.on('end', () => ok(Buffer.concat(partes)))
    req.on('error', mal)
  })
}
const leerJson = async (req) => JSON.parse((await leerCuerpo(req)).toString('utf8') || '{}')
const json = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(obj)) }

export function crearServidor() {
  return createServer(async (req, res) => {
    const url = new URL(req.url, 'http://local')
    try {
      // nada de esto se publica en internet; y aun dentro del servidor hace falta la clave del bot
      if (req.headers['x-real-ip'] || (C.clave && !igual(req.headers['x-clave'] || '', C.clave))) { res.writeHead(403); return res.end() }
      const post = req.method === 'POST'
      if (url.pathname === '/salud') {
        const a = await ajustes().catch(() => null)
        return json(res, 200, { ok: true, tasa: tasaCache.v, activo: a?.activo, enHorario: a ? enHorario(a) : null, hora: horaLocal(), estado: avisoActual, conexiones })
      }
      if (url.pathname === '/permitido') return json(res, 200, await permitido(url.searchParams.get('canal')))
      if (url.pathname === '/estado' && post) {
        const b = await leerJson(req)
        if (!CANALES.includes(b.canal)) return json(res, 400, { error: 'canal' })
        if (anotarConexion(b.canal, b.estado, b.conectado)) latido()   // un cambio se ve en el panel enseguida
        return json(res, 200, { ok: true })
      }
      if (url.pathname === '/responder' && post) return json(res, 200, await decidir(await leerJson(req)))
      if (url.pathname === '/enviado' && post) {
        const b = await leerJson(req)
        await guardarMsg(b.canal, b.cliente, b.usuario, 'bot', b.texto, b.mid)
        return json(res, 200, { ok: true })
      }
      if (url.pathname === '/humano' && post) {
        // alguien del equipo escribió desde el teléfono: el bot se calla en esa conversación 12 horas
        const b = await leerJson(req)
        await guardarMsg(b.canal, b.cliente, b.usuario, 'humano', b.texto || '[adjunto]', b.mid)
        return json(res, 200, { ok: true })
      }
      if (url.pathname === '/probar' && post) {
        const { texto, canal } = await leerJson(req)
        const d = datosWeb(), a = await ajustes()
        const inicio = Date.now()
        const respuesta = responder({ texto: String(texto || 'Hola'), d, ramos: await ramos(d), conocimiento: a.conocimiento, primera: true,
          canal: canal === 'instagram' ? 'instagram' : 'whatsapp', tasa: await tasaBCV() })
        return json(res, 200, { respuesta, segundos: Math.round((Date.now() - inicio) / 100) / 10 })
      }
      res.writeHead(404); res.end()
    } catch (e) {
      log('petición:', url.pathname, e.message)
      if (url.pathname === '/responder') avisar(`Error preparando una respuesta: ${e.message}`)
      if (!res.headersSent) json(res, 500, { error: e.message })
    }
  })
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (!C.supaClave) { console.error('Falta SUPABASE_SERVICE_KEY'); process.exit(1) }
  crearServidor().listen(C.puerto, '127.0.0.1', () => log(`núcleo del asistente en 127.0.0.1:${C.puerto} (respuestas automáticas, sin IA)`))
  latido(); setInterval(latido, 60000)
  tasaBCV().then((t) => log(t ? `tasa euro BCV: ${t.valor} (${t.fuente})` : 'tasa euro BCV: sin respuesta de las fuentes'))
}
