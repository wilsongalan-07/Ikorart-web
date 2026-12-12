// Video «la historia de un pedido» (vertical 1080x1920) con datos ficticios.
// Necesita la web construida y servida en BASE (por defecto http://localhost:5600) con su base de datos de prueba,
// y demo/chat.html copiado como /demo-chat.html (y src/assets/isotipo-crema.png como /demo-isotipo.png).
// Uso: node demo/grabar-historia.cjs > demo/run-h.json      (SECO=1 → solo capturas en demo/raw/, sin video)
// Luego: python3 demo/posproduccion-historia.py
//
// Los datos reales de pago (teléfono, cédula, titular, Binance) se cambian por ficticios al servir la página:
// la grabación nunca los muestra. La tasa también es ficticia.
const { chromium } = require('playwright')
const { spawn } = require('child_process')
const path = require('path')
const fs = require('fs')

const DIR = __dirname
const BASE = process.env.BASE || 'http://localhost:5600'
const SECO = process.env.SECO === '1'
const W = 540, H = 960, DSF = 2, FPS = 30
const TASA = 105.2

// real → ficticio (en todo HTML/JS servido y en los textos del chat). Los datos reales se leen de los datos de la web
// (dist/.bot/datos.json, que genera scripts/datos-bot.mjs): este archivo no los repite.
const DATOS = JSON.parse(fs.readFileSync(path.join(DIR, '../dist/.bot/datos.json'), 'utf8'))
const FICTICIO = { telefono: '04145550198', cedula: '21487063', titular: 'Mariana Torres', binance: '1098765432' }
const CAMBIOS = (() => {
  const l = []
  const dato = (id, re) => (DATOS.pagos.find((p) => p.id === id)?.datos || []).find((x) => re.test(x.etiqueta))?.valor || ''
  const tel = dato('bolivares', /tel/i).replace(/\D/g, '')        // 0XXXXXXXXXX
  const ced = dato('bolivares', /c[eé]dula/i).replace(/\D/g, '')
  const tit = dato('bolivares', /titular/i)
  const bin = dato('binance', /id/i).replace(/\D/g, '')
  const wa = String(DATOS.marca.whatsapp || '').replace(/\D/g, '')   // 58XXXXXXXXXX
  const f = FICTICIO.telefono.slice(1)                              // XXXXXXXXXX
  for (const n of [tel.slice(1), wa.slice(2)].filter((x) => x.length >= 10)) {
    l.push([n, f], [`${n.slice(0, 3)}-${n.slice(3, 6)} ${n.slice(6)}`, `${f.slice(0, 3)}-${f.slice(3, 6)} ${f.slice(6)}`],
      [`${n.slice(0, 3)} ${n.slice(3, 6)} ${n.slice(6)}`, `${f.slice(0, 3)} ${f.slice(3, 6)} ${f.slice(6)}`], [`${n.slice(0, 3)}-${n.slice(3)}`, `${f.slice(0, 3)}-${f.slice(3)}`])
  }
  if (DATOS.marca.whatsappVisible) l.push([DATOS.marca.whatsappVisible, '+58 414-555 0198'])
  if (ced) l.push([ced, FICTICIO.cedula], [ced.replace(/\B(?=(\d{3})+$)/g, '.'), FICTICIO.cedula.replace(/\B(?=(\d{3})+$)/g, '.')])
  if (tit) l.push([tit, FICTICIO.titular], [tit.normalize('NFD').replace(/[\u0300-\u036f]/g, ''), FICTICIO.titular])
  if (bin) l.push([bin, FICTICIO.binance])
  return l.filter(([a]) => a)
})()
const enmascarar = (s) => CAMBIOS.reduce((t, [a, b]) => t.split(a).join(b), s)

const DIEGO = 'Diego Ramírez'
const TARJETA = 'Valentina, gracias por llenar mis días de color. Te amo. — Diego'
const RESENA = 'Le encantó a Valentina 😍 Llegó puntual, las rosas fresquísimas y la tarjeta tal cual la escribí. ¡Gracias, Ikorart!'

const OVERLAY = `
(() => {
  const go = () => {
    if (document.getElementById('demo-ui')) return
    const css = document.createElement('style')
    css.textContent = \`
      #demo-dedo{position:fixed;left:0;top:0;width:34px;height:34px;margin:-17px 0 0 -17px;border-radius:50%;
        background:radial-gradient(circle,rgba(255,255,255,.55),rgba(255,255,255,.22) 60%,rgba(255,255,255,0) 72%);
        border:1.5px solid rgba(255,255,255,.75);z-index:2147483646;pointer-events:none;opacity:0;
        box-shadow:0 2px 14px rgba(0,0,0,.35);transition:opacity .35s ease,transform .16s ease}
      #demo-dedo.on{opacity:1}
      #demo-dedo.down{transform:scale(.78);background:radial-gradient(circle,rgba(255,255,255,.8),rgba(255,255,255,.35) 60%,rgba(255,255,255,0) 72%)}
      .demo-onda{position:fixed;width:34px;height:34px;margin:-17px 0 0 -17px;border-radius:50%;border:2px solid rgba(255,255,255,.7);
        z-index:2147483645;pointer-events:none;animation:demo-onda .55s ease-out forwards}
      @keyframes demo-onda{to{transform:scale(2.4);opacity:0}}
      #demo-fin{position:fixed;inset:0;z-index:2147483640;display:grid;place-items:center;background:#2a0011;opacity:0;
        transition:opacity .9s ease;pointer-events:none;text-align:center;color:#f8e6d2}
      #demo-fin.on{opacity:1}
      #demo-fin img{width:74vw;height:auto;display:block;margin:0 auto 26px;transform:translateY(10px) scale(.97);transition:transform 1.4s cubic-bezier(.2,.8,.2,1)}
      #demo-fin.on img{transform:none}
      #demo-fin h3{font:400 38px/1.05 'Instrument Serif',serif;margin:0 0 18px}
      #demo-fin h3 em{font-style:italic}
      #demo-fin p{font:500 12px/1 'IBM Plex Mono',ui-monospace,monospace;letter-spacing:.22em;text-transform:uppercase;color:#f2b3c2}
    \`
    document.head.appendChild(css)
    const ui = document.createElement('div'); ui.id = 'demo-ui'
    ui.innerHTML = '<div id="demo-dedo"></div>'
    document.body.appendChild(ui)
    const d = document.getElementById('demo-dedo')
    let t = 0
    const ver = () => { d.classList.add('on'); clearTimeout(t); t = setTimeout(() => d.classList.remove('on'), 900) }
    addEventListener('mousemove', (e) => { d.style.left = e.clientX + 'px'; d.style.top = e.clientY + 'px'; ver() }, true)
    addEventListener('mousedown', (e) => { d.classList.add('down'); ver()
      const o = document.createElement('div'); o.className = 'demo-onda'; o.style.left = e.clientX + 'px'; o.style.top = e.clientY + 'px'
      document.body.appendChild(o); setTimeout(() => o.remove(), 700) }, true)
    addEventListener('mouseup', () => d.classList.remove('down'), true)
    // una palabra que sube y entra en la flor; al llegar la toma la flor de verdad (window.__flower.plant)
    window.__vuela = (texto, a, b, ms) => new Promise((ok) => {
      const w = document.createElement('div')
      w.textContent = texto
      w.style.cssText = 'position:fixed;left:0;top:0;z-index:2147483644;pointer-events:none;white-space:nowrap;font:italic 400 46px/1 "Instrument Serif",serif;color:#fbeee0;text-shadow:0 0 18px rgba(242,179,194,.9),0 0 42px rgba(242,179,194,.55)'
      document.body.appendChild(w)
      const r = w.getBoundingClientRect(), hw = r.width / 2, hh = r.height / 2
      const pt = (x, y, s, o, rot) => ({ transform: 'translate(' + (x - hw) + 'px,' + (y - hh) + 'px) scale(' + s + ') rotate(' + rot + 'deg)', opacity: o })
      const mx = (a.x + b.x) / 2 - 70, my = (a.y + b.y) / 2 + 40
      const k = (o, e, f) => Object.assign(f, { offset: o, easing: e })
      const an = w.animate([
        k(0, 'ease-out', pt(a.x, a.y, 1, 0, -6)),
        k(0.16, 'ease-in-out', pt(a.x - 14, a.y - 110, 1.06, 1, -4)),
        k(0.55, 'ease-in-out', pt(mx, my, 0.95, 1, 3)),
        k(0.88, 'ease-in', pt(b.x, b.y, 0.32, 0.95, 0)),
        k(1, 'linear', pt(b.x, b.y, 0.24, 0, 0)),
      ], { duration: ms, fill: 'forwards' })
      setTimeout(() => { window.__flower && window.__flower.plant(texto, { x: b.x, y: b.y }) }, ms * 0.86)
      an.onfinish = () => { w.remove(); ok() }
    })
    window.__fin = (logo) => { const f = document.createElement('div'); f.id = 'demo-fin'
      f.innerHTML = '<div><img src="' + logo + '" alt=""><h3>Flores que dicen<br>lo que <em>sientes.</em></h3><p>ikorart.com</p></div>'
      document.body.appendChild(f); requestAnimationFrame(() => requestAnimationFrame(() => f.classList.add('on'))) }
  }
  if (document.body) go(); else document.addEventListener('DOMContentLoaded', go)
  window.open = (url) => { window.__wa = String(url); return { closed: false, close() {}, focus() {} } }
})()
`

;(async () => {
  const { atender, bienvenida, entregadoYResena } = await import(path.join(DIR, '../bot/respuestas.mjs'))
  const datosBot = DATOS
  const ahora = new Date('2026-12-12T15:30:00-04:00')
  const tasaBot = { valor: TASA, fecha: ahora.toISOString() }

  const browser = await chromium.launch({ args: ['--force-device-scale-factor=' + DSF, '--lang=es-VE', '--accept-lang=es-VE,es'] })
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: DSF, locale: 'es-VE', timezoneId: 'America/Caracas', hasTouch: false })
  await ctx.addInitScript(OVERLAY)
  await ctx.addInitScript(() => {
    // la tasa ficticia ya «consultada», igual que si el visitante hubiera pasado antes
    try { localStorage.removeItem('ikorart:tasa-euro') } catch {}
  })
  const tasaJson = JSON.stringify({ fuente: 'oficial', nombre: 'Euro', compra: TASA, venta: TASA, promedio: TASA, fechaActualizacion: '2026-12-12T12:00:00.000Z' })
  await ctx.route(/dolarapi|bcv\.today|allratestoday/, (r) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: tasaJson }))
  await ctx.route((u) => u.href.startsWith(BASE) && !u.pathname.startsWith('/rest/'), async (route) => {
    const res = await route.fetch()
    const ct = res.headers()['content-type'] || ''
    if (!/html|javascript/.test(ct)) return route.fulfill({ response: res })
    let body = enmascarar(await res.text())
    // deja a mano la flor de la portada para el final del video
    body = body.replace(/(\w+)=new (\w+)\((\w+),\{word:/, '$1=window.__flower=new $2($3,{word:')
    route.fulfill({ response: res, body })
  })
  await ctx.route(/instagram|cdninstagram|fbcdn/, (r) => r.abort())
  // la reseña del video no se guarda en ninguna base: la respuesta es simulada
  await ctx.route((u) => u.pathname === '/rest/v1/resenas', (r) => r.request().method() === 'POST'
    ? r.fulfill({ status: 201, contentType: 'application/json', body: '[]' }) : r.fallback())

  const page = await ctx.newPage()
  page.on('pageerror', (e) => process.stderr.write('pageerror ' + e.message + '\n'))

  // chat vacío y sin restos de otras grabaciones
  await page.goto(BASE + '/demo-chat.html')
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); window.__chat.reiniciar(); window.__chat.hora('3:30 p. m.') })
  await page.reload({ waitUntil: 'networkidle' })
  await page.evaluate(() => document.fonts.ready)

  // ---- grabación: screencast → video a 30 fps constantes
  const events = [], marks = []
  let tWall0 = Date.now()
  const now = () => (Date.now() - tWall0) / 1000
  let enc = null, cdp = null, written = 0, last = null
  const rawFile = path.join(DIR, 'raw-historia.mp4')
  if (!SECO) {
    enc = spawn('ffmpeg', ['-y', '-v', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '14', '-pix_fmt', 'yuv420p', rawFile])
    cdp = await ctx.newCDPSession(page)
    let t0 = null
    cdp.on('Page.screencastFrame', async (f) => {
      const buf = Buffer.from(f.data, 'base64')
      if (t0 === null) { t0 = f.metadata.timestamp; tWall0 = Date.now() }
      const due = Math.floor((f.metadata.timestamp - t0) * FPS) + 1
      while (written < due - 1 && last) { enc.stdin.write(last); written++ }
      if (written < due) { enc.stdin.write(buf); written++ }
      last = buf
      cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {})
    })
    await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: W * DSF, maxHeight: H * DSF })
    await page.waitForTimeout(400)
  }
  // la navegación corta el screencast de CDP: se reanuda en cada página
  const reanudar = async () => { if (!SECO) await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: W * DSF, maxHeight: H * DSF }).catch(() => {}) }

  const ev = (type, data = {}) => events.push([type, now(), data])
  let nShot = 0
  const mark = async (n) => { marks.push([n, now()]); if (SECO) await page.screenshot({ path: path.join(DIR, 'raw', `${String(nShot++).padStart(2, '0')}-${n}.jpg`), type: 'jpeg', quality: 70 }) }
  const wait = (ms) => page.waitForTimeout(ms)
  const zoom = (x, y, s) => ev('zoom', { x, y, s })
  const zoomOn = async (sel, s, dy = 0) => { const b = await page.locator(sel).first().boundingBox(); zoom(b.x + b.width / 2, b.y + b.height / 2 + dy, s) }
  const sinZoom = () => zoom(W / 2, H / 2, 1)
  const type = async (text, delay = 70) => {
    for (const ch of text) {
      if (/\p{Extended_Pictographic}|[\u{1F3FB}-\u{1F3FF}️‍]/u.test(ch)) await page.keyboard.insertText(ch)
      else await page.keyboard.type(ch)
      ev('key'); await wait(delay + (ch === ' ' ? 25 : 0) + Math.random() * 30)
    }
  }
  const move = (x, y, ms = 650) => page.mouse.move(x, y, { steps: Math.max(6, Math.round(ms / 40)) })
  const moveTo = async (sel, ms) => { const l = page.locator(sel).first(); await l.scrollIntoViewIfNeeded().catch(() => {}); const b = await l.boundingBox(); await move(b.x + b.width / 2, b.y + b.height / 2, ms); return b }
  const tap = async (sel, ms = 650) => { await moveTo(sel, ms); await wait(160); ev('click'); await page.mouse.down(); await wait(100); await page.mouse.up() }
  const scrollBy = async (px, ms) => { ev('whoosh'); const n = Math.max(1, Math.round(ms / 70)); for (let i = 0; i < n; i++) { await page.mouse.wheel(0, px / n); await wait(55) } }
  const scrollToSel = async (sel, ms, offset = 80) => {
    const d = await page.evaluate(([s, o]) => document.querySelector(s).getBoundingClientRect().top - o, [sel, offset])
    await scrollBy(d, ms); await wait(900)
  }
  const ir = async (url) => { ev('pasa'); await page.goto(url, { waitUntil: 'networkidle' }); await page.evaluate(() => document.fonts.ready); await reanudar(); await wait(500) }
  const chat = (fn, ...a) => page.evaluate(([f, a]) => window.__chat[f](...a), [fn, a])
  const recibe = async (texto, extra = {}, escribe = 1500) => {
    await chat('escribiendo', true); ev('typing'); await wait(escribe)
    await chat('recibir', enmascarar(texto), extra); ev('llega'); await wait(300)
  }
  const escribeYManda = async (texto) => {
    await tap('#caja', 500); await wait(250); await type(texto, 85); await wait(350)
    await tap('#enviar', 450); ev('manda'); await wait(500)
  }

  // ================================================================ 1. WhatsApp: «Hola Ikorart»
  await page.mouse.move(W * 0.62, H * 0.8)
  await mark('hola')
  await wait(900)
  await escribeYManda('Hola Ikorart 🌸')
  await chat('hora', '3:30 p. m.')
  sinZoom()
  await wait(400)
  const bv = bienvenida(datosBot, { nombre: 'Diego', ahora, enHorarioBot: true })
  await mark('bienvenida')
  await recibe(bv.texto, { preview: { url: BASE + '/', img: '/bot/catalogo-mini.jpg', titulo: 'Ikorart · Estudio Floral', desc: 'Ramos hechos a mano, catálogo y delivery en Valencia.', dominio: 'ikorart.com' } }, 1700)
  await chat('enLinea')
  await wait(600)
  const linkSel = '#lista .m:last-child .b > a:not(.pv)'
  await zoomOn(linkSel, 1.3)
  await wait(1700)
  await tap(linkSel, 700)
  await wait(500)

  // ================================================================ 2. Portada: la flor
  await ir(BASE + '/')
  sinZoom()
  await page.mouse.move(W * 0.6, H * 0.75)
  await mark('portada')
  await wait(3200)
  zoom(W / 2, H * 0.62, 1.12)
  await move(W * 0.45, H * 0.6, 900); await move(W * 0.55, H * 0.52, 900)
  await wait(900)
  await mark('flor')
  const hero = await page.evaluate(() => document.querySelector('.rs-track').offsetHeight - innerHeight)
  sinZoom()
  await scrollBy(hero * 0.5, 3200)
  await wait(2600)
  zoom(W / 2, H * 0.45, 1.08)
  await scrollBy(hero * 0.5 + 10, 3200)
  await wait(2400)
  sinZoom()
  await mark('casa')
  await scrollToSel('.ik-casa', 1400, 220)
  await wait(900)
  await zoomOn('.ik-casa .ik-btn--solid', 1.3)
  await wait(500)
  await tap('.ik-casa .ik-btn--solid', 700)
  await wait(400)

  // ================================================================ 3. Catálogo → Granate
  await ir(BASE + '/catalogo')
  sinZoom()
  await mark('catalogo')
  await wait(1400)
  await zoomOn('.ik-top__tasa', 1.45)
  await wait(1500)
  sinZoom()
  await wait(300)
  await scrollBy(700, 1500); await wait(700)
  await scrollBy(900, 1500); await wait(700)
  await scrollToSel('.ik-card:has(button[aria-label^="Ver Granate"])', 1500, 70)
  await mark('granate')
  await zoomOn('.ik-card:has(button[aria-label^="Ver Granate"]) .ik-card__row', 1.2, -60)
  await wait(1200)
  sinZoom()
  await tap('button[aria-label^="Ver Granate"]', 700)
  await wait(1500)
  await mark('ficha')
  await zoomOn('.ik-ficha__price', 1.3)
  await wait(1900)
  sinZoom()
  await page.locator('.ik-ficha').evaluate((d) => d.querySelector('.ik-ficha__body')?.scrollBy?.({ top: 0 }))
  const pagosLink = '.ik-ficha a[href*="pagos"]'
  await moveTo(pagosLink, 900)
  await wait(600)
  await tap(pagosLink, 300)
  await wait(300)

  // ================================================================ 4. Preguntas (un vistazo) — por el menú
  await ir(BASE + '/preguntas')
  sinZoom()
  await mark('preguntas')
  await wait(900)
  await scrollToSel('details.ik-faq__item', 1100, 160)
  const faq = page.locator('details.ik-faq__item summary', { hasText: 'delivery' }).first()
  await faq.scrollIntoViewIfNeeded()
  const fb = await faq.boundingBox()
  zoom(W / 2, fb.y + 60, 1.1)
  await move(fb.x + fb.width / 2, fb.y + fb.height / 2, 700); await wait(150); ev('click'); await page.mouse.down(); await wait(90); await page.mouse.up()
  await wait(2600)
  sinZoom()
  await wait(400)

  // ================================================================ 5. Pagos: Pago Móvil, tasa, formulario
  await ir(BASE + '/pagos')
  sinZoom()
  await mark('pagos')
  await wait(900)
  await scrollToSel('.ik-tabs', 1300, 150)
  await tap('#tab-bolivares', 650)
  await wait(900)
  await zoomOn('.ik-datos', 1.12)
  await wait(2400)
  sinZoom()
  await mark('calc')
  await scrollToSel('.ik-calc', 1200, 110)
  await zoomOn('.ik-calc', 1.12)
  const usd = '.ik-calc input >> nth=0'
  await tap(usd, 600)
  await page.locator(usd).fill('')
  await type('24', 160)
  await wait(1800)
  sinZoom()
  await mark('form')
  await scrollToSel('.ik-order', 1300, 70)
  await zoomOn('.ik-order input[autocomplete="name"]', 1.15)
  await tap('.ik-order input[autocomplete="name"]', 600)
  await type(DIEGO, 75)
  await wait(300)
  sinZoom()
  await moveTo('.ik-order select', 500); await wait(500)
  await tap('.ik-order input[type="date"]', 600)
  await page.fill('.ik-order input[type="date"]', '2026-12-19')
  ev('key'); await wait(700)
  await tap('.ik-order input[placeholder="ej. 004512"]', 600)
  await type('004517', 120)
  await wait(400)
  await mark('tarjeta')
  await page.locator('.ik-order .ik-tarjeta textarea').scrollIntoViewIfNeeded()
  await wait(200)
  await zoomOn('.ik-order .ik-tarjeta', 1.15)
  await tap('.ik-order .ik-tarjeta textarea', 600)
  await type(TARJETA, 62)
  await wait(900)
  sinZoom()
  await mark('entrega')
  await scrollToSel('.ik-order .ik-entrega', 1000, 90)
  await tap('.ik-order .ik-entrega .ik-tab:nth-child(2)', 600)
  await wait(700)
  await tap('.ik-order .ik-entrega__buscar input', 600)
  await type('El Bosque', 95)
  await wait(700)
  const chip = page.locator('.ik-order .ik-chip', { hasText: 'El Bosque' }).first()
  await zoomOn('.ik-order .ik-zonas', 1.12)
  await wait(500)
  const cb = await chip.boundingBox()
  await move(cb.x + cb.width / 2, cb.y + cb.height / 2, 600); await wait(150); ev('click'); await page.mouse.down(); await wait(100); await page.mouse.up()
  await wait(900)
  sinZoom()
  await mark('total')
  await scrollToSel('.ik-order .ik-total', 1000, 260)
  const tb = await page.locator('.ik-order .ik-total').boundingBox()
  zoom(tb.x + tb.width * 0.7, tb.y + tb.height / 2, 1.3)
  ev('chime')
  await wait(2600)
  sinZoom()
  await tap('.ik-order button[type="submit"]', 700)
  await wait(700)
  const wa = await page.evaluate(() => window.__wa || '')
  const pedido = decodeURIComponent((wa.split('text=')[1] || '').replace(/\+/g, ' '))
  if (!/quiero confirmar mi pedido/i.test(pedido)) throw new Error('no salió el mensaje del pedido: ' + wa)

  // ================================================================ 6. WhatsApp: el pedido y la atención
  await ir(BASE + '/demo-chat.html')
  await chat('hora', '3:41 p. m.')
  await chat('enLinea')
  await chat('redactar', enmascarar(pedido))
  sinZoom()
  await mark('wa-pedido')
  await wait(1500)
  zoom(W / 2, H - 200, 1.2)
  await wait(1400)
  await tap('.cl', 600)
  await wait(500)
  sinZoom()
  await chat('adjuntar', { banco: '', monto: '2.524,80', filas: [['Fecha', '12/12/2026 3:39 p. m.'], ['Referencia', '004517'], ['Banco destino', '0102 · Venezuela'], ['Teléfono destino', '0414-555.01.98'], ['Cédula destino', 'V-21.487.063']] })
  await tap('#enviar', 500)
  ev('manda')
  await wait(1600)
  const r1 = atender({ texto: 'Hola Ikorart 🌸', d: datosBot, estado: {}, canal: 'whatsapp', tasa: tasaBot, nombre: 'Diego', ahora, codigo: 'K7Q2' })
  const r2 = atender({ texto: pedido, d: datosBot, estado: r1.estado, canal: 'whatsapp', tasa: tasaBot, nombre: 'Diego', ahora, codigo: 'K7Q2' })
  if (!r2.comanda) throw new Error('el bot no reconoció el pedido:\n' + r2.texto)
  await mark('orden')
  await recibe(r2.texto, {}, 1800)
  await wait(500)
  const ord = await page.locator('#lista .m:last-child .b strong').first().boundingBox()
  zoom(W * 0.42, ord.y + 120, 1.2)
  await wait(3200)
  sinZoom()
  await wait(500)
  await mark('agente')
  await chat('hora', '3:52 p. m.')
  await recibe('¡Perfecto, Diego! 🙌 Ya verificamos tu pago y está todo listo ✅\nTu ramo *Granate* estará listo a la hora coordinada del pedido 🌹', {}, 2200)
  await chat('enLinea')
  await wait(2600)
  await mark('camino')
  await chat('dia', 'Sábado')
  ev('pasa')
  await chat('hora', '11:40 a. m.')
  await wait(900)
  await recibe('¡Buenos días, Diego! 🌸 Tu ramo ya fue elaborado 💐\nVa en camino a tu dirección en El Bosque 🛵', {}, 2000)
  await chat('enLinea')
  await wait(1500)
  await chat('hora', '11:42 a. m.')
  zoom(W / 2, H - 120, 1.12)
  await escribeYManda('¡Muchas gracias! 🙏')
  sinZoom()
  await wait(900)
  await mark('llego')
  await chat('hora', '12:25 p. m.')
  ev('pasa')
  zoom(W / 2, H - 120, 1.12)
  await escribeYManda('Sí, ya llegó. ¡Está hermoso! 😍')
  sinZoom()
  await wait(900)
  await mark('resena-wa')
  await chat('hora', '12:31 p. m.')
  await recibe(entregadoYResena(datosBot, { codigo: 'K7Q2', cliente_nombre: DIEGO }), { preview: { url: BASE + '/resenas', img: '/og-ikorart.jpg', titulo: 'Reseñas · Ikorart', desc: 'Lo que cuentan quienes regalaron o recibieron un ramo.', dominio: 'ikorart.com' } }, 1800)
  await chat('enLinea')
  await wait(800)
  await zoomOn(linkSel, 1.3)
  await wait(1900)
  await tap(linkSel, 700)
  await wait(400)

  // ================================================================ 7. La reseña
  await ir(BASE + '/resenas')
  sinZoom()
  // la sección de Instagram trae fotos publicadas con datos de contacto: fuera del video
  await page.addStyleTag({ content: '#instagram{visibility:hidden!important}' })
  await mark('resenas')
  await wait(800)
  await scrollToSel('.ik-dejar__f', 1400, 120)
  await zoomOn('.ik-elegir__row', 1.3)
  for (let n = 1; n <= 5; n++) { await moveTo(`.ik-elegir__e:nth-child(${n})`, n === 1 ? 600 : 160); await wait(60) }
  await wait(150); ev('click'); await page.mouse.down(); await wait(90); await page.mouse.up()
  ev('chime')
  await wait(1100)
  sinZoom()
  await tap('.ik-dejar__f input[autocomplete="given-name"]', 600)
  await type('Diego R.', 85)
  await moveTo('.ik-dejar__f select', 500)
  const op = await page.locator('.ik-dejar__f select option', { hasText: 'Granate' }).first().getAttribute('value').catch(() => null)
  if (op != null) { await page.selectOption('.ik-dejar__f select', op); ev('click') }
  await wait(500)
  await mark('resena-texto')
  await page.locator('.ik-dejar__f textarea').scrollIntoViewIfNeeded()
  await zoomOn('.ik-dejar__f textarea', 1.12)
  await tap('.ik-dejar__f textarea', 600)
  await type(RESENA, 52)
  await wait(800)
  sinZoom()
  await tap('.ik-dejar__f button[type="submit"]', 700)
  await wait(1200)
  await zoomOn('.ik-dejar__marco', 1.1)
  ev('chime')
  await wait(2400)
  sinZoom()

  // ================================================================ 8. De vuelta a la portada: una palabra llega a la flor
  await ir(BASE + '/')
  sinZoom()
  await page.mouse.move(W * 0.7, H * 0.9)
  await mark('vuelta')
  await page.evaluate(() => document.querySelector('.ik-fab')?.style.setProperty('opacity', '0'))
  await wait(2400)
  // baja hasta que las palabras forman la flor de Ikorart
  const meta = 1920
  ev('whoosh')
  for (let i = 0; i < 40; i++) { await page.mouse.wheel(0, meta / 40); await wait(70) }
  await page.evaluate((y) => scrollTo(0, y), meta)
  await page.mouse.move(W * 0.85, H * 0.92, { steps: 4 })
  await wait(2600)
  zoom(W / 2, 440, 1.3)
  await wait(900)
  await mark('palabra')
  ev('magia')
  await page.evaluate(([w, h]) => window.__vuela('Valentina', { x: w * 0.62, y: h + 30 }, { x: w / 2 + 20, y: 430 }, 4400), [W, H])
  ev('llega-flor')
  await wait(2600)
  zoom(W / 2, 450, 1.12)
  await wait(1600)
  sinZoom()
  await wait(900)
  await mark('fin')
  const logo = await page.evaluate(() => document.querySelector('.rs-kicker img')?.src || '/logo-crema.png')
  ev('fin')
  await page.evaluate((l) => window.__fin(l), logo)
  await wait(4300)
  await mark('end')

  if (!SECO) {
    await cdp.send('Page.stopScreencast')
    await new Promise((r) => setTimeout(r, 300))
    while (last && written < Math.floor(now() * FPS)) { enc.stdin.write(last); written++ }
    enc.stdin.end()
    await new Promise((r) => enc.on('close', r))
  }
  console.log(JSON.stringify({ file: rawFile, total: now(), marks, events, written, pedido: enmascarar(pedido) }))
  await browser.close()
})().catch((e) => { console.error(e); process.exit(1) })
