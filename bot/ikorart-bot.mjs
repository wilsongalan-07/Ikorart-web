#!/usr/bin/env node
// Ikorart · asistente nocturno (núcleo)
//
// El «cerebro» del bot: decide si hay que responder y qué decir, con un modelo de IA local (Ollama) y la
// información de la web (catálogo, precios, delivery, pagos y preguntas frecuentes) más lo que el equipo
// escriba en el panel. No habla con Instagram ni con WhatsApp: eso lo hacen los conectores
// (bot/whatsapp, bot/instagram), que le preguntan aquí por 127.0.0.1. Solo responde dentro del horario
// del panel (por defecto de 10 p. m. a 6 a. m., hora de Venezuela), solo a quien escribe, y se calla en
// la conversación en la que alguien del equipo conteste.
//
// Sin dependencias: Node 22. La configuración llega por variables de entorno (/etc/ikorart/bot.env).

import { timingSafeEqual } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import { createServer } from 'node:http'

const E = process.env
const C = {
  puerto: Number(E.PUERTO || 8787),
  clave: E.BOT_CLAVE || '',                     // la usan los conectores para hablar con el núcleo
  ollama: (E.OLLAMA_URL || 'http://127.0.0.1:11434').replace(/\/+$/, ''),
  modelo: E.MODELO || 'qwen3:4b-instruct-2507-q4_K_M',
  supa: (E.SUPABASE_URL || 'http://127.0.0.1:8000').replace(/\/+$/, ''),
  supaClave: E.SUPABASE_SERVICE_KEY || '',
  datos: E.DATOS || '/var/www/ikorart/actual/.bot/datos.json',
  zona: E.ZONA || 'America/Caracas',
  maxPorNoche: Number(E.MAX_POR_NOCHE || 8),    // respuestas del bot por cliente en 12 horas
  hilos: Number(E.HILOS || 4),                  // núcleos para la IA: igual al límite de CPU de Ollama (400 %)
  esperaIA: Number(E.ESPERA_IA_S || 600) * 1000, // tiempo máximo de una respuesta de la IA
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

export function instrucciones(d, lista, extra, primera, canal = 'instagram') {
  const sitio = d.sitio.replace(/\/+$/, '')
  const wa = d.marca.whatsappVisible
  const red = canal === 'whatsapp' ? 'WhatsApp' : 'Instagram'
  const confirma = canal === 'whatsapp' ? 'el equipo lo confirma por este mismo chat' : `el equipo lo confirma por WhatsApp (${wa})`
  return [
    `Eres el asistente automático de ${d.marca.nombre}, estudio floral en ${d.marca.ciudad} (${d.marca.pais}). ` +
    `Contestas los mensajes de los clientes por la noche, cuando el equipo no está.`,
    '',
    'REGLAS',
    '- Responde siempre en español, con calidez y en pocas palabras: de 1 a 4 frases. Como mucho un emoji.',
    `- Usa SOLO la información de abajo. Si algo no está ahí, no lo inventes: di que el equipo le responde a partir de las ${d.horario.abre}`,
    '- Responde directo a lo que preguntan. Si preguntan por un tipo de flor o un precio, nombra 2 o 3 opciones del catálogo con su precio; no respondas con otra pregunta.',
    `- No confirmes pedidos, pagos, colores disponibles ni horas de entrega: eso lo confirma el equipo en horario de atención.`,
    `- Para pedir: puede elegir su ramo en ${sitio}/catalogo y enviar el pedido por WhatsApp (${wa}), o dejar aquí el ramo, la fecha, la zona de entrega y la dedicatoria para que el equipo lo confirme en la mañana.`,
    `- No escribas datos bancarios ni de pago: están en ${sitio}/pagos.`,
    '- Si piden hablar con una persona, di que el equipo le escribe en cuanto abra.',
    '- Si el cliente envió una foto, audio, video o archivo (lo verás entre corchetes), no puedes verlo ni oírlo: dile que el equipo lo revisa en la mañana o pídele que lo escriba.',
    '- No hables de temas que no sean de la floristería. No uses formato markdown (ni asteriscos ni listas).',
    '',
    'INFORMACIÓN DE IKORART',
    `Horario de atención: de ${d.horario.abre} a ${d.horario.cierra}; pedidos con mínimo ${d.anticipacionDias} día(s) de anticipación.`,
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
    // lo que cambia en cada conversación va al final: así la IA reutiliza lo ya leído y responde más rápido
    '',
    `NOTA: esta conversación es por ${red}; si hay que confirmar algo, ${confirma}.`,
    primera ? 'NOTA: es el primer mensaje de este cliente esta noche: preséntate en una frase como el asistente automático de Ikorart.' : 'NOTA: ya te presentaste antes en esta conversación: no lo repitas.',
  ].join('\n')
}

/* ------------------------------------------------------------------ IA local */
export function limpiar(t) {
  let s = String(t || '')
  if (s.includes('</think>')) s = s.slice(s.lastIndexOf('</think>') + 8)   // modelos que «piensan» antes de responder
  s = s.replace(/<think>[\s\S]*/gi, '').replace(/[*_#`]+/g, '').trim()
  if (s.length > 900) { const corte = s.slice(0, 900); s = corte.slice(0, Math.max(corte.lastIndexOf('. '), corte.lastIndexOf('? '), 600) + 1) }
  return s
}
// un solo pensamiento a la vez: la IA usa varios núcleos y no debe quitarle recursos a la web
let turno = Promise.resolve()
function enCola(fn) { const p = turno.then(fn, fn); turno = p.catch(() => {}); return p }
async function pensar(sistema, historial, maxTokens = 320) {
  const mensajes = [{ role: 'system', content: sistema }]
  for (const m of historial) {
    const role = m.de === 'cliente' ? 'user' : 'assistant'
    const ult = mensajes[mensajes.length - 1]
    if (ult.role === role) ult.content += '\n' + m.texto
    else mensajes.push({ role, content: m.texto })
  }
  const r = await fetch(`${C.ollama}/api/chat`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(C.esperaIA),
    body: JSON.stringify({
      model: C.modelo, messages: mensajes, stream: false, think: false, keep_alive: '30m',
      options: { temperature: 0.3, num_ctx: 8192, num_predict: maxTokens, num_thread: C.hilos },
    }),
  })
  if (!r.ok) throw new Error(`Ollama ${r.status}: ${(await r.text()).slice(0, 200)}`)
  const j = await r.json()
  return limpiar(j.message?.content)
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
  const d = datosWeb()
  const sistema = instrucciones(d, await ramos(d), (await ajustes()).conocimiento, delBot === 0, canal)
  const inicio = Date.now()
  const texto = await enCola(() => pensar(sistema, hist))
  if (!texto) throw new Error('la IA no devolvió texto')
  avisar(`Funcionando. Última respuesta pensada en ${Math.round((Date.now() - inicio) / 1000)} s.`)
  return { texto }
}

// En el horario del bot, mantiene la IA cargada y con las instrucciones ya leídas (la primera lectura
// es lo más lento en un servidor sin tarjeta gráfica). Fuera del horario no hace nada y la IA se descarga sola.
let calentado = 0
async function calentar() {
  try {
    const a = await ajustes()
    if (!a.activo || !enHorario(a) || Date.now() - calentado < 20 * 60000) return
    calentado = Date.now()
    const d = datosWeb(), inicio = Date.now()
    await enCola(async () => pensar(instrucciones(d, await ramos(d), a.conocimiento, true), [{ de: 'cliente', texto: 'Hola' }], 1))
    log(`IA lista en ${Math.round((Date.now() - inicio) / 1000)} s`)
  } catch (e) { calentado = 0; log('calentar:', e.message) }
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
        return json(res, 200, { ok: true, modelo: C.modelo, activo: a?.activo, enHorario: a ? enHorario(a) : null, hora: horaLocal(), estado: avisoActual, conexiones })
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
        const sistema = instrucciones(d, await ramos(d), a.conocimiento, true, canal === 'whatsapp' ? 'whatsapp' : 'instagram')
        const respuesta = await enCola(() => pensar(sistema, [{ de: 'cliente', texto: String(texto || 'Hola') }]))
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
  crearServidor().listen(C.puerto, '127.0.0.1', () => log(`núcleo del asistente en 127.0.0.1:${C.puerto} (modelo ${C.modelo})`))
  latido(); setInterval(latido, 60000)
  calentar(); setInterval(calentar, 60000)
}
