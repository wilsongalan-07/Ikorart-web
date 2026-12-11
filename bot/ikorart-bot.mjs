#!/usr/bin/env node
// Ikorart · asistente nocturno de Instagram
//
// Recibe los mensajes directos de Instagram (webhook oficial de Meta), y SOLO dentro del horario fijado
// en el panel (por defecto de 10 p. m. a 6 a. m., hora de Venezuela) responde con un modelo de IA local
// (Ollama), usando la información de la web: catálogo, precios, delivery, pagos y preguntas frecuentes,
// más el texto que el equipo escriba en el panel. Solo responde a quien escribe; nunca inicia
// conversaciones. Si una persona del equipo contesta desde Instagram, el bot se calla en esa conversación.
//
// Sin dependencias: Node 22. La configuración llega por variables de entorno (/etc/ikorart/bot.env).

import { createHmac, timingSafeEqual } from 'node:crypto'
import { readFileSync, statSync, writeFileSync, renameSync } from 'node:fs'
import { createServer } from 'node:http'

const E = process.env
const C = {
  puerto: Number(E.PUERTO || 8787),
  secreto: E.IG_APP_SECRET || '',
  verificar: E.IG_VERIFY_TOKEN || '',
  tokenInicial: E.IG_TOKEN || '',
  graph: (E.GRAPH_URL || 'https://graph.instagram.com').replace(/\/+$/, ''),
  version: E.GRAPH_VERSION || 'v23.0',
  ollama: (E.OLLAMA_URL || 'http://127.0.0.1:11434').replace(/\/+$/, ''),
  modelo: E.MODELO || 'qwen3:4b',
  supa: (E.SUPABASE_URL || 'http://127.0.0.1:8000').replace(/\/+$/, ''),
  supaClave: E.SUPABASE_SERVICE_KEY || '',
  datos: E.DATOS || '/var/www/ikorart/actual/.bot/datos.json',
  estado: E.ESTADO || '/var/lib/ikorart-bot/estado.json',
  zona: E.ZONA || 'America/Caracas',
  esperaMs: Number(E.ESPERA_MS ?? 8000),        // espera a que el cliente termine de escribir
  maxPorNoche: Number(E.MAX_POR_NOCHE || 8),    // respuestas del bot por cliente en 12 horas
  pausaHumanoH: Number(E.PAUSA_HUMANO_H || 12), // si el equipo escribe, el bot se calla tantas horas
}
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
  const f = await db('bot_ajustes?id=eq.1&select=activo,desde,hasta,conocimiento')
  ajustesCache = { t: Date.now(), v: f?.[0] ?? { activo: false, desde: 22, hasta: 6, conocimiento: '' } }
  return ajustesCache.v
}
let avisoActual = 'iniciando'
const avisar = (txt) => { if (txt !== avisoActual) log('estado:', txt); avisoActual = txt }
async function latido() {
  try { await db('bot_ajustes?id=eq.1', { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ visto: new Date().toISOString(), estado: avisoActual }) }) }
  catch (e) { log('latido:', e.message) }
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

export function instrucciones(d, lista, extra, primera) {
  const sitio = d.sitio.replace(/\/+$/, '')
  const wa = d.marca.whatsappVisible
  return [
    `Eres el asistente automático de ${d.marca.nombre}, estudio floral en ${d.marca.ciudad} (${d.marca.pais}). ` +
    `Contestas mensajes directos de Instagram por la noche, cuando el equipo no está.`,
    '',
    'REGLAS',
    '- Responde siempre en español, con calidez y en pocas palabras: de 1 a 4 frases. Como mucho un emoji.',
    `- Usa SOLO la información de abajo. Si algo no está ahí, no lo inventes: di que el equipo le responde a partir de las ${d.horario.abre}.`,
    `- No confirmes pedidos, pagos, colores disponibles ni horas de entrega: eso lo confirma el equipo por WhatsApp (${wa}) en horario de atención.`,
    `- Para pedir: puede elegir su ramo en ${sitio}/catalogo y enviar el pedido por WhatsApp, o dejar aquí el ramo, la fecha, la zona de entrega y la dedicatoria para que el equipo lo confirme en la mañana.`,
    `- No escribas datos bancarios ni de pago: están en ${sitio}/pagos.`,
    '- Si piden hablar con una persona, di que el equipo le escribe en cuanto abra.',
    '- No hables de temas que no sean de la floristería. No uses formato markdown (ni asteriscos ni listas).',
    primera ? '- Es el primer mensaje de este cliente esta noche: preséntate en una frase como el asistente automático de Ikorart.' : '- Ya te presentaste antes en esta conversación: no lo repitas.',
    '',
    'INFORMACIÓN DE IKORART',
    `Horario de atención: ${d.horario.abre} a ${d.horario.cierra}. Pedidos con mínimo ${d.anticipacionDias} día(s) de anticipación.`,
    `Servicios: ${d.servicios.join(', ')}.`,
    'Catálogo (precios en dólares; en bolívares se calcula a la tasa euro del BCV del día y se confirma antes de pagar):',
    ...lista.map((r) => `- ${r.nombre} (${r.categoria}): ${r.flores}, $${r.precio}. ${r.descripcion}${r.disponible ? '' : ' AGOTADO por ahora.'}`),
    'Delivery en Valencia por zonas (se suma al total):',
    ...d.zonas.map((z) => `- $${z.precio}: ${z.lugares.join(', ')}.`),
    'Si la zona no aparece, se pide una cotización especial con costo adicional. Pick-up (retiro) gratis.',
    `Formas de pago: ${d.pagos.map((p) => `${p.nombre} (${p.resumen})`).join(' ')}`,
    'Preguntas frecuentes:',
    ...d.preguntas.map((q) => `- ${q.p} ${q.r}`),
    ...(extra?.trim() ? ['', 'INFORMACIÓN ADICIONAL DEL EQUIPO (tiene prioridad):', extra.trim()] : []),
  ].join('\n')
}

/* ------------------------------------------------------------------ IA local */
export function limpiar(t) {
  let s = String(t || '').replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/[*_#`]+/g, '').trim()
  if (s.length > 900) { const corte = s.slice(0, 900); s = corte.slice(0, Math.max(corte.lastIndexOf('. '), corte.lastIndexOf('? '), 600) + 1) }
  return s
}
async function pensar(sistema, historial) {
  const mensajes = [{ role: 'system', content: sistema }]
  for (const m of historial) {
    const role = m.de === 'cliente' ? 'user' : 'assistant'
    const ult = mensajes[mensajes.length - 1]
    if (ult.role === role) ult.content += '\n' + m.texto
    else mensajes.push({ role, content: m.texto })
  }
  const r = await fetch(`${C.ollama}/api/chat`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(180000),
    body: JSON.stringify({
      model: C.modelo, messages: mensajes, stream: false, think: false, keep_alive: '5m',
      options: { temperature: 0.3, num_ctx: 8192, num_predict: 320 },
    }),
  })
  if (!r.ok) throw new Error(`Ollama ${r.status}: ${(await r.text()).slice(0, 200)}`)
  const j = await r.json()
  return limpiar(j.message?.content)
}

/* ------------------------------------------------------------------ Instagram (API oficial) */
const leerEstado = () => { try { return JSON.parse(readFileSync(C.estado, 'utf8')) } catch { return {} } }
const escribirEstado = (s) => { try { writeFileSync(C.estado + '.tmp', JSON.stringify(s)); renameSync(C.estado + '.tmp', C.estado) } catch (e) { log('estado:', e.message) } }
const huella = (t) => createHmac('sha256', 'ikorart').update(t).digest('hex').slice(0, 16)
function token() {
  const s = leerEstado()
  // si el token del archivo de configuración cambió (nuevo token puesto con bot-vps.sh), manda ese
  if (C.tokenInicial && s.origen !== huella(C.tokenInicial)) {
    escribirEstado({ token: C.tokenInicial, origen: huella(C.tokenInicial), renovado: Date.now() })
    return C.tokenInicial
  }
  return s.token || C.tokenInicial
}
async function renovarToken() {
  const s = leerEstado(), t = token()
  if (!t || Date.now() - (s.renovado || 0) < 7 * 864e5) return
  try {
    const r = await fetch(`${C.graph}/refresh_access_token?grant_type=ig_refresh_token&access_token=${encodeURIComponent(t)}`, { signal: AbortSignal.timeout(20000) })
    const j = await r.json()
    if (!r.ok || !j.access_token) throw new Error(j.error?.message || `HTTP ${r.status}`)
    escribirEstado({ ...leerEstado(), token: j.access_token, renovado: Date.now() })
    log('token de Instagram renovado')
  } catch (e) { avisar(`No se pudo renovar el token de Instagram: ${e.message}`) }
}
async function graph(ruta, init = {}) {
  const r = await fetch(`${C.graph}/${C.version}/${ruta}`, {
    ...init, headers: { Authorization: `Bearer ${token()}`, 'Content-Type': 'application/json', ...init.headers },
    signal: AbortSignal.timeout(20000),
  })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j.error?.message || `Instagram HTTP ${r.status}`)
  return j
}
const enviar = (cliente, texto) => graph('me/messages', { method: 'POST', body: JSON.stringify({ recipient: { id: cliente }, message: { text: texto } }) })
const usuarios = new Map()
async function usuario(cliente) {
  if (usuarios.has(cliente)) return usuarios.get(cliente)
  let u = null
  try { u = (await graph(`${encodeURIComponent(cliente)}?fields=username`)).username ?? null } catch { /* Instagram no siempre lo da */ }
  usuarios.set(cliente, u)
  return u
}

/* ------------------------------------------------------------------ conversación */
const enviados = new Set()      // ids de mensajes que mandó el bot (sus «ecos» no son del equipo)
const enviando = new Map()      // cliente → texto que el bot está mandando (el eco puede llegar antes que la respuesta)
const pausas = new Map()        // cliente → hasta cuándo calla el bot (el equipo está respondiendo)
const temporizadores = new Map()
const cola = []
let ocupado = false

function planificar(cliente) {
  clearTimeout(temporizadores.get(cliente))
  temporizadores.set(cliente, setTimeout(() => {
    temporizadores.delete(cliente)
    if (!cola.includes(cliente)) cola.push(cliente)
    procesar()
  }, C.esperaMs))
}
async function procesar() {
  if (ocupado) return
  ocupado = true
  try {
    while (cola.length) {
      const cliente = cola.shift()
      try { await responder(cliente) } catch (e) { avisar(`Error respondiendo: ${e.message}`) }
    }
  } finally { ocupado = false }
}

async function responder(cliente) {
  const a = await ajustes()
  if (!a.activo || !enHorario(a)) return
  if ((pausas.get(cliente) || 0) > Date.now()) return
  const desde = new Date(Date.now() - 12 * 3600e3).toISOString()
  const hist = ((await db(`bot_mensajes?cliente=eq.${encodeURIComponent(cliente)}&creado=gte.${encodeURIComponent(desde)}&select=de,texto,creado&order=creado.desc&limit=24`)) || []).reverse()
  if (!hist.length || hist[hist.length - 1].de !== 'cliente') return   // nada nuevo que contestar
  if (hist.some((m) => m.de === 'humano')) return                       // el equipo ya está en esta conversación
  const delBot = hist.filter((m) => m.de === 'bot').length
  if (delBot >= C.maxPorNoche) return
  const d = datosWeb()
  const sistema = instrucciones(d, await ramos(d), a.conocimiento, delBot === 0)
  const inicio = Date.now()
  const texto = await pensar(sistema, hist)
  if (!texto) throw new Error('la IA no devolvió texto')
  if (!token()) { avisar('Falta conectar Instagram (token). La respuesta no se envió.'); return }
  enviando.set(cliente, texto)
  let r
  try { r = await enviar(cliente, texto) } finally { setTimeout(() => enviando.delete(cliente), 60000) }
  if (r.message_id) enviados.add(r.message_id)
  await guardar({ cliente, usuario: await usuario(cliente), de: 'bot', texto, mid: r.message_id || null })
  avisar(`Funcionando. Última respuesta en ${Math.round((Date.now() - inicio) / 1000)} s.`)
}

export async function recibir(cuerpo) {
  if (cuerpo?.object !== 'instagram') return
  for (const entrada of cuerpo.entry || []) {
    const propia = String(entrada.id || '')
    for (const ev of entrada.messaging || []) {
      const m = ev.message
      if (!m || m.is_deleted || m.is_unsupported) continue
      if (m.is_echo) {
        // mensaje que salió de la cuenta: si no lo mandó el bot, es del equipo → el bot se calla
        const cliente = String(ev.recipient?.id || '')
        if (!cliente || enviados.has(m.mid) || (m.text && enviando.get(cliente) === m.text)) continue
        pausas.set(cliente, Date.now() + C.pausaHumanoH * 3600e3)
        await guardar({ cliente, de: 'humano', texto: m.text || '[adjunto]', mid: m.mid || null }).catch((e) => log(e.message))
        continue
      }
      const cliente = String(ev.sender?.id || '')
      if (!cliente || cliente === propia) continue
      const texto = (m.text || (m.attachments?.length ? '[envió una foto o archivo]' : '')).slice(0, 2000)
      if (!texto) continue
      await guardar({ cliente, usuario: await usuario(cliente), de: 'cliente', texto, mid: m.mid || null })
      planificar(cliente)
    }
  }
}

/* ------------------------------------------------------------------ servidor web (solo 127.0.0.1) */
export function firmaValida(cuerpo, cabecera, secreto = C.secreto) {
  if (!secreto || typeof cabecera !== 'string' || !cabecera.startsWith('sha256=')) return false
  const esperada = Buffer.from('sha256=' + createHmac('sha256', secreto).update(cuerpo).digest('hex'))
  const dada = Buffer.from(cabecera)
  return esperada.length === dada.length && timingSafeEqual(esperada, dada)
}
const igual = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && timingSafeEqual(x, y) }
function leerCuerpo(req, max = 1 << 20) {
  return new Promise((ok, mal) => {
    const partes = []; let n = 0
    req.on('data', (c) => { n += c.length; if (n > max) { mal(new Error('demasiado grande')); req.destroy() } else partes.push(c) })
    req.on('end', () => ok(Buffer.concat(partes)))
    req.on('error', mal)
  })
}
const json = (res, code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(obj)) }

export function crearServidor() {
  return createServer(async (req, res) => {
    const url = new URL(req.url, 'http://local')
    try {
      if (url.pathname === '/instagram/webhook' && req.method === 'GET') {
        const ok = url.searchParams.get('hub.mode') === 'subscribe' && C.verificar && igual(url.searchParams.get('hub.verify_token') || '', C.verificar)
        res.writeHead(ok ? 200 : 403, { 'Content-Type': 'text/plain' })
        return res.end(ok ? url.searchParams.get('hub.challenge') || '' : 'no')
      }
      if (url.pathname === '/instagram/webhook' && req.method === 'POST') {
        const cuerpo = await leerCuerpo(req)
        if (!firmaValida(cuerpo, req.headers['x-hub-signature-256'])) { res.writeHead(403); return res.end() }
        res.writeHead(200); res.end('EVENT_RECEIVED')            // Meta pide respuesta rápida
        let datos; try { datos = JSON.parse(cuerpo.toString('utf8')) } catch { return }
        return recibir(datos).catch((e) => avisar(`Error guardando mensaje: ${e.message}`))
      }
      // lo siguiente solo se usa desde el propio servidor (Nginx solo publica /instagram/webhook)
      if (req.headers['x-real-ip']) { res.writeHead(404); return res.end() }
      if (url.pathname === '/salud') {
        const a = await ajustes().catch(() => null)
        return json(res, 200, { ok: true, modelo: C.modelo, instagram: Boolean(token()), activo: a?.activo, enHorario: a ? enHorario(a) : null, hora: horaLocal(), estado: avisoActual })
      }
      if (url.pathname === '/probar' && req.method === 'POST') {
        const { texto } = JSON.parse((await leerCuerpo(req, 1e4)).toString('utf8') || '{}')
        const d = datosWeb(), a = await ajustes()
        const inicio = Date.now()
        const respuesta = await pensar(instrucciones(d, await ramos(d), a.conocimiento, true), [{ de: 'cliente', texto: String(texto || 'Hola') }])
        return json(res, 200, { respuesta, segundos: Math.round((Date.now() - inicio) / 100) / 10 })
      }
      res.writeHead(404); res.end()
    } catch (e) {
      log('petición:', e.message)
      if (!res.headersSent) json(res, 500, { error: e.message })
    }
  })
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (!C.supaClave) { console.error('Falta SUPABASE_SERVICE_KEY'); process.exit(1) }
  crearServidor().listen(C.puerto, '127.0.0.1', () => log(`asistente escuchando en 127.0.0.1:${C.puerto} (modelo ${C.modelo})`))
  avisar(token() && C.secreto ? 'Funcionando.' : 'Esperando conexión con Instagram (falta token o clave secreta de la app).')
  latido(); setInterval(latido, 60000)
  renovarToken(); setInterval(renovarToken, 6 * 3600e3)
  // si Meta configuró la suscripción, asegura que la cuenta reciba los mensajes en el webhook
  if (token()) graph('me/subscribed_apps?subscribed_fields=messages', { method: 'POST' }).then(() => log('suscrito a mensajes de Instagram')).catch((e) => log('suscripción:', e.message))
}
