#!/usr/bin/env node
// Ikorart · copia del negocio en Google Drive.
//
// Lo ejecuta cada 2 minutos el servicio ikorart-drive (scripts/negocio-vps.sh). Lee pedidos, clientes,
// inventario, gastos y cuentas de la base de datos y los manda a la hoja «Ikorart · Negocio» (drive/ikorart-drive.gs).
// Si nada cambió, solo pregunta si alguien anotó algo en «Pedidos sin web» o «Gastos sin web» y, si es así,
// lo pasa a la base de datos y lo marca en la hoja.
//
// Variables (en /etc/ikorart/bot.env y /etc/ikorart/negocio.env, nunca en el repo):
//   SUPABASE_URL, SUPABASE_SERVICE_KEY, DRIVE_URL, DRIVE_CLAVE
//   ESTADO_DIR (por defecto /var/lib/ikorart-negocio), DATOS (datos de la web, para los ramos)
//
// Uso: node drive-sync.mjs            una vuelta (lo normal)
//      node drive-sync.mjs --probar   solo comprueba que la hoja responde
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'

const E = process.env
const SUPA = (E.SUPABASE_URL || '').replace(/\/+$/, '')
const KEY = E.SUPABASE_SERVICE_KEY || ''
const URL_HOJA = E.DRIVE_URL || ''
const CLAVE = E.DRIVE_CLAVE || ''
const DIR = E.ESTADO_DIR || '/var/lib/ikorart-negocio'
const DATOS = E.DATOS || '/var/www/ikorart/actual/.bot/datos.json'
const ESTADO = `${DIR}/drive.json`
const FORZAR_MIN = 30 // aunque nada cambie, se reescribe la hoja cada media hora (por si alguien la tocó)

const log = (...a) => console.log(new Date().toISOString(), ...a)
if (!URL_HOJA || !CLAVE) { log('sin configurar: ejecuta negocio-vps.sh drive'); process.exit(0) }

/* ------------------------------------------------------------------ base de datos */
async function db(ruta, init = {}) {
  const r = await fetch(`${SUPA}/rest/v1/${ruta}`, {
    ...init,
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json', ...init.headers },
    signal: AbortSignal.timeout(30000),
  })
  if (!r.ok) throw new Error(`${ruta.split('?')[0]}: ${r.status} ${(await r.text()).slice(0, 200)}`)
  const t = await r.text()
  return t ? JSON.parse(t) : null
}

/* ------------------------------------------------------------------ formato para la hoja */
const TZ = 'America/Caracas'
const fecha = (iso) => (iso ? new Date(iso).toLocaleString('sv-SE', { timeZone: TZ }).slice(0, 16) : '')
const dia = (iso) => (iso ? new Date(iso).toLocaleDateString('en-CA', { timeZone: TZ }) : '')
const num = (v) => (v == null || v === '' ? '' : Number(v))
const ESTADOS = { pendiente: 'Pendiente', por_verificar: 'Por verificar', pagado: 'Pagado', preparando: 'Preparando', en_camino: 'En camino', entregado: 'Entregado', cancelado: 'Cancelado' }
const METODOS = { pago_movil: 'Pago Móvil', zelle: 'Zelle', binance: 'Binance', efectivo_usd: 'Efectivo $', efectivo_bs: 'Efectivo Bs', otro: 'Otro', capital: 'Capital (socios)' }
const ORIGENES = { web: 'Página web', whatsapp: 'WhatsApp', instagram: 'Instagram', tienda: 'En el estudio', telefono: 'Llamada', otro: 'Otro' }
const MOTIVOS = { inicial: 'Inventario inicial', compra: 'Compra', venta: 'Venta', devolucion: 'Devolución', merma: 'Merma', ajuste: 'Ajuste' }
const COBRADO = new Set(['pagado', 'preparando', 'en_camino', 'entregado'])

async function armarTablas() {
  const [pedidos, inventario, movimientos, recetas, gastos, cuentas, aportes] = await Promise.all([
    db('pedidos?select=*&order=creado.desc&limit=50000'),
    db('inventario?select=*&order=grupo.asc,codigo.asc'),
    db('movimientos?select=*&order=fecha.desc&limit=5000'),
    db('recetas?select=*&order=ramo_id.asc'),
    db('gastos?select=*&order=fecha.desc&limit=50000'),
    db('cuentas?select=*&order=orden.asc'),
    db('aportes?select=monto&limit=50000').catch(() => []),   // capital de los socios (si ya existe la tabla)
  ])
  const codigoDe = new Map(pedidos.map((p) => [p.id, p.codigo]))

  const Pedidos = pedidos.map((p) => ({
    ...p, creado: fecha(p.creado), pagado_el: fecha(p.pagado_el), entregado_el: fecha(p.entregado_el),
    origen: ORIGENES[p.origen] ?? p.origen, estado: ESTADOS[p.estado] ?? p.estado, metodo: METODOS[p.metodo] ?? '',
    entrega: p.entrega === 'delivery' ? 'Delivery' : 'Pick-up',
    precio: num(p.precio), descuento: num(p.descuento), delivery_cobrado: num(p.delivery_cobrado), delivery_pagado: num(p.delivery_pagado),
    total: num(p.total), monto_bs: num(p.monto_bs), tasa: num(p.tasa), para_fecha: p.para_fecha ?? '',
    mes_pago: COBRADO.has(p.estado) && p.pagado_el ? dia(p.pagado_el).slice(0, 7) : '',
    cobrado: COBRADO.has(p.estado) ? 'sí' : 'no',
  }))

  // clientes: agrupados por teléfono (o usuario, o nombre), como en el panel
  const m = new Map()
  for (const p of [...pedidos].reverse()) {
    const d = String(p.cliente_telefono || '').replace(/\D/g, '')
    const k = d.length >= 7 ? `t${d.slice(-10)}` : p.cliente_usuario ? `u${p.cliente_usuario.toLowerCase()}` : `n${(p.cliente_nombre || '').toLowerCase().trim()}`
    if (k === 'n') continue
    const c = m.get(k) ?? { nombre: '', telefono: '', usuario: '', compras: 0, gastado: 0, cancelados: 0, primero: p.creado, ultimo: p.creado, ramos: {} }
    if (p.cliente_nombre) c.nombre = p.cliente_nombre
    if (p.cliente_telefono) c.telefono = p.cliente_telefono
    if (p.cliente_usuario) c.usuario = p.cliente_usuario
    c.ultimo = p.creado
    if (COBRADO.has(p.estado)) { c.compras++; c.gastado += Number(p.total) }
    if (p.estado === 'cancelado') c.cancelados++
    if (p.ramo_nombre) c.ramos[p.ramo_nombre] = (c.ramos[p.ramo_nombre] ?? 0) + p.cantidad
    m.set(k, c)
  }
  const Clientes = [...m.values()].sort((a, b) => b.ultimo.localeCompare(a.ultimo)).map((c) => ({
    ...c, gastado: Math.round(c.gastado * 100) / 100, primero: dia(c.primero), ultimo: dia(c.ultimo),
    favorito: Object.entries(c.ramos).sort((a, b) => b[1] - a[1])[0]?.[0] ?? '',
  }))

  const Inventario = inventario.map((i) => ({
    ...i, stock: num(i.stock), minimo: num(i.minimo), costo: num(i.costo), valor: num(i.valor),
    reponer: i.activo && Number(i.minimo) > 0 && Number(i.stock) <= Number(i.minimo) ? (Number(i.stock) <= 0 ? 'Agotado' : 'Bajo') : '',
    activo: i.activo ? 'sí' : 'no',
  }))
  const Movimientos = movimientos.map((x) => ({ ...x, fecha: fecha(x.fecha), motivo: MOTIVOS[x.motivo] ?? x.motivo, cantidad: num(x.cantidad), costo_unit: num(x.costo_unit), pedido: x.pedido_id ? `#${codigoDe.get(x.pedido_id) ?? x.pedido_id}` : '' }))
  const Recetas = recetas.map((r) => ({ ramo: r.ramo_id, grupo: r.grupo, insumo: r.insumo ?? '', cantidad: num(r.cantidad) }))
  const Gastos = gastos.map((g) => ({ ...g, monto: num(g.monto), monto_bs: num(g.monto_bs), cuenta: METODOS[g.cuenta] ?? g.cuenta, mes: String(g.fecha).slice(0, 7) }))
  const Cuentas = cuentas.map((c) => {
    const bs = c.moneda === 'Bs'
    const entra = pedidos.filter((p) => COBRADO.has(p.estado) && p.metodo === c.codigo).reduce((a, p) => a + Number(bs ? p.monto_bs ?? (p.tasa ? p.total * p.tasa : 0) : p.total), 0)
      + (c.codigo === 'capital' ? aportes.reduce((a, x) => a + Number(x.monto), 0) : 0)
    const sale = gastos.filter((g) => g.cuenta === c.codigo).reduce((a, g) => a + Number(bs ? g.monto_bs ?? (g.tasa ? g.monto * g.tasa : 0) : g.monto), 0)
    const r2 = (n) => Math.round(n * 100) / 100
    return { nombre: c.nombre, moneda: c.moneda, saldo_inicial: num(c.saldo_inicial), entradas: r2(entra), salidas: r2(sale), saldo: r2(Number(c.saldo_inicial) + entra - sale) }
  })
  return { Pedidos, Clientes, Inventario, Movimientos, Recetas, Gastos, Cuentas }
}

/* ------------------------------------------------------------------ la hoja */
async function hoja(cuerpo) {
  const r = await fetch(URL_HOJA, {
    method: 'POST', redirect: 'follow', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ clave: CLAVE, ...cuerpo }), signal: AbortSignal.timeout(120000),
  })
  const t = await r.text()
  let j
  try { j = JSON.parse(t) } catch { throw new Error(`la hoja no respondió JSON (${r.status}): ¿la implementación es «Aplicación web» con acceso «Cualquier usuario»?`) }
  if (!j.ok) throw new Error(j.error === 'clave' ? 'la CLAVE no coincide con la de la hoja' : `la hoja dijo: ${j.error}`)
  return j
}

/* ------------------------------------------------------------------ lo anotado «sin web» */
const norm = (t) => String(t ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim()
const METODO_DE = { 'pago movil': 'pago_movil', zelle: 'zelle', binance: 'binance', 'efectivo $': 'efectivo_usd', 'efectivo bs': 'efectivo_bs', otro: 'otro' }
const ESTADO_DE = { pendiente: 'pendiente', pagado: 'pagado', entregado: 'entregado', cancelado: 'cancelado', '': 'pagado' }
const CATEGORIAS = ['Flores e insumos', 'Empaque y papelería', 'Delivery', 'Transporte', 'Sueldos', 'Alquiler y servicios', 'Publicidad', 'Comisiones', 'Equipos', 'Otros']
const fechaFila = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? String(v) : new Date().toLocaleDateString('en-CA', { timeZone: TZ }))

async function ramosConocidos() {
  const m = new Map()
  try { for (const r of JSON.parse(readFileSync(DATOS, 'utf8')).ramos || []) m.set(norm(r.nombre), r) } catch { /* sin datos de la web */ }
  try { for (const r of await db('ramos_web?select=id,nombre,precio')) m.set(norm(r.nombre), r) } catch { /* sin tabla */ }
  return m
}

async function importar(pendientes, vistos) {
  const importados = {}
  const ramos = (pendientes['Pedidos sin web'] || []).length ? await ramosConocidos() : new Map()
  const marcar = (hojaN, fila, texto) => { (importados[hojaN] ??= []).push({ fila, texto }) }
  const hoyTxt = new Date().toLocaleDateString('es-VE', { timeZone: TZ, day: '2-digit', month: '2-digit' })

  for (const f of pendientes['Pedidos sin web'] || []) {
    const huella = `p:${createHash('sha1').update(JSON.stringify(f)).digest('hex')}`
    if (vistos.has(huella)) { marcar('Pedidos sin web', f.fila, 'Sí (ya estaba)'); continue }
    try {
      const ramo = ramos.get(norm(f['Ramo']))
      const delivery = Number(f['Delivery $']) || 0
      const total = Number(f['Total $'])
      if (!(total >= 0) || f['Total $'] === '') throw new Error('falta el total')
      const estado = ESTADO_DE[norm(f['Estado'])] ?? 'pagado'
      const dia0 = fechaFila(f['Fecha'])
      const [p] = await db('pedidos', {
        method: 'POST', headers: { Prefer: 'return=representation' },
        body: JSON.stringify({
          creado: `${dia0}T12:00:00-04:00`, origen: 'otro', cliente_nombre: String(f['Cliente'] || '').slice(0, 80),
          cliente_telefono: String(f['Teléfono'] || '').slice(0, 30), ramo_id: ramo?.id ?? null,
          ramo_nombre: ramo?.nombre ?? '', extras: ramo ? '' : String(f['Ramo'] || '').slice(0, 300),
          cantidad: Math.max(1, Number(f['Cantidad']) || 1), precio: Math.max(0, total - delivery),
          entrega: norm(f['Entrega']) === 'delivery' ? 'delivery' : 'pickup', zona: String(f['Zona'] || '').slice(0, 80),
          delivery_cobrado: delivery, para_fecha: /^\d{4}-\d{2}-\d{2}$/.test(String(f['Para el'])) ? f['Para el'] : null,
          metodo: METODO_DE[norm(f['Cómo pagó'])] ?? '', estado,
          pagado_el: ['pagado', 'entregado'].includes(estado) ? `${dia0}T12:00:00-04:00` : null,
          cancelado_motivo: estado === 'cancelado' ? 'Anotado en Drive' : '',
          nota: `Anotado en Drive sin la web${f['Notas'] ? ` · ${f['Notas']}` : ''}`.slice(0, 1000),
        }),
      })
      vistos.add(huella)
      marcar('Pedidos sin web', f.fila, `Sí: #${p.codigo} (${hoyTxt})`)
    } catch (e) {
      marcar('Pedidos sin web', f.fila, `Revisar: ${String(e.message).slice(0, 120)} (borra esto para reintentar)`)
    }
  }

  for (const f of pendientes['Gastos sin web'] || []) {
    const huella = `g:${createHash('sha1').update(JSON.stringify(f)).digest('hex')}`
    if (vistos.has(huella)) { marcar('Gastos sin web', f.fila, 'Sí (ya estaba)'); continue }
    try {
      const monto = Number(f['Monto $'])
      if (!(monto >= 0) || f['Monto $'] === '') throw new Error('falta el monto')
      await db('gastos', {
        method: 'POST', headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({
          fecha: fechaFila(f['Fecha']), categoria: CATEGORIAS.find((c) => norm(c) === norm(f['Categoría'])) ?? 'Otros',
          descripcion: (String(f['Descripción'] || '').trim() || 'Gasto anotado en Drive').slice(0, 160).padEnd(2, '.'),
          monto, cuenta: METODO_DE[norm(f['Pagado con'])] ?? 'efectivo_usd', proveedor: String(f['Proveedor'] || '').slice(0, 80),
        }),
      })
      vistos.add(huella)
      marcar('Gastos sin web', f.fila, `Sí (${hoyTxt})`)
    } catch (e) {
      marcar('Gastos sin web', f.fila, `Revisar: ${String(e.message).slice(0, 120)} (borra esto para reintentar)`)
    }
  }
  return importados
}

/* ------------------------------------------------------------------ una vuelta */
async function main() {
  if (process.argv.includes('--probar')) {
    const j = await hoja({ accion: 'revisar' })
    log('la hoja responde. Pendientes sin web:', Object.values(j.pendientes || {}).reduce((a, x) => a + x.length, 0))
    return
  }
  mkdirSync(DIR, { recursive: true })
  let est = {}
  try { est = JSON.parse(readFileSync(ESTADO, 'utf8')) } catch { /* primera vez */ }
  const vistos = new Set(est.vistos || [])

  const tablas = await armarTablas()
  const huella = createHash('sha256').update(JSON.stringify(tablas)).digest('hex')
  const viejo = !est.enviado || Date.now() - est.enviado > FORZAR_MIN * 60000
  const cambio = huella !== est.huella || viejo
  let j = await hoja(cambio ? { accion: 'volcar', tablas } : { accion: 'revisar' })
  if (cambio) log(`copia enviada: ${tablas.Pedidos.length} pedidos, ${tablas.Inventario.length} códigos, ${tablas.Gastos.length} gastos`)

  const hay = Object.values(j.pendientes || {}).reduce((a, x) => a + x.length, 0)
  if (hay) {
    const importados = await importar(j.pendientes, vistos)
    j = await hoja({ accion: 'revisar', importados })
    log(`pasado a la web desde Drive: ${hay} filas`)
  }
  const ahora = Date.now()
  // deja constancia para el panel (Negocio → Finanzas → Copia en Google Drive)
  await db('negocio_ajustes?on_conflict=clave', {
    method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ clave: 'drive_ultima', valor: new Date(ahora).toISOString() }),
  }).catch((e) => log('aviso: no pude anotar la hora de la copia:', e.message))
  writeFileSync(ESTADO, JSON.stringify({
    huella: hay ? '' : huella,                    // si se importó algo, la próxima vuelta reescribe la hoja
    enviado: cambio ? ahora : est.enviado, vistos: [...vistos].slice(-2000),
  }))
}

main().catch((e) => { log('error:', e.message); process.exit(1) })
