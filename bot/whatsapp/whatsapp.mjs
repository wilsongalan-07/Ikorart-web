#!/usr/bin/env node
// Ikorart · conector de WhatsApp del asistente
//
// Se vincula al WhatsApp del negocio como un «dispositivo vinculado» (igual que WhatsApp Web), escaneando
// un QR desde el teléfono: Ajustes → Dispositivos vinculados → Vincular un dispositivo. No usa la API de
// Meta. Es una conexión NO oficial (librería Baileys): WhatsApp puede bloquear números que se comporten
// como robots, así que este conector va despacio a propósito:
//   · Solo responde a quien le escribe, en chats privados (nunca grupos, estados ni canales) y nunca inicia.
//   · Siempre conectado y guardando todo lo que escriben (se ve en el panel), pero solo RESPONDE dentro del
//     horario del panel (p. ej. de 8 pm a 7 am). Fuera de él no marca como leído ni escribe nada, salvo
//     una vez: a quien escribe por primera vez le da la bienvenida con el enlace de la web.
//   · Cuando el equipo confirma un pago le manda al cliente la confirmación; al marcar entregado, el agradecimiento con el enlace para su reseña (a cualquier hora).
//   · En el grupo de registro lee las órdenes del equipo («pagado», «entregado»… respondiendo a la comanda
//     o con su código) y las pasa al sistema; no contesta nada más en el grupo.
//   · Espera 2-4 s a que el cliente termine de escribir, marca como leído, se pone «escribiendo…» 1-3 s
//     y deja al menos 8 s entre respuestas (máximo 60 por hora en total): responde en unos 5-9 s.
//   · No aparece «en línea» al conectarse (el teléfono sigue recibiendo notificaciones).
//   · Si alguien del equipo escribe en un chat desde el teléfono, el bot se calla ahí 12 horas.
//   · El catálogo va con su tarjeta de enlace («Ver catálogo», se abre la web al tocarla) y cada ramo con su
//     foto. Los botones de verdad solo existen en la API oficial de Meta; aquí el menú va numerado.
//   · Los avisos para el equipo (comandas nuevas, pagos, cambios de estado de los pedidos, «quiero hablar
//     con una persona»…) van al grupo de registro del equipo (WA_GRUPO_REGISTRO: el enlace de invitación del
//     grupo, o su nombre; por defecto «Bot Registro Ikorart»). Con el enlace, si el número no está, entra solo. En ese grupo el bot solo escribe: no lee
//     ni contesta nada. Si no encuentra el grupo, los avisos llegan al chat «Tú» del número del negocio.
//
// Uso:
//   node whatsapp.mjs vincular             muestra el QR en la terminal y guarda la sesión
//   node whatsapp.mjs vincular 58412…      en vez de QR, da un código de 8 letras para el teléfono
//   node whatsapp.mjs                      servicio (lo arranca systemd: ikorart-bot-whatsapp)

import { existsSync, readFileSync } from 'node:fs'
import makeWASocket, {
  Browsers, DisconnectReason, downloadMediaMessage, fetchLatestBaileysVersion, isJidBroadcast, isJidGroup, isJidNewsletter,
  isLidUser, jidNormalizedUser, makeCacheableSignalKeyStore, normalizeMessageContent, useMultiFileAuthState,
} from 'baileys'
import pino from 'pino'
import { listo as vozLista, transcribir } from '../voz.mjs'

const E = process.env
const ESCALA = Number(E.ESCALA_TIEMPO || 1)      // solo para pruebas: acelera todas las esperas
const C = {
  nucleo: (E.NUCLEO_URL || `http://127.0.0.1:${E.PUERTO || 8787}`).replace(/\/+$/, ''),
  clave: E.BOT_CLAVE || '',
  sesion: E.WA_SESION || '/var/lib/ikorart-bot/whatsapp',
  esperaMin: Number(E.WA_ESPERA_MIN_S || 2) * 1000,    // silencio del cliente antes de contestar
  esperaMax: Number(E.WA_ESPERA_MAX_S || 4) * 1000,
  separacion: Number(E.WA_SEPARACION_S || 8) * 1000,   // mínimo entre dos respuestas del bot
  maxHora: Number(E.WA_MAX_HORA || 60),                // respuestas del bot por hora, en total (un pedido son ~12)
  edadMax: Number(E.WA_EDAD_MAX_MIN || 30) * 60000,    // no contesta mensajes más viejos que esto
  pausaHumano: Number(E.PAUSA_HUMANO_H || 12) * 3600e3,
  fotos: (E.WA_FOTOS || '/var/www/ikorart/actual/bot').replace(/\/+$/, ''),   // fotos de los ramos (public/bot)
  avisos: E.WA_AVISOS !== '0',                         // avisos para el equipo
  grupo: E.WA_GRUPO_REGISTRO ?? 'Bot Registro Ikorart', // enlace o nombre del grupo de los avisos ('' = chat «Tú»)
  avisoVozMs: Number(E.VOZ_AVISO_MS || 2500),          // si la nota tarda más que esto, avisa que la está escuchando
}
const simple = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase()
const log = (...a) => console.log(new Date().toISOString(), '[whatsapp]', ...a)
// Descarga el audio de un mensaje (cifrado por WhatsApp). Se puede cambiar en las pruebas.
let bajarAudio = (m, s) => downloadMediaMessage(m, 'buffer', {}, { logger: pino({ level: 'silent' }), reuploadRequest: s.updateMediaMessage })
export function _probarDescarga(fn) { bajarAudio = fn }
export const dormir = (ms) => new Promise((r) => setTimeout(r, ms * ESCALA))
export const azar = (a, b) => a + Math.random() * (b - a)

/* ------------------------------------------------------------------ núcleo */
export async function nucleo(ruta, cuerpo) {
  const r = await fetch(C.nucleo + ruta, {
    method: cuerpo === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Clave': C.clave },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
    signal: AbortSignal.timeout(660000),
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
// lo que se envía: texto con tarjeta de enlace, o foto del ramo con el texto debajo
const leer = (ruta) => { try { return existsSync(ruta) ? readFileSync(ruta) : null } catch { return null } }
export function mensajeDe(r, fotos = C.fotos) {
  if (r.foto && /^[a-z0-9-]+$/.test(r.foto)) {
    const img = leer(`${fotos}/ramos/${r.foto}.jpg`)
    if (img) return { image: img, mimetype: 'image/jpeg', caption: r.texto, jpegThumbnail: leer(`${fotos}/ramos/${r.foto}-mini.jpg`)?.toString('base64') }
  }
  if (r.enlace?.url && r.texto.includes(r.enlace.url)) {
    const mini = r.enlace.imagen && leer(`${fotos}/${r.enlace.imagen}-mini.jpg`)
    return { text: r.texto, linkPreview: { 'canonical-url': r.enlace.url, 'matched-text': r.enlace.url, title: r.enlace.titulo, description: r.enlace.descripcion, jpegThumbnail: mini || undefined } }
  }
  return { text: r.texto, linkPreview: null }   // sin vista previa de otros enlaces (no se consulta ninguna web)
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
  const bienvenidos = new Set()     // a quién ya se le dio la bienvenida en esta sesión
  const avisoCodigo = new Map()     // id del aviso en el grupo → código del pedido (para responderle)
  let cadena = Promise.resolve()    // los mensajes «aparte» salen de a uno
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
        // si aún no se sabe cuál es el grupo del equipo (recién reiniciado), se busca ahora antes de ignorar el mensaje
        if (!grupo.jid && C.grupo && jid && isJidGroup(jid)) await destino({ ya: true }).catch(() => {})
        if (grupo.jid && jid === grupo.jid) { await delGrupo(m, type); continue }
        if (!esPrivado(jid) || !m.message) continue
        const ts = Number(m.messageTimestamp || 0) * 1000
        if (ts && Date.now() - ts > C.edadMax) continue           // mensajes viejos (al reconectar) no se contestan
        let texto = textoDe(m.message).slice(0, 2000)
        if (!m.key.fromMe && normalizeMessageContent(m.message)?.audioMessage) texto = await notaDeVoz(m, jid, texto)
        if (!texto) continue
        const cliente = idCliente(m.key)
        if (m.key.fromMe) {
          if (enviadosBot.has(m.key.id) || cliente === propio()) continue
          // lo escribió alguien del equipo desde el teléfono → el bot no se mete en esa conversación
          humanoHasta.set(cliente, Date.now() + C.pausaHumano)
          const p = pendientes.get(jid); if (p) { clearTimeout(p.timer); pendientes.delete(jid) }
          await nucleo('/humano', { canal: 'whatsapp', cliente, texto, mid: m.key.id }).catch((e) => log(e.message))
          continue
        }
        if (type !== 'notify') continue
        if (!(await permitido())) {                                 // fuera de horario: se guarda, sin responder ni marcar leído…
          const g = await nucleo('/guardar', { canal: 'whatsapp', cliente, usuario: m.pushName || null, mensajes: [{ texto, mid: m.key.id }] }).catch((e) => { log(e.message); return {} })
          // …salvo la primera vez que alguien escribe: una bienvenida con el enlace de la web
          if (g.bienvenida && !bienvenidos.has(cliente) && (humanoHasta.get(cliente) || 0) <= Date.now()) {
            bienvenidos.add(cliente)
            enviarAparte(jid, { cliente, usuario: m.pushName || null, r: g.bienvenida, leer: [m.key], esperar: true })
          }
          continue
        }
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

  // Nota de voz → texto con el modelo de voz del servidor. Si tarda, avisa que la está escuchando (solo en el
  // horario en que el bot responde). Si no se puede, se queda como antes: la pasa a una persona del equipo.
  async function notaDeVoz(m, jid, respaldo) {
    if (!vozLista()) return respaldo
    const enHorario = await permitido().catch(() => false)
    let aviso = null
    if (enHorario) aviso = setTimeout(() => {
      sock.sendMessage(jid, { text: '🎧 Estoy escuchando tu nota de voz, dame un momento 🌸', linkPreview: null })
        .then((e) => { if (e?.key?.id) enviadosBot.add(e.key.id); return nucleo('/enviado', { canal: 'whatsapp', cliente: idCliente(m.key), texto: '🎧 Estoy escuchando tu nota de voz, dame un momento 🌸', mid: e?.key?.id, aparte: true }) })
        .catch((e) => log('aviso de voz:', e.message))
    }, C.avisoVozMs * ESCALA)
    let texto = null
    try { texto = await transcribir(await bajarAudio(m, sock)) }
    catch (e) { log('nota de voz:', e.message) }
    finally { clearTimeout(aviso) }
    return texto ? `[transcrito de una nota de voz] ${texto}` : respaldo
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
    await dormir(azar(800, 1500))
    await sock.sendPresenceUpdate('composing', jid).catch(() => {})
    await dormir(Math.min(3000, Math.max(1200, r.texto.length * 12)) + azar(0, 600))
    await sock.sendPresenceUpdate('paused', jid).catch(() => {})
    let enviado
    try { enviado = await sock.sendMessage(jid, mensajeDe(r)) }
    catch (e) { if (!r.foto && !r.enlace) throw e; log('envío con foto o tarjeta:', e.message); enviado = await sock.sendMessage(jid, { text: r.texto, linkPreview: null }) }
    if (enviado?.key?.id) enviadosBot.add(enviado.key.id)
    ultimoEnvio = Date.now(); envios.push(ultimoEnvio)
    await sock.sendPresenceUpdate('unavailable').catch(() => {})   // vuelve a «desconectado»
    await nucleo('/enviado', { canal: 'whatsapp', cliente: p.cliente, usuario: p.usuario, texto: r.texto, mid: enviado?.key?.id, ticket: r.ticket }).catch((e) => log(e.message))
    avisosAhora()
    est.texto = `Conectado. Última respuesta: ${new Date().toLocaleTimeString('es-VE', { timeZone: 'America/Caracas' })}.`
    log(`respondió a ${p.cliente}`)
  }

  // avisos para el equipo → grupo de registro (o chat «Tú» del número del negocio si no está)
  let grupo = { jid: '', t: 0 }
  // WA_GRUPO_REGISTRO puede ser el enlace de invitación del grupo (chat.whatsapp.com/…) o su nombre
  const codigoInvitacion = (v) => (String(v).match(/chat\.whatsapp\.com\/(?:invite\/)?([A-Za-z0-9]{10,})/) || String(v).trim().match(/^([A-Za-z0-9]{20,})$/) || [])[1] || ''
  async function buscarGrupo() {
    const codigo = codigoInvitacion(C.grupo)
    if (codigo) {
      const info = await sock.groupGetInviteInfo(codigo)           // no entra al grupo: solo lee a cuál apunta
      if (!info?.id) throw new Error('el enlace del grupo no es válido o lo cambiaron')
      const soyMiembro = await sock.groupMetadata(info.id).then(() => true, () => false)
      if (!soyMiembro) { log(`entrando al grupo «${info.subject}» con el enlace`); await sock.groupAcceptInvite(codigo) }
      return { id: info.id, subject: info.subject }
    }
    const todos = Object.values((await sock.groupFetchAllParticipating()) || {})
    const g = todos.find((x) => simple(x.subject) === simple(C.grupo))
    if (!g) log(`no encontré el grupo «${C.grupo}». Grupos de este número: ${todos.map((x) => `«${x.subject}»`).join(', ') || 'ninguno'}`)
    return g || null
  }
  async function destino({ ya = false } = {}) {
    if (!C.grupo) return propio()
    // se busca una vez cada 6 h si lo encontró, o cada minuto si todavía no (sin él, el bot no lee las órdenes
    // ni las consultas del equipo)
    if (Date.now() - grupo.t > (grupo.jid ? 6 * 3600e3 : ya ? 10000 : 60000)) {
      grupo.t = Date.now()
      try {
        const g = await buscarGrupo()
        if (g && g.id !== grupo.jid) log(`avisos al grupo «${g.subject}»`)
        if (!g && !grupo.jid) log('los avisos van al chat «Tú» mientras tanto')
        grupo.jid = g?.id || ''
      } catch (e) { log('grupo de registro:', e.message) }
    }
    return grupo.jid || propio()
  }
  let enviandoAvisos = false
  async function avisosAhora() {
    if (!C.avisos || enviandoAvisos || !propio()) return
    enviandoAvisos = true
    try {
      const { avisos = [], detalle } = await nucleo('/avisos')
      const lista = Array.isArray(detalle) ? detalle : avisos.map((texto) => ({ texto, codigo: null }))
      const a_quien = lista.length ? await destino() : ''
      for (const a of lista) {
        const m = await sock.sendMessage(a_quien, { text: a.texto, linkPreview: null }).catch((e) => log('aviso:', e.message))
        if (m?.key?.id) {
          enviadosBot.add(m.key.id)
          if (a.codigo) { avisoCodigo.set(m.key.id, a.codigo); if (avisoCodigo.size > 500) avisoCodigo.delete(avisoCodigo.keys().next().value) }
        }
        await dormir(1500)
      }
    } catch (e) { log('avisos:', e.message) } finally { enviandoAvisos = false }
  }

  // Un mensaje que no es respuesta del menú (bienvenida, confirmación, reseña): con las mismas pausas y el
  // mismo límite por hora que las respuestas, para no parecer un robot.
  function enviarAparte(jid, { cliente, usuario = null, r, leer = [], esperar = false }) {
    cadena = cadena.then(async () => {
      const hora = Date.now() - 3600e3
      while (envios.length && envios[0] < hora) envios.shift()
      if (envios.length >= C.maxHora) { log(`sin enviar a ${cliente}: límite por hora`); return }
      if (esperar) await dormir(azar(C.esperaMin, C.esperaMax))
      const espera = ultimoEnvio + azar(C.separacion, C.separacion * 1.6) - Date.now()
      if (espera > 0) await dormir(espera)
      if (leer.length) await sock.readMessages(leer).catch(() => {})
      await dormir(azar(800, 1500))
      await sock.sendPresenceUpdate('composing', jid).catch(() => {})
      await dormir(Math.min(3000, Math.max(1200, r.texto.length * 12)) + azar(0, 600))
      await sock.sendPresenceUpdate('paused', jid).catch(() => {})
      let enviado
      try { enviado = await sock.sendMessage(jid, mensajeDe(r)) }
      catch (e) { if (!r.enlace) throw e; enviado = await sock.sendMessage(jid, { text: r.texto, linkPreview: null }) }
      if (enviado?.key?.id) enviadosBot.add(enviado.key.id)
      ultimoEnvio = Date.now(); envios.push(ultimoEnvio)
      await sock.sendPresenceUpdate('unavailable').catch(() => {})
      await nucleo('/enviado', { canal: 'whatsapp', cliente, usuario, texto: r.texto, mid: enviado?.key?.id, aparte: true }).catch((e) => log(e.message))
      log(`mensaje aparte a ${cliente}`)
    }).catch((e) => log('mensaje aparte:', e.message))
    return cadena
  }

  let enviandoSalientes = false
  // Confirmación del pago y reseña al entregar: salen AUNQUE el equipo haya escrito en ese chat (no miran
  // humanoHasta) y a cualquier hora. Son las únicas excepciones a la pausa de 12 horas.
  async function salientesAhora() {
    if (enviandoSalientes) return
    enviandoSalientes = true
    try {
      const { salientes = [] } = await nucleo('/salientes')
      for (const x of salientes) if (x.canal === 'whatsapp' && x.cliente && x.texto) enviarAparte(x.cliente, { cliente: x.cliente, r: { texto: x.texto } })
    } catch (e) { log('salientes:', e.message) } finally { enviandoSalientes = false }
  }

  // Grupo de registro: solo se leen las órdenes del equipo; lo demás se ignora y el bot no conversa ahí.
  async function delGrupo(m, type) {
    if (type !== 'notify' || !m.message || enviadosBot.has(m.key.id)) return
    const ts = Number(m.messageTimestamp || 0) * 1000
    if (ts && Date.now() - ts > C.edadMax) return
    let texto = textoDe(m.message).slice(0, 500)
    // el equipo también puede hablar en el grupo: una nota de voz se transcribe y se trata como texto (sin aviso)
    if (normalizeMessageContent(m.message)?.audioMessage && vozLista()) {
      const t = await transcribir(await bajarAudio(m, sock)).catch((e) => { log('nota de voz del grupo:', e.message); return null })
      if (t) texto = t.slice(0, 500)
    }
    if (!texto) return
    const ctx = normalizeMessageContent(m.message)?.extendedTextMessage?.contextInfo
    const codigo = ctx?.stanzaId ? avisoCodigo.get(ctx.stanzaId) || null : null
    const r = await nucleo('/grupo', { texto, codigo, autor: m.pushName || null }).catch((e) => { log('grupo:', e.message); return {} })
    if (r.respuesta) {                                      // una consulta del panel: responde citando la pregunta
      await sock.sendPresenceUpdate('composing', grupo.jid).catch(() => {})
      await dormir(azar(900, 1800) * ESCALA)
      const e = await sock.sendMessage(grupo.jid, { text: r.respuesta, linkPreview: null }, r.citar === false ? {} : { quoted: m }).catch((x) => { log('grupo:', x.message); return null })
      if (e?.key?.id) enviadosBot.add(e.key.id)
      await sock.sendPresenceUpdate('paused', grupo.jid).catch(() => {})
      return
    }
    if (!r.orden) return
    if (r.error) {
      const e = await sock.sendMessage(grupo.jid, { text: r.error, linkPreview: null }, { quoted: m }).catch(() => null)
      if (e?.key?.id) enviadosBot.add(e.key.id)
      return
    }
    await sock.sendMessage(grupo.jid, { react: { text: r.igual ? '👌' : '✅', key: m.key } }).catch(() => {})
    log(`grupo: #${r.codigo} → ${r.orden}${r.igual ? ' (ya estaba)' : ''}`)
    await avisosAhora()
    await salientesAhora()
  }

  return { recibir, est, pendientes, cola, enviadosBot, humanoHasta, procesar, avisosAhora, salientesAhora, destino, enviarAparte }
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
  if (!vincular) {
    setInterval(latido, 60000)
    setInterval(() => { if (conector?.est.conectado) { conector.avisosAhora(); conector.salientesAhora() } }, 30000)   // también los de Instagram
  }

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
          // busca el grupo de registro al conectarse; si WhatsApp no contesta, reintenta (5 s, 1, 2, 4… hasta 15 min)
          const buscar = (espera) => setTimeout(async () => {
            if (fin || !e.conectado) return
            const jid = await conector?.destino().catch(() => '')
            if (!jid || !String(jid).endsWith('@g.us')) buscar(Math.min(espera * 2, 15 * 60000))
          }, espera)
          buscar(5000)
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
