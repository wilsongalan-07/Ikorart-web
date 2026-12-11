#!/usr/bin/env node
// Ikorart · conector de WhatsApp del asistente nocturno
//
// Se vincula al WhatsApp del negocio como un «dispositivo vinculado» (igual que WhatsApp Web), escaneando
// un QR desde el teléfono: Ajustes → Dispositivos vinculados → Vincular un dispositivo. No usa la API de
// Meta. Es una conexión NO oficial (librería Baileys): WhatsApp puede bloquear números que se comporten
// como robots, así que este conector va despacio a propósito:
//   · Solo responde a quien le escribe, en chats privados (nunca grupos, estados ni canales) y nunca inicia.
//   · Solo dentro del horario del panel. Fuera de él no lee, no marca como leído y no escribe nada.
//   · Espera a que el cliente termine de escribir, marca como leído, se pone «escribiendo…» un tiempo
//     acorde al largo del mensaje y deja al menos 25 s entre respuestas (máximo 20 por hora en total).
//   · No aparece «en línea» al conectarse (el teléfono sigue recibiendo notificaciones).
//   · Si alguien del equipo escribe en un chat desde el teléfono, el bot se calla ahí 12 horas.
//
// Uso:
//   node whatsapp.mjs vincular             muestra el QR en la terminal y guarda la sesión
//   node whatsapp.mjs vincular 58412…      en vez de QR, da un código de 8 letras para el teléfono
//   node whatsapp.mjs                      servicio (lo arranca systemd: ikorart-bot-whatsapp)

import { existsSync } from 'node:fs'
import makeWASocket, {
  Browsers, DisconnectReason, fetchLatestBaileysVersion, isJidBroadcast, isJidGroup, isJidNewsletter,
  isLidUser, jidNormalizedUser, makeCacheableSignalKeyStore, normalizeMessageContent, useMultiFileAuthState,
} from 'baileys'
import pino from 'pino'

const E = process.env
const ESCALA = Number(E.ESCALA_TIEMPO || 1)      // solo para pruebas: acelera todas las esperas
const C = {
  nucleo: (E.NUCLEO_URL || `http://127.0.0.1:${E.PUERTO || 8787}`).replace(/\/+$/, ''),
  clave: E.BOT_CLAVE || '',
  sesion: E.WA_SESION || '/var/lib/ikorart-bot/whatsapp',
  esperaMin: Number(E.WA_ESPERA_MIN_S || 12) * 1000,   // silencio del cliente antes de contestar
  esperaMax: Number(E.WA_ESPERA_MAX_S || 30) * 1000,
  separacion: Number(E.WA_SEPARACION_S || 25) * 1000,  // mínimo entre dos respuestas del bot
  maxHora: Number(E.WA_MAX_HORA || 20),                // respuestas del bot por hora, en total
  edadMax: Number(E.WA_EDAD_MAX_MIN || 30) * 60000,    // no contesta mensajes más viejos que esto
  pausaHumano: Number(E.PAUSA_HUMANO_H || 12) * 3600e3,
}
const log = (...a) => console.log(new Date().toISOString(), '[whatsapp]', ...a)
export const dormir = (ms) => new Promise((r) => setTimeout(r, ms * ESCALA))
export const azar = (a, b) => a + Math.random() * (b - a)

/* ------------------------------------------------------------------ núcleo */
export async function nucleo(ruta, cuerpo) {
  const r = await fetch(C.nucleo + ruta, {
    method: cuerpo === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Clave': C.clave },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
    signal: AbortSignal.timeout(240000),
  })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(`núcleo ${ruta}: ${j.error || r.status}`)
  return j
}

/* ------------------------------------------------------------------ mensajes */
// Lo que el cliente escribió, en texto. Lo que no es texto se describe; reacciones, stickers y avisos se ignoran.
export function textoDe(message) {
  const m = normalizeMessageContent(message)
  if (!m) return ''
  if (m.conversation) return m.conversation
  if (m.extendedTextMessage?.text) return m.extendedTextMessage.text
  if (m.imageMessage) return m.imageMessage.caption ? `[envió una foto] ${m.imageMessage.caption}` : '[envió una foto]'
  if (m.videoMessage) return m.videoMessage.caption ? `[envió un video] ${m.videoMessage.caption}` : '[envió un video]'
  if (m.audioMessage) return '[envió una nota de voz]'
  if (m.documentMessage) return '[envió un archivo]'
  if (m.locationMessage || m.liveLocationMessage) return '[envió una ubicación]'
  if (m.contactMessage || m.contactsArrayMessage) return '[envió un contacto]'
  return ''
}
const esPrivado = (jid) => Boolean(jid) && !isJidGroup(jid) && !isJidBroadcast(jid) && !isJidNewsletter(jid) && !jid.endsWith('@newsletter')
// el mismo cliente puede llegar con su número o con su id «LID»: se guarda por número cuando se conoce
export const idCliente = (key) => jidNormalizedUser(isLidUser(key.remoteJid) && key.remoteJidAlt ? key.remoteJidAlt : key.remoteJid)

/* ------------------------------------------------------------------ el conector */
export function crearConector(sock, { propio = () => '' } = {}) {
  const pendientes = new Map()      // jid → { cliente, usuario, mensajes: [{texto, mid, key}], timer, version }
  const enviadosBot = new Set()     // ids de mensajes que mandó el bot
  const humanoHasta = new Map()     // cliente → hasta cuándo calla el bot (el equipo escribió)
  const envios = []                 // horas de las últimas respuestas (límite por hora)
  const cola = []
  let ultimoEnvio = 0, ocupado = false
  let permiso = { si: false, t: 0 }
  const est = { texto: 'Conectando…', conectado: false }

  async function permitido() {
    if (Date.now() - permiso.t < 60000) return permiso.si
    try { permiso = { si: (await nucleo('/permitido?canal=whatsapp')).si === true, t: Date.now() } }
    catch (e) { log(e.message); permiso = { si: false, t: Date.now() } }
    return permiso.si
  }

  async function recibir({ messages, type }) {
    for (const m of messages || []) {
      try {
        const jid = m.key?.remoteJid
        if (!esPrivado(jid) || !m.message) continue
        const ts = Number(m.messageTimestamp || 0) * 1000
        if (ts && Date.now() - ts > C.edadMax) continue           // mensajes viejos (al reconectar) no se contestan
        const texto = textoDe(m.message).slice(0, 2000)
        if (!texto) continue
        const cliente = idCliente(m.key)
        if (m.key.fromMe) {
          if (enviadosBot.has(m.key.id) || cliente === propio()) continue
          // lo escribió alguien del equipo desde el teléfono → el bot no se mete en esa conversación
          humanoHasta.set(cliente, Date.now() + C.pausaHumano)
          const p = pendientes.get(jid); if (p) { clearTimeout(p.timer); pendientes.delete(jid) }
          if (await permitido()) await nucleo('/humano', { canal: 'whatsapp', cliente, texto, mid: m.key.id }).catch((e) => log(e.message))
          continue
        }
        if (type !== 'notify') continue
        if (!(await permitido())) continue                         // fuera de horario: ni se lee ni se guarda
        if ((humanoHasta.get(cliente) || 0) > Date.now()) continue
        const p = pendientes.get(jid) || { cliente, mensajes: [], version: 0 }
        p.usuario = m.pushName || p.usuario || null
        p.mensajes.push({ texto, mid: m.key.id, key: m.key })
        p.version++
        clearTimeout(p.timer)
        p.timer = setTimeout(() => { if (!cola.includes(jid)) cola.push(jid); procesar() }, azar(C.esperaMin, C.esperaMax) * ESCALA)
        pendientes.set(jid, p)
      } catch (e) { log('mensaje:', e.message) }
    }
  }

  async function procesar() {
    if (ocupado) return
    ocupado = true
    try { while (cola.length) await responder(cola.shift()).catch((e) => { log('respuesta:', e.message); est.texto = `Error: ${e.message}` }) }
    finally { ocupado = false }
  }

  async function responder(jid) {
    const p = pendientes.get(jid)
    if (!p) return
    const version = p.version, lote = p.mensajes.splice(0)
    if ((humanoHasta.get(p.cliente) || 0) > Date.now()) { pendientes.delete(jid); return }
    const r = await nucleo('/responder', { canal: 'whatsapp', cliente: p.cliente, usuario: p.usuario, mensajes: lote.map(({ texto, mid }) => ({ texto, mid })) })
    // mientras la IA pensaba el cliente siguió escribiendo: se contesta todo junto en la próxima vuelta
    if (p.version !== version) return
    pendientes.delete(jid)
    if (!r.texto) { if (r.motivo) log(`no responde a ${p.cliente}: ${r.motivo}`); return }
    const hora = Date.now() - 3600e3
    while (envios.length && envios[0] < hora) envios.shift()
    if (envios.length >= C.maxHora) { est.texto = `Pausa: ya respondió ${C.maxHora} mensajes en la última hora.`; return }
    if ((humanoHasta.get(p.cliente) || 0) > Date.now()) return
    // como una persona: separa las respuestas, lee, escribe un rato y envía
    const espera = ultimoEnvio + azar(C.separacion, C.separacion * 1.6) - Date.now()
    if (espera > 0) await dormir(espera)
    await sock.readMessages(lote.map((x) => x.key)).catch(() => {})
    await dormir(azar(2000, 6000))
    await sock.sendPresenceUpdate('composing', jid).catch(() => {})
    await dormir(Math.min(14000, Math.max(3500, r.texto.length * 55)) + azar(0, 2500))
    await sock.sendPresenceUpdate('paused', jid).catch(() => {})
    const enviado = await sock.sendMessage(jid, { text: r.texto })
    if (enviado?.key?.id) enviadosBot.add(enviado.key.id)
    ultimoEnvio = Date.now(); envios.push(ultimoEnvio)
    await sock.sendPresenceUpdate('unavailable').catch(() => {})   // vuelve a «desconectado»
    await nucleo('/enviado', { canal: 'whatsapp', cliente: p.cliente, usuario: p.usuario, texto: r.texto, mid: enviado?.key?.id }).catch((e) => log(e.message))
    est.texto = `Conectado. Última respuesta: ${new Date().toLocaleTimeString('es-VE', { timeZone: 'America/Caracas' })}.`
    log(`respondió a ${p.cliente}`)
  }

  return { recibir, est, pendientes, cola, enviadosBot, humanoHasta, procesar }
}

/* ------------------------------------------------------------------ conexión */
async function conectar({ vincular = false, numero = '' } = {}) {
  const logger = pino({ level: E.WA_LOG || 'silent' })
  const { state, saveCreds } = await useMultiFileAuthState(C.sesion)
  let version
  try { version = (await fetchLatestBaileysVersion()).version } catch { /* usa la de la librería */ }
  let codigoPedido = false, intentos = 0, conector = null, fin = false
  const est = { texto: 'Conectando…', conectado: false }
  const latido = async () => {
    if (vincular) return
    const e = conector?.est || est
    await nucleo('/estado', { canal: 'whatsapp', estado: e.texto, conectado: e.conectado }).catch(() => {})
  }
  if (!vincular) setInterval(latido, 60000)

  return new Promise((terminar) => {
    const abrir = () => {
      const sock = makeWASocket({
        version, logger, browser: Browsers.ubuntu('Chrome'),
        auth: { creds: state.creds, keys: makeCacheableSignalKeyStore(state.keys, logger) },
        markOnlineOnConnect: false, syncFullHistory: false, shouldSyncHistoryMessage: () => false,
        getMessage: async () => undefined,
      })
      sock.ev.on('creds.update', saveCreds)
      if (!vincular) {
        conector = crearConector(sock, { propio: () => (sock.user?.id ? jidNormalizedUser(sock.user.id) : '') })
        sock.ev.on('messages.upsert', conector.recibir)
      }
      sock.ev.on('connection.update', async (u) => {
        const e = conector?.est || est
        if (u.qr && vincular && !numero) {
          const QR = (await import('qrcode')).default
          console.log('\nEscanea este QR con el teléfono del negocio: WhatsApp → Ajustes → Dispositivos vinculados → Vincular un dispositivo\n')
          console.log(await QR.toString(u.qr, { type: 'terminal', small: true }))
        }
        if (u.qr && vincular && numero && !codigoPedido) {
          codigoPedido = true
          const codigo = await sock.requestPairingCode(numero.replace(/\D/g, ''))
          console.log(`\nEn el teléfono: WhatsApp → Ajustes → Dispositivos vinculados → Vincular un dispositivo →\n«Vincular con el número de teléfono» y escribe este código:  ${codigo.slice(0, 4)}-${codigo.slice(4)}\n`)
        }
        if (u.qr && !vincular) {
          e.texto = 'Sin vincular: en el servidor ejecuta bot-vps.sh whatsapp'; e.conectado = false
          log(e.texto); await latido(); fin = true; sock.end(undefined); return terminar(3)
        }
        if (u.connection === 'open') {
          intentos = 0
          e.texto = 'Conectado.'; e.conectado = true
          log(`conectado como ${sock.user?.id?.split(':')[0] || '?'}`)
          if (vincular) {
            console.log(`\nVinculado: +${sock.user?.id?.split(/[:@]/)[0] || ''}. Ya puedes cerrar esto.`)
            await dormir(4000); fin = true; sock.end(undefined); return terminar(0)
          }
          await latido()
        }
        if (u.connection === 'close' && !fin) {
          e.conectado = false
          const codigo = u.lastDisconnect?.error?.output?.statusCode
          if (codigo === DisconnectReason.loggedOut || codigo === DisconnectReason.connectionReplaced || codigo === DisconnectReason.forbidden) {
            e.texto = codigo === DisconnectReason.connectionReplaced
              ? 'Otra conexión abrió esta sesión. Vuelve a vincular: bot-vps.sh whatsapp'
              : 'La sesión se cerró desde el teléfono (o WhatsApp la bloqueó). Vuelve a vincular: bot-vps.sh whatsapp'
            log(e.texto); await latido(); fin = true; return terminar(3)
          }
          // cortes normales: se reconecta solo, cada vez esperando más (máx. 5 min)
          const espera = codigo === DisconnectReason.restartRequired ? 500 : Math.min(300000, 5000 * 2 ** intentos++)
          e.texto = `Reconectando (motivo ${codigo ?? 'desconocido'})…`
          log(e.texto); setTimeout(abrir, espera)
        }
      })
    }
    abrir()
  })
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [orden, numero] = process.argv.slice(2)
  if (orden === 'vincular') {
    process.exit(await conectar({ vincular: true, numero: numero || '' }))
  } else {
    if (!existsSync(`${C.sesion}/creds.json`)) {
      log('sin vincular: ejecuta bot-vps.sh whatsapp')
      await nucleo('/estado', { canal: 'whatsapp', estado: 'Sin vincular: en el servidor ejecuta bot-vps.sh whatsapp', conectado: false }).catch(() => {})
      process.exit(3)
    }
    process.exit(await conectar())
  }
}
