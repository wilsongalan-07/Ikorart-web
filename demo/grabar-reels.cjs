// Uso: npx vite preview --port 4180 (desde ikorart/), luego: node demo/grabar-reels.cjs > demo/run-v.json
// Records the Ikorart page in its mobile layout at 1080x1920 (540x960 CSS at 2x) for Instagram Reels.
// Frames come from the CDP screencast and are written to a constant 30 fps video in real time.
const { chromium } = require('playwright');
// correo de Zelle que aparece en el video: ZELLE_CORREO=tu@correo node grabar-video.cjs (o grabar-reels.cjs)
const ZELLE_CORREO = process.env.ZELLE_CORREO || 'correo-zelle@ejemplo.com';
const { spawn } = require('child_process');
const path = require('path');
const DIR = __dirname;
const W = 540, H = 960, DSF = 2, FPS = 30;

const OVERLAY = `
(() => {
  if (document.getElementById('demo-ui')) return;
  const css = document.createElement('style');
  css.textContent = \`
    #demo-cursor{position:fixed;left:0;top:0;width:30px;height:30px;margin:-15px 0 0 -15px;border-radius:50%;
      border:2px solid #f8e6d2;background:rgba(242,179,194,.38);z-index:100000;pointer-events:none;
      box-shadow:0 2px 12px rgba(0,0,0,.45);transition:transform .15s ease}
    #demo-cursor.down{transform:scale(.7);background:rgba(242,179,194,.85)}
    #demo-card{position:fixed;inset:0;z-index:99998;display:grid;place-items:center;pointer-events:none;
      background:rgba(20,0,8,.74);backdrop-filter:blur(6px);opacity:0;transition:opacity .5s ease}
    #demo-card.on{opacity:1}
    #demo-card .box{width:88vw;padding:26px 24px;border-radius:22px;background:linear-gradient(170deg,#4d0a26,#2a0011 75%);
      border:1px solid rgba(248,230,210,.25);color:#f8e6d2;box-shadow:0 30px 80px rgba(0,0,0,.5);
      transform:translateY(14px) scale(.98);transition:transform .6s cubic-bezier(.2,.8,.2,1);margin-bottom:22vh}
    #demo-card.on .box{transform:none}
    #demo-card .k{font:500 10px/1 'IBM Plex Mono',monospace;letter-spacing:.18em;text-transform:uppercase;color:#f2b3c2}
    #demo-card h3{margin:10px 0 14px;font:400 34px/1 'Instrument Serif',serif}
    #demo-card p{margin:0;font:15px/1.55 'Inter Variable',system-ui,sans-serif;color:rgba(248,230,210,.78)}
    #demo-card .row{display:flex;justify-content:space-between;gap:12px;padding:11px 0;border-top:1px solid rgba(248,230,210,.18);
      font:15px/1.4 'Inter Variable',system-ui,sans-serif}
    #demo-card .row span:first-child{font:500 10px/1.6 'IBM Plex Mono',monospace;letter-spacing:.14em;text-transform:uppercase;color:rgba(248,230,210,.6)}
    #demo-card pre{margin:12px 0 0;padding:14px 16px;border-radius:14px;background:rgba(248,230,210,.07);white-space:pre-wrap;
      font:400 18px/1.4 'Instrument Serif',serif;color:#f8e6d2;border:1px solid rgba(248,230,210,.15)}
    #demo-card .to{margin-top:14px;font:500 10px/1.4 'IBM Plex Mono',monospace;letter-spacing:.14em;text-transform:uppercase;color:#f2b3c2}
    #demo-card.end{background:#2a0011}
    #demo-card.end .box{background:none;border:0;box-shadow:none;text-align:center}
    #demo-card.end img{width:78vw;height:auto;display:block;margin:0 auto 22px}
  \`;
  document.head.appendChild(css);
  const ui = document.createElement('div'); ui.id = 'demo-ui';
  ui.innerHTML = '<div id="demo-cursor"></div><div id="demo-card"><div class="box"></div></div>';
  document.body.appendChild(ui);
  const cur = document.getElementById('demo-cursor');
  addEventListener('mousemove', e => { cur.style.left = e.clientX + 'px'; cur.style.top = e.clientY + 'px'; }, true);
  addEventListener('mousedown', () => cur.classList.add('down'), true);
  addEventListener('mouseup', () => cur.classList.remove('down'), true);
  window.__card = (html, cls) => { const c = document.getElementById('demo-card');
    if (!html) { c.classList.remove('on'); return; }
    c.className = cls || ''; c.querySelector('.box').innerHTML = html; requestAnimationFrame(() => c.classList.add('on')); };
  window.open = (url) => { window.__wa = String(url); return null; };
})();
`;

(async () => {
  const browser = await chromium.launch({ args: ['--force-device-scale-factor=' + DSF, '--lang=es-VE'] });
  const ctx = await browser.newContext({
    viewport: { width: W, height: H }, deviceScaleFactor: DSF, locale: 'es-VE',
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  const page = await ctx.newPage();
  await page.goto('http://localhost:4180/', { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(OVERLAY);
  // Recording-only optimisation: software rendering of the 80px-blurred blobs at 2x costs ~300 ms a frame.
  // Photograph the blurred backdrop once and show that still image in its place (their drift is 26-36 s, imperceptible here).
  await page.addStyleTag({ content: '.rec-shot .rs-stage > :not(.rs-bg){visibility:hidden!important}.rec-shot .rs-stage::after{display:none!important}.rec-shot #demo-ui,.rec-shot .ik-fab{display:none!important}.rec-shot .rs-blob{animation:none!important}' });
  await page.evaluate(() => document.documentElement.classList.add('rec-shot'));
  await page.waitForTimeout(400);
  const bgShot = (await page.screenshot({ type: 'jpeg', quality: 95 })).toString('base64');
  await page.evaluate(() => document.documentElement.classList.remove('rec-shot'));
  await page.addStyleTag({ content: `.rs-bg{display:none!important}.rs-stage{background:#2a0011 url(data:image/jpeg;base64,${bgShot}) 0 0/100% 100% no-repeat!important}` });
  await page.waitForTimeout(300);

  // ---- screencast -> constant 30 fps video
  const enc = spawn('ffmpeg', ['-y', '-v', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '14', '-pix_fmt', 'yuv420p', path.join(DIR, 'raw-vertical.mp4')]);
  const cdp = await ctx.newCDPSession(page);
  let t0 = null, written = 0, last = null;
  cdp.on('Page.screencastFrame', async (f) => {
    const buf = Buffer.from(f.data, 'base64');
    const ts = f.metadata.timestamp;
    if (t0 === null) t0 = ts;
    const due = Math.floor((ts - t0) * FPS) + 1;     // frames that should exist up to this moment
    while (written < due - 1 && last) { enc.stdin.write(last); written++; }   // hold the previous frame
    if (written < due) { enc.stdin.write(buf); written++; }
    last = buf;
    cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
  });
  const tWall0 = Date.now();
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 90, maxWidth: W * DSF, maxHeight: H * DSF });

  const events = [], marks = [];
  const now = () => (Date.now() - tWall0) / 1000;
  const ev = (type, data = {}) => events.push([type, now(), data]);
  const mark = (n) => marks.push([n, now()]);
  const wait = (ms) => page.waitForTimeout(ms);
  const cap = async (k, t) => ev('cap', { k, t });
  const card = (html, cls) => { ev(html ? 'card' : 'uncard'); return page.evaluate(([h, c]) => window.__card(h, c), [html, cls]); };
  const zoom = (x, y, s) => ev('zoom', { x, y, s });
  const zoomOn = async (sel, s, dy = 0) => { const b = await page.locator(sel).first().boundingBox(); zoom(b.x + b.width / 2, b.y + b.height / 2 + dy, s); };
  const type = async (text, delay) => { for (const ch of text) { await page.keyboard.type(ch); ev('key'); await wait(delay); } };
  const move = async (x, y, ms = 700) => { await page.mouse.move(x, y, { steps: Math.max(6, Math.round(ms / 45)) }); };
  const moveTo = async (sel, ms) => { const b = await page.locator(sel).first().boundingBox(); await move(b.x + b.width / 2, b.y + b.height / 2, ms); return b; };
  const click = async (sel, ms = 700) => { await moveTo(sel, ms); await wait(180); ev('click'); await page.mouse.down(); await wait(110); await page.mouse.up(); };
  const scrollBy = async (px, ms) => { ev('whoosh'); const n = Math.max(1, Math.round(ms / 90)); for (let i = 0; i < n; i++) { await page.mouse.wheel(0, px / n); await wait(60); } };
  const scrollToSel = async (sel, ms, offset = 0) => {
    const d = await page.evaluate(([s, o]) => document.querySelector(s).getBoundingClientRect().top - o, [sel, offset]);
    await scrollBy(d, ms); await wait(1100);
  };

  await page.mouse.move(W / 2, H * 0.62);
  mark('intro');
  await wait(1800);
  await cap('Ikorart · Estudio Floral', 'Flores que dicen lo que sientes, desde Valencia, Carabobo.');
  await wait(3000);

  mark('cursor');
  await cap('Interactiva', 'Una flor hecha de palabras de amor. Tócala y reacciona.');
  await move(300, 560, 800); await move(250, 470, 800); await move(320, 420, 700);
  ev('click'); await page.mouse.down(); await wait(100); await page.mouse.up(); await wait(1400);

  mark('plant');
  await zoomOn('.rs-form', 1.45);
  await cap('Siembra una dedicatoria', 'Escribe una frase y florece en rosa dentro de la flor.');
  await click('#rs-memory', 700);
  await type('te quiero bonito', 95);
  await wait(400);
  await click('.rs-form button', 600);
  zoom(270, 480, 1.08);
  await move(280, 440, 1100);
  await wait(2200);

  mark('cta');
  await zoomOn('.ik-cta', 1.55);
  await cap('Botones de acción', 'Pide por WhatsApp o mira los arreglos con un toque.');
  await moveTo('.ik-btn--solid', 800); await wait(900);
  await moveTo('.ik-cta .ik-btn:not(.ik-btn--solid)', 600); await wait(1000);
  zoom(270, 480, 1);
  await move(430, 640, 700);

  mark('scroll1');
  await cap('Desliza', 'Al deslizar, la flor se abre y las palabras vuelan…');
  const heroScroll = await page.evaluate(() => document.querySelector('.rs-track').offsetHeight - innerHeight);
  await scrollBy(heroScroll * 0.42, 3600);
  await wait(3200);
  mark('scroll2');
  zoom(270, 420, 1.1);
  await cap('Desliza', '…y se juntan para formar el isotipo de Ikorart.');
  await scrollBy(heroScroll * 0.58 + 4, 4200);
  await wait(2600);

  zoom(270, 480, 1);
  mark('arreglos');
  await cap('Arreglos', 'Ramos, cajas, bodas y fechas especiales. Cada uno se pide por WhatsApp.');
  await scrollToSel('#arreglos', 1800, 30);
  await wait(600);
  await scrollToSel('.ik-card--a', 1100, 40);
  await moveTo('.ik-card--a .ik-btn', 700); await wait(600);
  await scrollToSel('.ik-card--b', 1100, 40);
  await moveTo('.ik-card--b .ik-btn', 600); await wait(600);
  await scrollToSel('.ik-card--c', 1100, 40);
  await moveTo('.ik-card--c .ik-btn', 600); await wait(700);

  mark('pagos');
  await cap('Pagos', 'Paga como prefieras: Binance Pay, bolívares o Zelle.');
  await scrollToSel('#pagos', 1800, 30);
  await wait(900);
  await scrollToSel('.ik-tabs', 1100, 110);
  await zoomOn('.ik-pay__methods', 1.15);
  await click('#tab-binance', 600); await wait(1300);
  await click('#tab-bolivares', 500); await wait(1500);
  await click('#tab-zelle', 500); await wait(1100);

  mark('copy');
  await cap('Pago con Zelle · Paso 1', `Copia el correo Zelle: ${ZELLE_CORREO}`);
  await zoomOn('.ik-dato:first-child', 1.7);
  await click('.ik-dato:first-child .ik-copy', 800);
  ev('chime');
  await wait(2200);

  mark('banco');
  zoom(270, 480, 1);
  await cap(null, null);
  await card(`
    <div class="k">Pago con Zelle · Paso 2</div>
    <h3>Envía el pago desde tu banco</h3>
    <p>Abre la app de tu banco en EE. UU., entra en Zelle y agrega el correo copiado.</p>
    <div style="margin-top:18px">
      <div class="row"><span>Correo Zelle</span><span>${ZELLE_CORREO}</span></div>
      <div class="row"><span>Titular</span><span>Ikorart</span></div>
      <div class="row"><span>Monto</span><span>El acordado (USD)</span></div>
    </div>`);
  await wait(5200);
  await card(null);
  await wait(500);

  mark('form');
  await cap('Pago con Zelle · Paso 3', 'Completa tu pedido con la referencia del pago.');
  await scrollToSel('.ik-order', 1500, 70);
  await zoomOn('.ik-order', 1.12, -40);
  await click('.ik-order input[autocomplete="name"]', 700);
  await page.locator('.ik-order input[autocomplete="name"]').focus();
  await type('Andrea Morales', 85);
  await moveTo('.ik-order select', 600);
  await page.selectOption('.ik-order select', 'Ramos');
  await wait(500);
  await click('.ik-order input[type="date"]', 600);
  await page.fill('.ik-order input[type="date"]', '2026-12-14');
  await page.keyboard.press('Escape');
  await wait(500);
  await click('.ik-order label:nth-of-type(4) input', 600);
  await page.locator('.ik-order label:nth-of-type(4) input').focus();
  await type('ZL 7731 0925', 85);
  await wait(700);

  mark('enviar');
  await cap('Pago con Zelle · Paso 4', 'Envía el comprobante por WhatsApp con un toque.');
  await zoomOn('.ik-order button[type="submit"]', 1.5);
  await wait(500);
  await click('.ik-order button[type="submit"]', 900);
  ev('chime');
  await wait(500);
  const wa = await page.evaluate(() => window.__wa || '');
  const msg = decodeURIComponent((wa.split('text=')[1] || ''));
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  zoom(270, 480, 1.06);
  await cap(null, null);
  await card(`
    <div class="k">Se abre WhatsApp</div>
    <h3>Tu mensaje, listo para enviar</h3>
    <p>Solo adjuntas la captura del pago y lo envías a Ikorart.</p>
    <pre>${esc(msg)}</pre>
    <div class="to">Para: +58 422-643 5674 · Ikorart</div>`);
  await wait(6500);
  await card(null);
  await wait(400);

  mark('fin');
  zoom(270, 480, 1);
  const logo = await page.evaluate(() => document.querySelector('.rs-kicker img').src);
  await card(`
    <img src="${logo}" alt="">
    <h3 style="margin:0 0 14px">Flores que dicen lo que sientes.</h3>
    <p>WhatsApp +58 422-643 5674<br>Instagram @ikorart<br>Valencia, Carabobo</p>`, 'end');
  await wait(4400);
  mark('end');

  await cdp.send('Page.stopScreencast');
  await new Promise((r) => setTimeout(r, 300));
  while (last && written < Math.floor(now() * FPS)) { enc.stdin.write(last); written++; }  // hold the final frame to the end
  enc.stdin.end();
  await new Promise((r) => enc.on('close', r));
  const total = now();
  console.log(JSON.stringify({ file: path.join(DIR, 'raw-vertical.mp4'), tStart: 0, total, wa, marks, events, written }));
  await browser.close();
})();
