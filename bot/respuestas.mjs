// Ikorart · motor de conversación del asistente (sin IA)
//
// Atiende como el WhatsApp de una floristería: saluda según la hora, se presenta y muestra un menú
// numerado; envía el catálogo con su tarjeta «Ver catálogo», la foto y el precio (en $ y Bs) de cada ramo,
// recomienda por ocasión o presupuesto, da delivery por zona, formas de pago, tasa euro del BCV, cuidados y
// el estado del pedido; y toma comandas paso a paso (ramo, color, entrega, fecha, tarjeta, nombre y pago),
// con resumen, total y los datos para pagar. Lo que no sabe, se lo pasa a una persona del equipo.
// Lo que el equipo escribe en el panel («palabras: respuesta») tiene prioridad.
// No tiene efectos: recibe el estado de la conversación y devuelve la respuesta y el estado nuevo.

/* ------------------------------------------------------------------ texto */
export const normalizar = (t) => String(t ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9$]+/g, ' ').replace(/\s+/g, ' ').trim()
const tiene = (n, ...pal) => pal.some((p) => new RegExp(`(^| )${p}( |$)`).test(n))
const empieza = (n, ...raices) => raices.some((r) => new RegExp(`(^| )${r}`).test(n))
const bs = (v) => new Intl.NumberFormat('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v)
const usd = (v) => `$${Number.isInteger(v) ? v : v.toFixed(2)}`
const fechaCorta = (iso) => {
  try { return new Date(iso).toLocaleDateString('es-VE', { timeZone: 'America/Caracas', day: 'numeric', month: 'short' }) } catch { return '' }
}

/* ------------------------------------------------------------------ catálogo */
// raíz de cada categoría para reconocer «rosa», «rosas», «girasol», «girasoles»…
const RAICES = { rosas: 'rosa', girasoles: 'girasol', gerberas: 'gerbera', lirios: 'lirio', mixto: 'mixt|combinad' }
const raizCategoria = (cat) => RAICES[normalizar(cat)] || normalizar(cat).replace(/(es|s)$/, '')

export function ramosNombrados(n, lista) {
  return lista.filter((r) => { const k = normalizar(r.nombre); return k.length > 3 && new RegExp(`(^| )${k}( |$)`).test(n) })
}
export function categoriasNombradas(n, lista) {
  const cats = [...new Set(lista.map((r) => r.categoria))]
  return cats.filter((c) => empieza(n, raizCategoria(c)))
}

/* ------------------------------------------------------------------ delivery */
const limpiarLugar = (l) => normalizar(l).replace(/^(av|c c|cc|urb|sector) /, '')
export function zonaDe(n, zonas) {
  let mejor = null
  for (const z of zonas) for (const l of z.lugares) {
    const k = limpiarLugar(l)
    if (k.length < 4 || !new RegExp(`(^| )${k}( |$)`).test(n)) continue
    if (!mejor || k.length > mejor.k.length) mejor = { k, lugar: l, precio: z.precio }
  }
  return mejor
}

/* ------------------------------------------------------------------ lo que escribe el equipo en el panel */
// «girasoles, sunflower: Esta semana hay girasoles con 20% de descuento.» → si el cliente dice alguna de las
// palabras, se responde eso. Las líneas sin «:» son avisos que se añaden cuando el cliente toca ese tema.
export function reglasDelEquipo(texto) {
  const reglas = [], avisos = []
  for (const linea of String(texto || '').split('\n').map((l) => l.replace(/^\s*[-•*]\s*/, '').trim()).filter(Boolean)) {
    const i = linea.indexOf(':')
    if (i > 0 && i < 80 && !/https?$/i.test(linea.slice(0, i))) {
      const claves = linea.slice(0, i).split(/[,;/]| o /).map(normalizar).filter((c) => c.length >= 3)
      const resp = linea.slice(i + 1).trim()
      if (claves.length && resp) { reglas.push({ claves, resp }); continue }
    }
    avisos.push(linea)
  }
  return { reglas, avisos }
}
const VACIAS = new Set('para como cuanto donde tienen hacen puedo quiero sobre desde hasta cuando estan esta este esto ustedes porque buenas noches gracias hola'.split(' '))
const palabrasClave = (n) => n.split(' ').filter((w) => w.length >= 5 && !VACIAS.has(w))

/* ------------------------------------------------------------------ montos */
export function montoPedido(n) {
  const m = n.match(/(?:\$ ?(\d+(?:[.,]\d+)?)|(\d+(?:[.,]\d+)?) ?(?:\$|dolares|dolar|usd|euros?))/)
  return m ? Number((m[1] || m[2]).replace(',', '.')) : null
}

const pregunta = (d, re) => d.preguntas.find((q) => re.test(normalizar(q.p)))?.r

/* ------------------------------------------------------------------ hora y horario de atención */
export function horaMinuto(ahora = new Date(), zona = 'America/Caracas') {
  const p = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: 'numeric', hourCycle: 'h23', timeZone: zona }).formatToParts(ahora)
  return { h: Number(p.find((x) => x.type === 'hour').value), m: Number(p.find((x) => x.type === 'minute').value) }
}
const aMinutos = (s, def) => {
  const m = normalizar(s).match(/(\d{1,2}) (\d{2}) ?([ap])/)
  if (!m) return def
  return ((Number(m[1]) % 12) + (m[3] === 'p' ? 12 : 0)) * 60 + Number(m[2])
}
const franja = (h) => (h >= 5 && h < 12 ? 'Buenos días' : h >= 12 && h < 19 ? 'Buenas tardes' : 'Buenas noches')
/** Primer mensaje de alguien que nunca nos había escrito (aunque el bot esté fuera de su horario): se presenta
 *  y comparte la página principal (no el catálogo directo), para que la recorra con calma. */
export function bienvenida(d, { nombre = '', ahora = new Date(), enHorarioBot = false } = {}) {
  const sitio = d.sitio.replace(/\/+$/, '')
  const quien = nombre ? `, ${String(nombre).split(' ')[0]}` : ''
  const texto = [
    `¡Hola${quien}! ${franja(horaMinuto(ahora).h)} 🌸`,
    `Soy el asistente de *${d.marca.nombre}*, un gusto conocerte.`,
    '',
    `Te comparto nuestra página web 💐 Ahí puedes deslizar y conocer todo nuestro catálogo, precios y formas de entrega:`,
    sitio,
    '',
    enHorarioBot ? 'Cuando quieras, escríbeme *menu* y te ayudo con tu pedido.' : `Alguien del equipo te responde ${cuandoEquipo(d, ahora)} ✨`,
  ].join('\n')
  return { texto, enlace: { url: sitio, titulo: `${d.marca.nombre} · ${d.marca.lema}`, descripcion: 'Ramos hechos a mano, catálogo y delivery en Valencia.', imagen: 'catalogo' } }
}

/** Al confirmarse el pago: el pedido queda agendado. */
export function confirmacionPago(d, p) {
  const nombre = String(p.cliente_nombre || '').split(' ')[0]
  const cuando = [p.para_fecha ? new Date(`${p.para_fecha}T12:00:00Z`).toLocaleDateString('es-VE', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }) : '', p.para_hora || p.para_texto].filter(Boolean).join(', ')
  return [
    `✅ ¡Listo${nombre ? `, ${nombre}` : ''}! Recibimos tu pago y tu pedido *#${p.codigo}* quedó confirmado y agendado 💐`,
    cuando ? `📅 ${cuando}` : '',
    p.entrega === 'delivery' ? `🚚 Delivery${p.zona ? ` a ${p.zona}` : ''}` : p.entrega ? '🏠 Retiro en el estudio' : '',
    '',
    `Ya lo estamos preparando con mucho cariño. ¡Gracias por elegir ${d.marca.nombre}! 🌸`,
  ].filter((l, i, a) => l !== '' || (a[i - 1] !== '' && i > 0)).join('\n')
}

/** Cuando el ramo ya se entregó: agradecimiento y el enlace para la reseña. */
export function entregadoYResena(d, p) {
  const sitio = d.sitio.replace(/\/+$/, '')
  const nombre = String(p.cliente_nombre || '').split(' ')[0]
  return [
    `🎉 ¡Hola${nombre ? `, ${nombre}` : ''}! Tu ramo *#${p.codigo}* ya fue entregado 💐`,
    '',
    `Gracias por confiar en ${d.marca.nombre}, estuvimos y estaremos siempre a tu orden 🌸`,
    '',
    'Nos gustaría mucho que, por favor, nos dejes tu reseña ⭐ Solo toma un minuto y nos ayuda muchísimo:',
    `${sitio}/resenas`,
  ].join('\n')
}

/** Cuándo contesta una persona del equipo: «en unos minutos» en horario, si no, al abrir. */
export function cuandoEquipo(d, ahora = new Date()) {
  const { h, m } = horaMinuto(ahora)
  const min = h * 60 + m, abre = aMinutos(d.horario.abre, 570), cierra = aMinutos(d.horario.cierra, 1080)
  if (min >= abre && min < cierra - 10) return 'en unos minutos'
  return min < abre ? `hoy a partir de las ${d.horario.abre}` : `mañana a partir de las ${d.horario.abre}`
}

/* ------------------------------------------------------------------ piezas de texto */
const NUM = ['0️⃣', '1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣', '🔟']
const num = (i) => NUM[i] || `${i}.`
const PALABRA_NUM = { uno: 1, una: 1, primero: 1, primera: 1, dos: 2, segundo: 2, segunda: 2, tres: 3, tercero: 3, tercera: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10 }
/** «2», «2️⃣», «el 2», «opción 2», «dos» → 2 (solo si el mensaje es eso y poco más). */
export function opcion(n) {
  const t = n.replace(/^(el|la|opcion|numero|nro|n|quiero el|quiero la|quiero) /, '').trim()
  if (/^\d{1,2}$/.test(t)) return Number(t)
  return PALABRA_NUM[t] ?? null
}
const EMOJI_CAT = { rosas: '🌹', girasoles: '🌻', gerberas: '🌼', lirios: '🤍', mixto: '💐' }
const emojiCat = (c) => EMOJI_CAT[normalizar(c)] || '🌸'
const primerNombre = (nombre) => {
  const p = String(nombre || '').trim().split(/\s+/)[0] || ''
  return /^[\p{L}][\p{L}'’-]{1,20}$/u.test(p) ? p[0].toUpperCase() + p.slice(1).toLowerCase() : ''
}
const sinCorchetes = (t) => String(t ?? '').replace(/\[[^\]]*\]/g, ' ').replace(/[ \t]+/g, ' ').trim()
const corto = (t, max) => { const x = sinCorchetes(t).replace(/\s*\n\s*/g, ' · '); return x.length > max ? `${x.slice(0, max - 1)}…` : x }
const esPregunta = (texto, n) => /\?|¿/.test(texto) || /^(cuanto|cuantos|donde|hacen|tienen|aceptan|se puede) /.test(n)

const MENU = [
  ['catalogo', 'Catálogo y precios 🌹'],
  ['pedido', 'Hacer un pedido 🛍️'],
  ['delivery', 'Delivery y zonas 🚚'],
  ['pagos', 'Formas de pago 💳'],
  ['tasa', 'Tasa del día (BCV) 💱'],
  ['personalizado', 'Arreglos personalizados y eventos 💐'],
  ['cuidados', 'Cuidados de las flores 🌿'],
  ['mipedido', 'Estado de mi pedido 📦'],
  ['persona', 'Hablar con una persona 🙋'],
]
const textoMenu = (titulo = '¿En qué te puedo ayudar? Responde con el número:') =>
  `${titulo}\n\n${MENU.map(([, t], i) => `${num(i + 1)} ${t}`).join('\n')}`

const ESTADOS_COMANDA = {
  nueva: 'recibido, esperando el pago',
  pago_enviado: 'pago en verificación por el equipo',
  confirmada: 'confirmado ✅ y en preparación',
  entregada: 'entregado 🌸',
  cancelada: 'cancelado',
}

/* ------------------------------------------------------------------ la comanda (pedido paso a paso) */
const PASOS_COMANDA = ['ramo', 'color', 'entrega', 'zona', 'direccion', 'fecha', 'tarjeta', 'nombre', 'recibe', 'pago']
const SOLO_DELIVERY = new Set(['zona', 'direccion', 'recibe'])
export const siguientePaso = (c) => PASOS_COMANDA.find((k) => c[k] === undefined && (!SOLO_DELIVERY.has(k) || c.entrega === 'delivery')) || 'resumen'
const CAMBIOS = [
  ['Ramo', ['ramo']], ['Color', ['color']], ['Entrega o dirección', ['entrega', 'zona', 'direccion', 'recibe', 'delivery', 'cotizar']],
  ['Fecha y hora', ['fecha', 'urgente']], ['Tarjeta', ['tarjeta']], ['Nombre', ['nombre']], ['Forma de pago', ['pago']],
]
const nombrePago = (p) => (p.id === 'bolivares' ? 'Pago Móvil (bolívares)' : p.id === 'binance' ? 'Binance Pay (USDT)' : p.nombre)

/**
 * Atiende un mensaje del cliente. No tiene efectos: devuelve qué contestar y el estado nuevo de la conversación,
 * y el núcleo lo guarda cuando el conector confirma que se envió.
 *
 * @param o.texto        lo que escribió el cliente (sus mensajes nuevos juntos)
 * @param o.d            datos de la web (.bot/datos.json)
 * @param o.ramos        catálogo con los cambios del panel
 * @param o.conocimiento respuestas del equipo (panel)
 * @param o.estado       estado de la conversación (lo que devolvió la vez anterior), o {}
 * @param o.canal        'whatsapp' | 'instagram'
 * @param o.tasa         { valor, fecha } tasa euro BCV, o null
 * @param o.nombre       nombre del cliente en WhatsApp (para saludar), si lo hay
 * @param o.ahora        Date
 * @param o.ultimaComanda { codigo, estado, resumen } su último pedido, o null
 * @param o.codigo       código para una comanda nueva (lo pone el núcleo)
 * @returns { texto, enlace?, foto?, estado, comanda?, atencion?, aviso?, pagoEnviado? } (texto null = mejor callar)
 */
export function atender(o) {
  let { d } = o
  const { canal = 'whatsapp', tasa = null, ahora = new Date(), ultimaComanda = null, codigo = '' } = o
  const ramos = o.ramos || d.ramos
  // Pago Móvil primero: es lo que más usan los clientes en Venezuela
  const ORDEN_PAGO = ['bolivares', 'zelle', 'binance']
  d = { ...d, pagos: [...d.pagos].sort((a, b) => (ORDEN_PAGO.indexOf(a.id) + 1 || 9) - (ORDEN_PAGO.indexOf(b.id) + 1 || 9)) }
  const crudo = String(o.texto ?? '')
  const libre = sinCorchetes(crudo)                     // lo que escribió, sin los avisos de adjuntos
  // sin letras estiradas: «graciasss» → «gracias», «holaaa» → «hola»
  const sinEstirar = (t) => normalizar(t).replace(/([a-z])\1{2,}/g, '$1')
  const n = sinEstirar(libre)
  const lineas = libre.split('\n').map(sinEstirar).filter(Boolean)   // varios mensajes seguidos
  const adjunto = (crudo.match(/\[(envió [^\]]+)\]/) || [])[1] || ''
  const sitio = d.sitio.replace(/\/+$/, '')
  const catalogo = `${sitio}/catalogo`
  const lista = ramos.filter((r) => r.disponible !== false)
  const nombre = canal === 'whatsapp' ? primerNombre(o.nombre) : ''
  const cuando = cuandoEquipo(d, ahora)
  const { h } = horaMinuto(ahora)
  const enBs = (v) => (tasa ? ` (≈ Bs ${bs(v * tasa.valor)})` : '')

  // estado: se olvida a las 12 horas sin hablar
  let e = { ...o.estado }
  if (!e.t || ahora - new Date(e.t) > 12 * 3600e3) e = {}
  const r = { texto: null, estado: e }
  const salida = []
  const decir = (t) => { if (t && !salida.includes(t)) salida.push(t) }
  const tarjetaCatalogo = () => { r.enlace = { url: catalogo, titulo: `Catálogo · ${d.marca.nombre} ${d.marca.lema}`, descripcion: `Ramos de rosas, girasoles, gerberas y lirios desde ${usd(Math.min(...lista.map((x) => x.precio)))}. Delivery en Valencia.`, imagen: 'catalogo' } }
  const pasarAPersona = (motivo, t) => {
    r.atencion = motivo
    e.humano = ahora.toISOString(); e.paso = 'humano'; e.ctx = null; delete e.recordado
    decir(t || `Listo, ya le avisé al equipo 🙋 Una persona te escribe ${cuando}.\nSi mientras tanto necesitas algo, escribe *menú*.`)
  }

  /* ---------- piezas de información */
  const fichaRamo = (x) => {
    e.visto = x.id
    if (x.disponible === false) return `${emojiCat(x.categoria)} *${x.nombre}* (${x.flores}) está agotado por ahora 😔\nEscribe *catálogo* para ver las otras opciones.`
    r.foto = x.id
    return `${emojiCat(x.categoria)} *${x.nombre}* · ${x.flores}\n${x.descripcion}\n💵 *${usd(x.precio)}*${enBs(x.precio)}\n\n¿Te lo preparo? Responde *pedir* y lo armamos juntos 🛍️\n👉 ${catalogo}#ramo-${x.id}`
  }
  const listaNumerada = (titulo, rs, pie) => {
    e.lista = rs.map((x) => x.id); e.ctx = 'lista'
    return `${titulo}\n\n${rs.map((x, i) => `${num(i + 1)} *${x.nombre}* · ${x.flores} · ${usd(x.precio)}`).join('\n')}\n\n${pie || 'Responde con el número para ver la foto 📸, o escribe *pedir* para encargar uno.'}`
  }
  const textoCatalogo = () => {
    tarjetaCatalogo()
    const cats = [...new Set(lista.map((x) => x.categoria))]
    const bloques = cats.map((c) => `${emojiCat(c)} *${c}*\n${lista.filter((x) => x.categoria === c).map((x) => `• ${x.nombre} (${x.flores}) · ${usd(x.precio)}`).join('\n')}`)
    e.lista = null; e.ctx = null
    return `🌸 *Nuestros ramos*\n\n${bloques.join('\n\n')}\n\nEscríbeme el nombre de un ramo y te envío su foto 📸 Para encargar, escribe *pedir*.${tasa ? `\nPrecios en $; en bolívares a la tasa euro BCV del día (hoy Bs ${bs(tasa.valor)}).` : ''}\n\n👉 Ver catálogo con fotos: ${catalogo}`
  }
  const textoDelivery = () => {
    const tramos = d.zonas.map((z) => `• *${usd(z.precio)}*: ${z.lugares.slice(0, 6).join(', ')}${z.lugares.length > 6 ? '…' : ''}`)
    return `🚚 *Delivery en Valencia* (por zona, se suma al total):\n${tramos.join('\n')}\n\nEscríbeme tu urbanización y te digo el costo exacto. Si no aparece, se cotiza aparte (tiene costo adicional).\n🏠 También puedes retirar *gratis* en el estudio (pick-up): te enviamos la ubicación al confirmar la compra.`
  }
  const textoPagos = () => `💳 *Formas de pago*\n${d.pagos.map((p) => `• *${nombrePago(p)}*: ${p.resumen}`).join('\n')}\n\nLos precios están en $; en bolívares se pagan a la tasa euro del BCV del día. Al hacer tu pedido te doy los datos para pagar. También están en ${sitio}/pagos`
  const datosPago = (id, titulo = true) => {
    const p = d.pagos.find((x) => x.id === id)
    return p?.datos?.length ? `${titulo ? `*${nombrePago(p)}*\n` : ''}${p.datos.map((x) => `${x.etiqueta}: ${x.valor}`).join('\n')}` : ''
  }
  const textoTasa = (monto) => {
    if (!tasa) return `💱 El monto en bolívares se calcula con la tasa euro del BCV del día. Ahora no logro consultarla; la ves en ${sitio}/pagos y el equipo te confirma el monto antes de pagar.`
    let t = `💱 Tasa euro del BCV${tasa.fecha ? ` (${fechaCorta(tasa.fecha)})` : ''}: *Bs ${bs(tasa.valor)}* por €.\nLos precios en $ se pagan en bolívares a esa tasa`
    if (monto) t += `: *${usd(monto)}* son *Bs ${bs(monto * tasa.valor)}*`
    return `${t}. El equipo confirma el monto exacto antes de pagar.`
  }
  const textoCuidados = () => {
    const flor = (d.cuidados?.flores || []).find((f) => empieza(n, raizCategoria(f.n)))
    if (flor) return `🌿 *Cuidados: ${flor.n.toLowerCase()}* (duran ${flor.dura})\n${flor.tips.map((t) => `• ${t}`).join('\n')}\n\nGuía completa: ${sitio}/cuidados`
    const pasos = d.cuidados?.pasos || []
    if (!pasos.length) return pregunta(d, /cuido/)
    return `🌿 *Para que tus flores duren más*\n${pasos.map((p) => `• *${p.t}*: ${p.d}`).join('\n')}\n\n¿De qué flor es tu ramo? Te doy consejos de rosas, girasoles, gerberas o lirios. Guía completa: ${sitio}/cuidados`
  }
  const textoMiPedido = () => {
    if (!ultimaComanda) return 'No encuentro pedidos tuyos de los últimos días 🤔 ¿Quieres hacer uno? Escribe *pedir*.'
    return `📦 Tu pedido *#${ultimaComanda.codigo}* está: *${ESTADOS_COMANDA[ultimaComanda.estado] || ultimaComanda.estado}*.${ultimaComanda.resumen ? `\n${ultimaComanda.resumen}` : ''}\nSi tienes una duda sobre él, escribe *persona* y te atiende alguien del equipo.`
  }
  const textoPersonalizado = () => {
    e.ctx = 'personalizado'
    return `💐 ${pregunta(d, /personalizad/) || 'Hacemos arreglos a tu medida.'}\n\nCuéntame en un mensaje tu idea: *ocasión, colores, presupuesto y fecha*, y se la paso al equipo para que te cotice 📝`
  }
  const recomendar = (titulo, rs) => (rs.length ? listaNumerada(titulo, rs.slice(0, 5)) : null)
  const repartidos = (rs, k = 4) => {
    const o2 = [...rs].sort((a, b) => a.precio - b.precio)
    if (o2.length <= k) return o2
    return [...new Set(Array.from({ length: k }, (_, i) => o2[Math.round((i * (o2.length - 1)) / (k - 1))]))]
  }
  // un poco de cada tipo de flor, de menor a mayor precio
  const variados = (cats, k = 5) => cats.flatMap((c, i) => repartidos(lista.filter((x) => normalizar(x.categoria) === c), i === 0 ? 3 : 2))
    .slice(0, k).sort((a, b) => a.precio - b.precio)
  const deCats = (...cats) => lista.filter((x) => cats.includes(normalizar(x.categoria)))

  /** Lo que se puede contestar con la información de la tienda. Devuelve true si entendió algo. */
  function informar() {
    const antes = salida.length
    // ramos por nombre
    const nombrados = ramosNombrados(n, ramos)
    if (nombrados.length === 1) decir(fichaRamo(nombrados[0]))
    else if (nombrados.length > 1) decir(listaNumerada('Estos son los que mencionas:', nombrados.slice(0, 5)))
    // ocasiones y presupuesto
    const monto = montoPedido(n)
    const pideTasa = empieza(n, 'tasa', 'bcv', 'bolivar', 'cambio', 'euro', 'a como esta') || tiene(n, 'bs')
    if (!nombrados.length) {
      if (monto && !pideTasa && empieza(n, 'presupuesto', 'tengo', 'hasta', 'maximo', 'algo de', 'gastar', 'por ', 'menos de', 'alcanza')) {
        decir(recomendar(`Con ${usd(monto)} te recomiendo:`, lista.filter((x) => x.precio <= monto).sort((a, b) => b.precio - a.precio)) || `Nuestros ramos empiezan en ${usd(Math.min(...lista.map((x) => x.precio)))} 🌸 Escribe *catálogo* para verlos.`)
      } else if (empieza(n, 'barat', 'economic', 'sencill', 'pequen', 'mas bajo', 'menor precio')) {
        decir(recomendar('Los más económicos 💸', [...lista].sort((a, b) => a.precio - b.precio)))
      } else if (empieza(n, 'grande', 'mas caro', 'lujo', 'espectacular', 'impresionar', 'el mejor', 'mas bonito')) {
        decir(recomendar('Los más grandes y especiales ✨', [...lista].sort((a, b) => b.precio - a.precio)))
      } else if (empieza(n, 'aniversario', 'novia', 'novio', 'esposa', 'esposo', 'enamorad', 'san valentin', 'amor', 'pareja', 'te amo', 'perdon', 'disculpa', 'reconcili')) {
        decir(recomendar('Para el amor, las rosas nunca fallan 🌹', variados(['rosas', 'mixto'])))
      } else if (empieza(n, 'mama', 'madre', 'abuela', 'suegra', 'dia de las madres')) {
        decir(recomendar('Para mamá 💕 estos son de los favoritos:', variados(['lirios', 'rosas', 'mixto'])))
      } else if (empieza(n, 'cumple', 'felicit', 'amiga', 'amigo', 'alegr', 'animar', 'recuperacion', 'mejore')) {
        decir(recomendar('Para alegrar el día 🎉 los girasoles y las gerberas son ideales:', variados(['girasoles', 'gerberas'])))
      } else if (empieza(n, 'grado', 'gradua')) {
        decir(recomendar('Para un grado 🎓 te recomiendo estos (también hacemos ramos de grado a medida: escribe *personalizado*):', variados(['girasoles', 'rosas'])))
      } else if (empieza(n, 'condolencia', 'pesame', 'funeral', 'fallec', 'velorio', 'luto')) {
        decir(recomendar('Lo siento mucho 🤍 Para acompañar en este momento suelen elegirse lirios o rosas blancas:', [...deCats('lirios'), ...deCats('rosas').slice(-2)]))
      } else if (!empieza(n, 'cuid', 'duren', 'duran', 'durar', 'dura ', 'marchit', 'florero')) {
        const cats = categoriasNombradas(n, lista)
        for (const c of cats.slice(0, 1)) decir(listaNumerada(`${emojiCat(c)} *${c}*:`, lista.filter((x) => x.categoria === c)))
      }
    }
    // delivery y zonas
    const zona = zonaDe(n, d.zonas)
    if (zona) decir(`🚚 El delivery a *${zona.lugar}* cuesta *${usd(zona.precio)}* y se suma al total.`)
    else if (empieza(n, 'delivery', 'deliveri', 'envi', 'lleva', 'domicilio', 'zona', 'entrega', 'despach', 'mandan', 'urbanizacion')) decir(textoDelivery())
    if (empieza(n, 'pick', 'retir', 'buscarlo', 'buscarla', 'ubicacion', 'direccion', 'donde estan', 'donde queda', 'local', 'tienda', 'estudio')) {
      decir('🏠 Puedes retirar *gratis* en el estudio (pick-up). Por seguridad, la ubicación te la enviamos al confirmar la compra.')
    }
    // tasa y pagos
    if (pideTasa) decir(textoTasa(nombrados.length ? null : monto))
    if (empieza(n, 'pago movil', 'datos de pago', 'datos para pagar', 'a donde pago', 'donde pago', 'cuenta', 'zelle', 'binance', 'usdt')) {
      const id = empieza(n, 'zelle') ? 'zelle' : empieza(n, 'binance', 'usdt') ? 'binance' : empieza(n, 'pago movil', 'bolivar', 'bs') ? 'bolivares' : null
      decir(id ? `${datosPago(id)}\n\nAntes de pagar, el equipo te confirma el monto. Envía aquí la captura o la referencia 📸` : textoPagos())
    } else if (empieza(n, 'pag', 'transfer', 'efectivo', 'metodo', 'forma de pago', 'cripto', 'tarjeta de credito', 'punto')) decir(textoPagos())
    // preguntas frecuentes
    if (!pideTasa && empieza(n, 'para hoy', 'hoy mismo', 'para manana', 'urgente', 'anticipa', 'mismo dia', 'cuanto tiempo', 'con cuanto', 'cuantos dias')) decir(`⏰ ${pregunta(d, /anticipacion/)}`)
    if (empieza(n, 'boda', 'evento', 'personaliz', 'a medida', 'box', 'caja', 'eterna', 'decoracion', 'arreglo especial')) decir(textoPersonalizado())
    if (empieza(n, 'tarjeta', 'dedicatoria', 'mensaje para', 'nota')) decir(`💌 ${pregunta(d, /dedicatoria/)}`)
    if (empieza(n, 'color', 'roj', 'blanc', 'amarill', 'rosad', 'morad', 'azul', 'fucsia', 'naranja', 'papel', 'envoltur', 'envoltori', 'lazo', 'cinta') && !nombrados.length) decir(`🎨 ${pregunta(d, /color/)}`)
    if (empieza(n, 'cuid', 'duren', 'duran', 'durar', 'dura ', 'marchit', 'agua', 'florero')) decir(textoCuidados())
    if (empieza(n, 'horario', 'abren', 'cierran', 'atienden', 'abierto', 'que hora', 'hasta que hora')) decir(`🕘 Horario del equipo: *${d.horario.abre} a ${d.horario.cierra}*\nYo respondo al instante; lo que necesite a una persona, te lo contestan en ese horario.`)
    if (empieza(n, 'instagram', 'redes', 'pagina web', 'web', 'sitio')) decir(`📲 Web: ${sitio}\n📸 Instagram: @${d.marca.instagram}\n💬 WhatsApp: ${d.marca.whatsappVisible}`)
    if (empieza(n, 'resena', 'opinion', 'comentario', 'testimonio')) decir(`⭐ Las reseñas de nuestros clientes están en ${sitio}/resenas`)
    if (empieza(n, 'mi pedido', 'estado de mi', 'mi orden', 'ya esta listo', 'como va mi', 'seguimiento', 'mi compra')) decir(textoMiPedido())
    // si preguntó por precios en general
    if (salida.length === antes && empieza(n, 'precio', 'cuanto cuesta', 'cuanto vale', 'cuanto sale', 'cuanto estan', 'cuesta', 'valor', 'catalogo', 'ramo', 'modelo', 'flores', 'flor ', 'arreglo', 'bouquet', 'ramillete', 'que ramos', 'que flores', 'que tienen', 'que venden', 'opciones')) decir(textoCatalogo())
    return salida.length > antes
  }

  /* ---------- comanda */
  const preguntarPaso = (c) => {
    const k = siguientePaso(c)
    e.paso = k; e.ctx = null
    if (k === 'ramo') {
      e.lista = lista.map((x) => x.id)
      return `¿Cuál ramo quieres? Responde con el número o el nombre:\n\n${lista.map((x, i) => `${i + 1}. *${x.nombre}* · ${x.flores} · ${usd(x.precio)}`).join('\n')}\n\nSi buscas algo a tu medida, escribe *personalizado*.`
    }
    if (k === 'color') return `🎨 ¿Algún color de preferencia para *${c.ramo.nombre}* (flores o papel)? Ej.: rojas, rosadas, blancas, amarillas.\nSi prefieres, escribe *a elección* y el florista lo escoge.`
    if (k === 'entrega') return `¿Cómo lo quieres recibir?\n\n${num(1)} Retiro en el estudio (pick-up) · *gratis*\n${num(2)} Delivery en Valencia · desde ${usd(Math.min(...d.zonas.map((z) => z.precio)))}`
    if (k === 'zona') return '📍 ¿En qué urbanización o sector es la entrega? (ej.: Mañongo, El Viñedo, Prebo)'
    if (k === 'direccion') return '🏡 Escribe la dirección exacta, con un punto de referencia.'
    if (k === 'fecha') return `📅 ¿Para qué día y a qué hora lo necesitas? (ej.: sábado 14, 3 p. m.)\nRecuerda: trabajamos con mínimo ${d.anticipacionDias || 1} día de anticipación.`
    if (k === 'tarjeta') return '💌 ¿Quieres incluir una tarjeta con dedicatoria? Escribe el mensaje tal como va, o responde *no*.'
    if (k === 'nombre') return `👤 ¿A nombre de quién hacemos el pedido?${nombre ? ` Si es a tu nombre (${nombre}), responde *yo*.` : ''}`
    if (k === 'recibe') return '📱 ¿Quién lo recibe? Escribe su nombre y teléfono (o *yo*, si eres tú).'
    if (k === 'pago') return `💳 ¿Cómo vas a pagar?\n\n${d.pagos.map((p, i) => `${num(i + 1)} ${nombrePago(p)}`).join('\n')}`
    return textoResumen(c)
  }
  const totales = (c) => {
    const extra = c.entrega === 'delivery' && !c.cotizar ? Number(c.delivery || 0) : 0
    return { total: c.ramo.precio + extra, extra }
  }
  const lineasResumen = (c) => {
    const { total } = totales(c)
    const pago = d.pagos.find((p) => p.id === c.pago)
    const l = [`${emojiCat(c.ramo.categoria)} ${c.ramo.nombre} (${c.ramo.flores}) · ${c.color} · ${usd(c.ramo.precio)}`]
    if (c.entrega === 'pickup') l.push('🏠 Retiro en el estudio (pick-up) · gratis')
    else {
      l.push(c.cotizar ? `🚚 Delivery a ${c.zona} · costo por cotizar` : `🚚 Delivery a ${c.zona} · ${usd(c.delivery)}`)
      l.push(`📍 ${c.direccion}`)
      l.push(`📱 Recibe: ${c.recibe}`)
    }
    l.push(`📅 ${c.fecha}${c.urgente ? ' (pide para hoy: el equipo confirma si se puede)' : ''}`)
    l.push(c.tarjeta ? `💌 Tarjeta: «${c.tarjeta}»` : '💌 Sin tarjeta')
    l.push(`👤 A nombre de: ${c.nombre}`)
    if (pago) l.push(`💳 ${nombrePago(pago)}`)
    l.push(`💵 Total: ${usd(total)}${c.cotizar ? ' + delivery' : ''}${enBs(total)}`)
    return l
  }
  const textoResumen = (c) => {
    e.paso = 'resumen'
    return `📝 *Resumen de tu pedido*\n\n${lineasResumen(c).join('\n').replace(/💵 Total: ([^\n]+)/, '💵 *Total: $1*')}\n\n¿Está todo bien?\n${num(1)} Confirmar\n${num(2)} Cambiar algo\n${num(3)} Cancelar`
  }

  function comanda() {
    const c = { ...e.comanda }
    const k = e.paso
    const op = opcion(n)
    const deNuevo = (aviso) => { e.comanda = c; return decir(`${aviso ? `${aviso}\n\n` : ''}${preguntarPaso(c)}`) }
    const avanzar = (ok) => { e.comanda = c; decir(`${ok ? `${ok}\n\n` : ''}${preguntarPaso(c)}`) }

    // una pregunta en medio del pedido: se contesta (o se pasa al equipo) y se sigue
    if (soloSaludo) return deNuevo(`¡${franja(h)}! 😊 Seguimos con tu pedido 👇`)
    const libreStep = ['color', 'direccion', 'fecha', 'zona'].includes(k)
    if (libreStep && esPregunta(libre, n) && !(k === 'zona' && zonaDe(n, d.zonas))) {
      if (!informar()) { r.atencion = `Pregunta durante un pedido: «${corto(libre, 200)}»`; decir(`Le dejé tu pregunta al equipo 🙋 y te responden ${cuando}.`) }
      e.comanda = c; decir(`Sigamos con tu pedido 👇\n${preguntarPaso(c)}`)
      return
    }
    if (k === 'ramo') {
      if (empieza(n, 'personaliz', 'a medida', 'otro', 'diferente')) { e.paso = null; e.comanda = null; return decir(textoPersonalizado()) }
      const cat = !op && !ramosNombrados(n, ramos).length && categoriasNombradas(n, lista)[0]
      if (cat) { e.comanda = c; const de = lista.filter((x) => x.categoria === cat); e.lista = de.map((x) => x.id); return decir(`${emojiCat(cat)} *${cat}*:\n\n${de.map((x, i) => `${num(i + 1)} *${x.nombre}* · ${x.flores} · ${usd(x.precio)}`).join('\n')}\n\nResponde con el número del que quieres.`) }
      const porNum = op && e.lista?.[op - 1] && lista.find((x) => x.id === e.lista[op - 1])
      const elegido = porNum || ramosNombrados(n, lista)[0]
      if (!elegido) {
        const agotado = ramosNombrados(n, ramos)[0]
        if (agotado) return deNuevo(`*${agotado.nombre}* está agotado por ahora 😔`)
        return deNuevo('No reconocí ese ramo 🤔')
      }
      c.ramo = { id: elegido.id, nombre: elegido.nombre, flores: elegido.flores, categoria: elegido.categoria, precio: elegido.precio }
      return avanzar(`¡Excelente elección! *${elegido.nombre}* (${usd(elegido.precio)}) 💐`)
    }
    if (k === 'color') {
      if (!libre) return deNuevo()
      c.color = empieza(n, 'a eleccion', 'eleccion', 'sorpresa', 'cualquier', 'no importa', 'da igual', 'como quieras', 'el que sea', 'no se') ? 'color a elección del florista' : corto(libre, 80)
      return avanzar()
    }
    if (k === 'entrega') {
      const zona = zonaDe(n, d.zonas)
      if (op === 1 || empieza(n, 'pick', 'retir', 'buscar', 'paso', 'recojo', 'recoger')) { c.entrega = 'pickup'; return avanzar('Perfecto, lo retiras en el estudio 🏠') }
      if (op === 2 || zona || empieza(n, 'delivery', 'deliveri', 'envi', 'domicilio', 'llev', 'mand')) {
        c.entrega = 'delivery'
        if (zona) { c.zona = zona.lugar; c.delivery = zona.precio; c.cotizar = false; return avanzar(`🚚 Delivery a *${zona.lugar}*: ${usd(zona.precio)}`) }
        return avanzar()
      }
      return deNuevo('Responde *1* para retirarlo o *2* para delivery 🙂')
    }
    if (k === 'zona') {
      const zona = zonaDe(n, d.zonas)
      if (zona) { c.zona = zona.lugar; c.delivery = zona.precio; c.cotizar = false; return avanzar(`🚚 Delivery a *${zona.lugar}*: ${usd(zona.precio)} ✅`) }
      if (libre.length < 3) return deNuevo()
      c.zona = corto(libre, 80); c.delivery = null; c.cotizar = true
      return avanzar(`No tengo «${c.zona}» en mi lista de zonas, así que el equipo te cotiza el delivery (tiene costo adicional) antes de pagar 👍`)
    }
    if (k === 'direccion') {
      if (libre.length < 5) return deNuevo('Necesito la dirección un poco más completa 🙏')
      c.direccion = corto(libre, 250); return avanzar()
    }
    if (k === 'fecha') {
      if (libre.length < 2) return deNuevo()
      c.fecha = corto(libre, 120)
      c.urgente = empieza(n, 'hoy', 'ahorita', 'ya mismo', 'lo antes posible', 'urgente', 'ahora')
      return avanzar(c.urgente ? `⏰ Para hoy no te lo puedo garantizar (trabajamos con ${d.anticipacionDias || 1} día de anticipación), pero el equipo revisa si se puede y te avisa.` : '')
    }
    if (k === 'tarjeta') {
      c.tarjeta = /^(no|nop|nope|ninguna|sin tarjeta|no gracias|no hace falta|no quiero|no por ahora)$/.test(n) || !libre ? '' : corto(libre, 300)
      return avanzar(c.tarjeta ? 'Anotado 💌' : '')
    }
    if (k === 'nombre') {
      if (/^(yo|a mi nombre|mio|mi nombre|el mio|soy yo)$/.test(n)) { if (!nombre) return deNuevo('Escríbeme tu nombre, por favor 🙂'); c.nombre = nombre; return avanzar() }
      if (libre.length < 2) return deNuevo()
      c.nombre = corto(libre, 80); return avanzar()
    }
    if (k === 'recibe') {
      if (libre.length < 2) return deNuevo()
      c.recibe = /^(yo|yo mismo|yo misma|soy yo|la misma|el mismo|misma persona)$/.test(n) ? 'la misma persona que pide' : corto(libre, 150)
      return avanzar()
    }
    if (k === 'pago') {
      let p = op && d.pagos[op - 1]
      if (!p) p = d.pagos.find((x) => (x.id === 'bolivares' ? empieza(n, 'pago movil', 'movil', 'bolivar', 'bs', 'transfer') || tiene(n, 'bs') : x.id === 'binance' ? empieza(n, 'binance', 'usdt', 'cripto') : empieza(n, 'zelle')))
      if (!p) return deNuevo(empieza(n, 'efectivo', 'dolares', 'cash') ? 'Por ahora aceptamos estas formas de pago 👇' : '')
      c.pago = p.id; return avanzar()
    }
    if (k === 'cambiar') {
      const cam = op && CAMBIOS[op - 1]
      if (!cam) { e.comanda = c; e.paso = 'cambiar'; return decir(`¿Qué quieres cambiar?\n\n${CAMBIOS.map(([t], i) => `${num(i + 1)} ${t}`).join('\n')}`) }
      for (const f of cam[1]) delete c[f]
      return avanzar()
    }
    if (k === 'resumen') {
      if (op === 2 || empieza(n, 'cambiar', 'modificar', 'corregir', 'editar', 'no esta bien', 'error')) {
        e.comanda = c; e.paso = 'cambiar'
        return decir(`¿Qué quieres cambiar?\n\n${CAMBIOS.map(([t], i) => `${num(i + 1)} ${t}`).join('\n')}`)
      }
      if (op === 3) { e.comanda = null; e.paso = null; return decir('Listo, cancelé el pedido 👌 Cuando quieras empezar de nuevo, escribe *pedir*.') }
      if (op === 1 || /^(si|sip|ok|okay|dale|listo|correcto|confirmo|confirmar|todo bien|esta bien|perfecto|de acuerdo|va)( .*)?$/.test(n) || empieza(n, 'confirm')) return confirmar(c)
      return deNuevo('Responde *1* para confirmar, *2* para cambiar algo o *3* para cancelar 🙂')
    }
    return deNuevo()
  }

  // Después de registrar la comanda: datos para pagar (o, si falta cotizar el delivery, se espera al equipo)
  function pagarYEsperar(c, total) {
    if (c.cotizar || c.urgente) {
      e.paso = 'humano'; e.humano = ahora.toISOString()
      return `Antes de pagar, el equipo te confirma ${c.cotizar ? 'el costo del delivery' : 'si se puede para hoy'} y el monto final. Te escriben ${cuando} 🙋`
    }
    e.paso = 'espera_pago'
    const p = d.pagos.find((x) => x.id === c.pago)
    if (!p) {
      return `Para apartarlo, paga *${usd(total)}*${enBs(total)} con la forma que prefieras:\n\n${d.pagos.map((x) => datosPago(x.id)).filter(Boolean).join('\n\n')}\n\nCuando pagues, envía aquí la *captura o el número de referencia* 📸 y el equipo lo verifica ${cuando === 'en unos minutos' ? 'enseguida' : cuando}.`
    }
    const monto = c.pago === 'bolivares'
      ? (tasa ? `*Bs ${bs(total * tasa.valor)}* (${usd(total)} a la tasa BCV de hoy; el equipo confirma el monto exacto)` : `el equivalente de *${usd(total)}* en bolívares (el equipo te confirma el monto)`)
      : c.pago === 'binance' ? `*${total} USDT*` : `*${usd(total)}*`
    return `Para apartarlo, paga ${monto} por ${nombrePago(p)}:\n\n${datosPago(c.pago, false)}\n\nCuando pagues, envía aquí la *captura o el número de referencia* 📸 y el equipo lo verifica ${cuando === 'en unos minutos' ? 'enseguida' : cuando}.`
  }

  function confirmar(c) {
    const { total } = totales(c)
    const resumen = lineasResumen(c).join('\n')
    r.comanda = { codigo, datos: c, total, total_bs: tasa ? Math.round(total * tasa.valor * 100) / 100 : null, resumen }
    r.aviso = `🛍️ *Nueva comanda #${codigo}*\n${resumen}`
    e.comanda = null; e.ultima = codigo
    const quien = c.nombre && c.nombre !== 'la misma persona que pide' ? `, ${primerNombre(c.nombre) || c.nombre}` : ''
    decir(`✅ ¡Pedido *#${codigo}* registrado${quien}! 🌸\n\n${pagarYEsperar(c, total)}`)
  }

  /* ---------- el pedido que arma la página web */
  // Lo registra como comanda con su número de orden y se lo pasa a una persona del equipo para confirmar.
  // La web manda la comanda completa: se registra con su número de orden (queda «pendiente» en el sistema hasta
  // que el equipo responda *pagado* o *cancelado* en el grupo) y el cliente recibe el resumen y los datos para pagar.
  function pedidoDeLaWeb(w) {
    const ramo = ramos.find((x) => normalizar(x.nombre) === normalizar(w.arreglo)) || null
    const precioRamo = ramo ? ramo.precio : w.precio || 0
    const delivery = w.entrega === 'delivery' && !w.cotizar ? w.delivery || 0 : 0
    const total = w.total || precioRamo + delivery
    const totalBs = w.montoBs || (tasa ? Math.round(total * tasa.valor * 100) / 100 : null)
    const c = {
      web: true, nombre: w.nombre || o.nombre || '', color: w.color || 'color a elección del florista', fecha: w.fecha || 'por coordinar',
      tarjeta: w.tarjeta || '', urgente: false, fecha_iso: fechaISO(w.fecha),
      ramo: { id: ramo?.id || null, nombre: ramo?.nombre || w.arreglo, precio: precioRamo, categoria: ramo?.categoria || '', flores: ramo?.flores || w.flores || '' },
      entrega: w.entrega, zona: w.cotizar ? 'una dirección fuera de la lista' : w.zona || 'zona por confirmar', direccion: w.direccion || 'por confirmar',
      recibe: w.recibe || 'por confirmar', delivery, cotizar: w.cotizar, pago: w.pago || '', referencia: w.referencia || '',
    }
    const lineas = lineasResumen(c)
    if (!c.pago) lineas.splice(lineas.length - 1, 0, '💳 Forma de pago: por elegir')
    if (c.referencia) lineas.splice(lineas.length - 1, 0, `🧾 Referencia: ${c.referencia}`)
    const resumen = lineas.join('\n')
    r.comanda = { codigo, datos: c, total, total_bs: totalBs, resumen }
    e.comanda = null; e.ultima = codigo
    const quien = primerNombre(c.nombre)
    let siguiente
    if (c.referencia) {
      r.pagoEnviado = true; e.paso = 'espera_pago'
      siguiente = `🧾 Recibí tu referencia *${c.referencia}*. El equipo verifica el pago y te confirma ${cuando} 🙋`
    } else siguiente = pagarYEsperar(c, total)
    decir(`✅ ¡Recibí tu pedido${quien ? `, ${quien}` : ''}! 🌸\nTu número de orden es *#${codigo}*\n\n${resumen.replace(/💵 Total: ([^\n]+)/, '💵 *Total: $1*')}\n\n${siguiente}`)
  }

  /* ---------- el orden de las cosas */
  const esSaludo = (t) => empieza(t, 'hola', 'buenas', 'buenos', 'buen dia', 'saludos', 'hey', 'epa', 'que tal', 'holis', 'ola ') && t.split(' ').length <= 5 && !informaAlgo(t)
  // «Muchas gracias» + «Hola?» en mensajes seguidos también es solo un saludo
  const soloSaludo = esSaludo(n) || (lineas.length > 1 && lineas.some(esSaludo) && lineas.every((l) => esSaludo(l) || AGRADECE.test(l)))
  const esperabaEquipo = e.paso === 'humano' && e.humano && ahora - new Date(e.humano) < 24 * 3600e3
  const primera = !e.saludado
  const op = opcion(n)
  const enComanda = e.paso && !['espera_pago', 'humano'].includes(e.paso) && !(e.paso !== 'ramo' && !e.comanda)

  // 1) lo que el equipo escribió en el panel (prioridad)
  const { reglas, avisos } = reglasDelEquipo(o.conocimiento)
  const regla = reglas.find((x) => x.claves.some((c) => n.includes(c)))

  const web = pedidoWeb(libre)
  if (web && !enComanda) {
    pedidoDeLaWeb(web)
  } else if (empieza(n, 'cancelar', 'cancela', 'anular') && (enComanda || e.paso === 'espera_pago')) {
    const habia = e.paso === 'espera_pago' && e.ultima
    e.paso = null; e.comanda = null; e.ctx = null
    if (habia) { r.atencion = `Quiere cancelar el pedido #${e.ultima}`; decir(`Le aviso al equipo que quieres cancelar el pedido *#${e.ultima}* 🙋 Te confirman ${cuando}.`) }
    else decir('Listo, cancelé el pedido 👌 Cuando quieras empezar de nuevo, escribe *pedir*.')
  } else if (/^(menu|inicio|opciones|volver|ver menu|menu principal|0)$/.test(n) || /^((hola|buenas|buenos dias|buenas tardes|buenas noches) )*(quisiera|quiero|necesito|me das|me puedes dar|me podrias dar|para|pido)? ?(mas )?(informacion|info)( por favor| porfa)?$/.test(n) || (soloSaludo && !enComanda && !primera)) {
    e.paso = e.comanda ? null : e.paso === 'humano' ? null : e.paso
    e.ctx = 'menu'
    if (soloSaludo && esperabaEquipo) {
      // ya se avisó al equipo: que el cliente sepa que no quedó olvidado
      const pago = ultimaComanda?.estado === 'pago_enviado' ? ` Tu pago del pedido *#${ultimaComanda.codigo}* está en verificación.` : ''
      decir(`¡${franja(h)}${nombre ? `, ${nombre}` : ''}! 😊 Aquí sigo.${pago} Ya le avisé al equipo y te escriben ${cuando} 🙋`)
      decir(textoMenu('Mientras tanto, ¿te ayudo con algo más? Responde con el número:'))
    } else decir(textoMenu(`${soloSaludo ? `¡${franja(h)}${nombre ? `, ${nombre}` : ''}! 😊 ` : ''}¿En qué te puedo ayudar? Responde con el número:`))
    if (e.comanda) decir('Tu pedido a medias quedó guardado: escribe *seguir* para continuar 📝')
  } else if (empieza(n, 'persona', 'humano', 'asesor', 'agente', 'alguien', 'hablar con', 'encargad', 'duen', 'operador', 'atencion al cliente') || (e.ctx === 'menu' && op === 9)) {
    pasarAPersona(`Pidió hablar con una persona${libre && !/^\d+$/.test(n) ? `: «${corto(libre, 200)}»` : ''}`)
  } else if (/^(seguir|continuar|sigamos)$/.test(n) && e.comanda) {
    decir(preguntarPaso(e.comanda))
  } else if (regla && !enComanda) {
    decir(regla.resp)
  } else if (enComanda) {
    comanda()
  } else if (adjunto && ((e.paso === 'espera_pago' && /foto|archivo/.test(adjunto)) || !libre)) {
    if (e.paso === 'espera_pago' && /foto|archivo/.test(adjunto)) {
      r.pagoEnviado = true
      pasarAPersona(`Envió el comprobante del pedido #${e.ultima}${libre ? `: «${corto(libre, 200)}»` : ''}`, `¡Recibido! 🙌 Le pasé tu comprobante al equipo: lo verifican y te confirman el pedido *#${e.ultima}* ${cuando}.\n¡Gracias por elegir ${d.marca.nombre}! 🌸`)
    } else if (/nota de voz/.test(adjunto)) {
      decir('Por ahora no puedo escuchar notas de voz 🙈 ¿Me lo escribes? Si prefieres, escribe *persona* y te atiende alguien del equipo.')
    } else {
      pasarAPersona(`El cliente ${adjunto}`, `Recibí tu archivo 📎 pero no puedo verlo, así que se lo pasé al equipo 🙋 Te escriben ${cuando}.\nSi es la foto de un ramo que te gustó, cuéntame también la ocasión, los colores y tu presupuesto.`)
    }
  } else if (e.paso === 'espera_pago' && (/\d{4,}/.test(n) || empieza(n, 'pague', 'pagado', 'ya pag', 'transferi', 'ya transfer', 'comprobante', 'referencia', 'listo el pago', 'ya envie', 'hice el pago'))) {
    r.pagoEnviado = true
    pasarAPersona(`Envió el pago del pedido #${e.ultima}: «${corto(libre, 200)}»`, `¡Recibido! 🙌 Le pasé los datos de tu pago al equipo: lo verifican y te confirman el pedido *#${e.ultima}* ${cuando}.\n¡Gracias por elegir ${d.marca.nombre}! 🌸`)
  } else if (e.ctx === 'personalizado' && libre.length >= 8 && !op) {
    e.ctx = null
    pasarAPersona(`Arreglo personalizado: «${corto(libre, 400)}»`, `¡Qué linda idea! 💐 Se la pasé al equipo para que te cotice; te escriben ${cuando}.`)
  } else if (empieza(n, 'pedir', 'pedido', 'encarg', 'compr', 'orden', 'reserv', 'quiero un', 'quiero el', 'quiero la', 'quiero ese', 'quiero este', 'lo quiero', 'la quiero', 'me lo llevo', 'quisiera pedir', 'quisiera encargar', 'quisiera un', 'quisiera hacer', 'quisiera comprar', 'necesito un', 'hacer un pedido', 'apart') && !empieza(n, 'mi pedido', 'estado de mi')) {
    const c = {}
    const elegido = ramosNombrados(n, lista)[0] || (e.visto && !ramosNombrados(n, ramos).length && /(ese|este|esa|esta|lo quiero|la quiero|me lo llevo|pedir|apart)/.test(n) ? lista.find((x) => x.id === e.visto) : null)
    if (elegido) c.ramo = { id: elegido.id, nombre: elegido.nombre, flores: elegido.flores, categoria: elegido.categoria, precio: elegido.precio }
    e.comanda = c
    const cat = !elegido && categoriasNombradas(n, lista)[0]
    let paso = preguntarPaso(c)
    if (cat) {
      const de = lista.filter((x) => x.categoria === cat)
      e.lista = de.map((x) => x.id)
      paso = `¿Cuál ramo de ${cat.toLowerCase()} quieres? Responde con el número:\n\n${de.map((x, i) => `${num(i + 1)} *${x.nombre}* · ${x.flores} · ${usd(x.precio)}`).join('\n')}`
    }
    decir(`¡Perfecto${nombre && !primera ? `, ${nombre}` : ''}! Vamos a armar tu pedido 📝 (escribe *cancelar* cuando quieras)${elegido ? `\n${emojiCat(elegido.categoria)} *${elegido.nombre}* · ${usd(elegido.precio)}` : ''}\n\n${paso}`)
  } else if (op && e.ctx === 'lista' && e.lista?.[op - 1]) {
    const x = ramos.find((y) => y.id === e.lista[op - 1])
    if (x) decir(fichaRamo(x))
  } else if (op && (e.ctx === 'menu' || primera || op <= MENU.length) && MENU[op - 1]) {
    const id = MENU[op - 1][0]
    e.ctx = null
    if (id === 'catalogo') decir(textoCatalogo())
    else if (id === 'pedido') { e.comanda = {}; decir(`¡Vamos a armar tu pedido! 📝 (escribe *cancelar* cuando quieras)\n\n${preguntarPaso({})}`) }
    else if (id === 'delivery') decir(textoDelivery())
    else if (id === 'pagos') decir(textoPagos())
    else if (id === 'tasa') decir(textoTasa())
    else if (id === 'personalizado') decir(textoPersonalizado())
    else if (id === 'cuidados') decir(textoCuidados())
    else if (id === 'mipedido') decir(textoMiPedido())
  } else if (!soloSaludo && n) {
    informar()
  }

  // avisos del equipo relacionados con lo que preguntó
  if (n && !soloSaludo) {
    const claves = palabrasClave(n)
    for (const a of avisos) { const na = normalizar(a); if (claves.some((w) => na.includes(w.slice(0, 5)))) decir(`📌 ${a}`) }
  }

  // nada que decir
  if (!salida.length && !soloSaludo && (n || adjunto)) {
    const agradece = lineas.every((l) => AGRADECE.test(l))
    if (agradece) {
      if (!primera && !e.agradecido && empieza(n, 'gracias', 'perfecto', 'excelente', 'chevere', 'genial')) {
        decir(e.paso === 'humano' ? `¡Con gusto! 🌸 El equipo te escribe ${cuando}.` : '¡Con gusto! 🌸 Si necesitas algo más, aquí estoy. Escribe *menú* para ver las opciones.')
        e.agradecido = true
      }
    } else if (e.paso === 'humano' && ahora - new Date(e.humano) < 6 * 3600e3) {
      // ya se avisó al equipo: no insistir, que conteste la persona; solo un recordatorio, una vez
      if (!e.recordado) {
        decir(`Ya le pasé tu mensaje al equipo 🙋 Te escriben ${cuando}.\nSi necesitas otra cosa, escribe *menú*.`)
        r.atencion = `Escribió otra vez: «${corto(libre || adjunto, 200)}»`
        e.recordado = true
      }
    } else if (avisos.some((a) => palabrasClave(n).some((w) => normalizar(a).includes(w.slice(0, 5))))) {
      // un aviso del panel responde a lo que preguntó (ej. «Los domingos no hacemos delivery»)
    } else {
      pasarAPersona(`No supe responder: «${corto(libre || adjunto, 200)}»`, `Esa pregunta prefiero pasársela a una persona del equipo para darte la información correcta 🙋 Ya les avisé: te escriben ${cuando}.\nMientras, escribe *menú* para ver en qué más te ayudo.`)
    }
  }

  // saludo la primera vez
  if (primera) {
    e.saludado = ahora.toISOString()
    const hola = `¡${franja(h)}${nombre ? `, ${nombre}` : ''}! 🌸 Gracias por escribir a *${d.marca.nombre} ${d.marca.lema}*, tu floristería en ${d.marca.ciudad.split(',')[0]}. Soy el asistente virtual y te atiendo al instante.`
    if (!salida.length) { e.ctx = 'menu'; decir(textoMenu()); tarjetaCatalogo() }
    salida.unshift(hola)
  }
  if (!salida.length) { r.estado = { ...e, t: ahora.toISOString() }; return r }

  if (!salida[salida.length - 1].startsWith('¡Con gusto!')) delete e.agradecido
  e.t = ahora.toISOString()
  let texto = salida.join('\n\n').replace(/\.\.(?!\.)/g, '.')
  if (r.enlace && !texto.includes(r.enlace.url)) texto += `\n\n👉 Ver catálogo: ${r.enlace.url}`
  if (canal === 'instagram') texto = texto.replace(/\*([^*\n]+)\*/g, '$1')
  r.texto = texto.slice(0, 3800)
  r.estado = e
  return r
}
const AGRADECE = /^(gracias|muchas gracias|mil gracias|ok|okey|okay|vale|listo|perfecto|excelente|chevere|genial|dale|bueno|bien|entendido|de acuerdo|si|no|jaja\w*|ja+)( .*)?$/
// ¿el mensaje trae algo más que un saludo? (para no contestar solo «hola» a «hola, cuánto cuesta…»)
function informaAlgo(n) {
  return n.split(' ').some((w) => w.length >= 4 && !/^(hola|buenas|buenos|dias|tardes|noches|saludos|holis|como|esta|estas|estan|todo|bien|gracias|amiga|amigo|senor|senora|epale|ikorart|icorart|ikorar|estudio|floral)$/.test(w))
}

/** Compatibilidad: solo el texto de la respuesta, sin estado (lo usa la prueba de bot-vps.sh). */
export function responder(o) {
  return atender(o).texto
}
/* ------------------------------------------------------------------ tasa euro del BCV */
// El BCV no tiene API pública: se consultan, en orden, servicios gratuitos que leen la tasa de bcv.org.ve
// (los mismos que usa la web) y, si fallan, la propia página del BCV. Se guarda la última tasa buena.
const numero = (v) => {
  const x = typeof v === 'string' ? Number(v.replace(/\./g, '').replace(',', '.')) : Number(v)
  return Number.isFinite(x) && x > 1 ? x : NaN
}
function buscarEuro(j, prof = 0) {
  if (!j || typeof j !== 'object' || prof > 4) return NaN
  for (const [k, v] of Object.entries(j)) {
    if (/eur/i.test(k)) {
      const x = numero(v)
      if (!Number.isNaN(x)) return x
      if (v && typeof v === 'object') for (const c of ['promedio', 'value', 'valor', 'rate', 'price', 'venta', 'compra']) { const y = numero(v[c]); if (!Number.isNaN(y)) return y }
    }
    const r = buscarEuro(v, prof + 1)
    if (!Number.isNaN(r)) return r
  }
  return NaN
}
export const FUENTES_TASA = [
  { nombre: 'DolarAPI', url: 'https://ve.dolarapi.com/v1/euros/oficial',
    leer: async (r) => { const o = await r.json(); const v = [o.promedio, o.venta, o.compra].map(numero).find((x) => !Number.isNaN(x)); return v ? { valor: v, fecha: o.fechaActualizacion } : null } },
  { nombre: 'bcv.today', url: 'https://bcv.today/api/rate.json', leer: async (r) => { const v = buscarEuro(await r.json()); return Number.isNaN(v) ? null : { valor: v } } },
  { nombre: 'AllRatesToday', url: 'https://allratestoday.com/api/open/central-bank/bcv', leer: async (r) => { const v = buscarEuro(await r.json()); return Number.isNaN(v) ? null : { valor: v } } },
  { nombre: 'BCV', url: 'https://www.bcv.org.ve/',
    leer: async (r) => { const h = await r.text(); const m = h.match(/id="euro"[\s\S]{0,400}?<strong>\s*([\d.,]+)\s*<\/strong>/i); const v = m ? numero(m[1]) : NaN; return Number.isNaN(v) ? null : { valor: v } } },
]
export async function consultarTasa(fuentes = FUENTES_TASA, buscar = fetch) {
  for (const f of fuentes) {
    try {
      const r = await buscar(f.url, { signal: AbortSignal.timeout(8000), headers: { Accept: 'application/json, text/html' } })
      if (!r.ok) continue
      const t = await f.leer(r)
      if (t?.valor) return { valor: t.valor, fecha: t.fecha || new Date().toISOString(), fuente: f.nombre }
    } catch { /* siguiente fuente */ }
  }
  return null
}

/* ------------------------------------------------------------------ el mensaje de pedido de la página web */
// La web arma dos mensajes: «Hola Ikorart, quiero confirmar mi pedido.» (pagos) y «Hola Ikorart, quiero pedir el ramo
// *X* ($20).» (ficha del catálogo). Se leen sus líneas; si no es uno de esos, null.
const numDe = (t) => { const x = String(t || '').replace(/\./g, '').replace(',', '.'); const v = Number(x); return Number.isFinite(v) ? v : null }
// «domingo, 20 de diciembre de 2026» (o «20/12/2026», o «2026-12-20») → '2026-12-20'; si no se entiende, ''
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
export function fechaISO(t) {
  const n = normalizar(t || '')
  let a, m, dd
  let x = n.match(/(\d{4})-(\d{1,2})-(\d{1,2})/)
  if (x) [, a, m, dd] = x
  else if ((x = n.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/))) [, dd, m, a] = x
  else if ((x = n.match(/(\d{1,2}) de ([a-z]+)(?: de(?:l)? (\d{4}))?/)) && MESES.includes(x[2])) {
    dd = x[1]; m = MESES.indexOf(x[2]) + 1; a = x[3] || new Date().getFullYear()
  } else return ''
  const iso = `${a}-${String(m).padStart(2, '0')}-${String(dd).padStart(2, '0')}`
  return Number.isNaN(new Date(`${iso}T12:00:00Z`).getTime()) ? '' : iso
}

const ETIQUETA = (nombre) => new RegExp(`^[^A-Za-zÁÉÍÓÚÑáéíóúñ]*\\*?${nombre}:\\*?\\s*(.+)$`, 'i')
// Formato actual de la web (src/pedido.tsx, mensajeComanda): una línea por dato, «💐 *Ramo:* Granate · 6 rosas · $20»
function ordenWeb(t) {
  const lineas = t.split('\n').map((l) => l.trim())
  const dato = (nombre) => { const re = ETIQUETA(nombre); for (const l of lineas) { const m = l.match(re); if (m) return m[1].trim() } return '' }
  const sinDato = (v) => (/^(por confirmar|por coordinar|por elegir|sin tarjeta|a elecci[oó]n del florista)$/i.test(v) ? '' : v)
  const partes = dato('Ramo').split(' · ').map((x) => x.trim()).filter(Boolean)
  if (!partes.length) return null
  const w = { entrega: 'pickup', cotizar: false }
  const precioRamo = partes.find((x) => /^\$\s?[\d.,]+$/.test(x))
  w.arreglo = partes[0]
  w.flores = partes.length > 2 || (partes.length === 2 && !precioRamo) ? partes[1] : ''
  w.precio = precioRamo ? numDe(precioRamo.replace('$', '')) : null
  w.color = sinDato(dato('Color'))
  const ent = dato('Entrega')
  const zona = ent.match(/^Delivery a (.+?) · \$\s?([\d.,]+)/i)
  if (/^delivery/i.test(ent)) {
    w.entrega = 'delivery'
    if (/fuera de la lista|por cotizar/i.test(ent)) w.cotizar = true
    else if (zona) { w.zona = zona[1].trim(); w.delivery = numDe(zona[2]) }
  }
  w.direccion = sinDato(dato('Direcci[oó]n'))
  w.recibe = sinDato(dato('Recibe'))
  w.fecha = sinDato(dato('Fecha'))
  w.tarjeta = sinDato(dato('Tarjeta')).replace(/^[«“"]|[»”"]$/g, '')
  w.nombre = sinDato(dato('A nombre de'))
  const pago = normalizar(dato('Pago'))
  w.pago = /bolivar|pago movil/.test(pago) ? 'bolivares' : /zelle/.test(pago) ? 'zelle' : /binance|usdt/.test(pago) ? 'binance' : ''
  w.referencia = dato('Referencia')
  const tot = lineas.find((l) => /\*?Total:/i.test(l)) || ''
  w.total = numDe(tot.match(/Total:\s*\$\s?([\d.,]+)/i)?.[1])
  w.montoBs = numDe(tot.match(/≈\s*(?:Bs\.?\s*)?([\d.,]+)/i)?.[1])
  return w
}

export function pedidoWeb(texto) {
  const t = String(texto || '').replace(/\r/g, '')
  if (/NUEVA ORDEN WEB/i.test(t.split('\n').slice(0, 3).join(' '))) return ordenWeb(t)
  const n = normalizar(t)
  if (!/^hola ikorart,? quiero (confirmar mi pedido|pedir el ramo)/.test(n)) return null
  const linea = (re) => { for (const l of t.split('\n')) { const m = l.trim().match(re); if (m) return m } return null }
  const w = { entrega: 'pickup', cotizar: false }
  const ficha = t.match(/quiero pedir el ramo \*?([^*(\n]+?)\*?\s*\(\$\s?([\d.,]+)\)/i)
  if (ficha) { w.arreglo = ficha[1].trim(); w.precio = numDe(ficha[2]) }
  const arr = linea(/^Arreglo:\s*(.+?)(?:\s*\(\$\s?([\d.,]+)\))?$/i)
  if (arr) { w.arreglo = arr[1].trim(); w.precio = numDe(arr[2]) ?? w.precio }
  if (!w.arreglo) return null
  w.nombre = linea(/^Nombre:\s*(.+)$/i)?.[1]?.trim() || ''
  w.fecha = linea(/^Fecha de entrega:\s*(.+)$/i)?.[1]?.trim() || linea(/disponibilidad para el (.+?)\?/i)?.[1]?.trim() || ''
  const del = linea(/^Entrega:\s*delivery, zona (.+?) \(delivery \$\s?([\d.,]+)\)/i)
  const cot = linea(/^Entrega:\s*delivery a una direcci[oó]n que no aparece en la lista:\s*(.+?)\.?$/i)
  if (del) { w.entrega = 'delivery'; w.zona = del[1].trim(); w.delivery = numDe(del[2]) }
  else if (cot) { w.entrega = 'delivery'; w.cotizar = true; w.direccion = cot[1].trim() }
  else if (linea(/^Entrega:\s*delivery/i)) w.entrega = 'delivery'
  const pago = normalizar(linea(/^M[eé]todo de pago:\s*(.+)$/i)?.[1] || '')
  w.pago = /bolivar|pago movil/.test(pago) ? 'bolivares' : /zelle/.test(pago) ? 'zelle' : /binance|usdt/.test(pago) ? 'binance' : ''
  w.total = numDe(linea(/^Total:\s*\$\s?([\d.,]+)/i)?.[1])
  w.montoBs = numDe(linea(/Monto en bol[ií]vares:\s*Bs\.?\s*([\d.,]+)/i)?.[1] || linea(/^Total:.*≈\s*Bs\.?\s*([\d.,]+)/i)?.[1])
  w.color = linea(/^Color de preferencia:\s*(.+)$/i)?.[1]?.trim() || ''
  w.tarjeta = linea(/^Tarjeta de dedicatoria:\s*[“"«]?(.+?)[”"»]?$/i)?.[1]?.trim() || ''
  w.referencia = linea(/^Referencia \/ comprobante:\s*(.+)$/i)?.[1]?.trim() || ''
  return w
}
