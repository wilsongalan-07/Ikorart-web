// Records a presentation video of the Ikorart page: features, scrolling, and the Zelle → WhatsApp flow.
const { chromium } = require('playwright');
// correo de Zelle que aparece en el video: ZELLE_CORREO=tu@correo node grabar-video.cjs (o grabar-reels.cjs)
const ZELLE_CORREO = process.env.ZELLE_CORREO || 'correo-zelle@ejemplo.com';
const path = require('path');
const OUT = path.join(__dirname, 'raw');
const S = 1.5, W = 1920, H = 1080;

const OVERLAY = `
(() => {
  if (document.getElementById('demo-ui')) return;
  const css = document.createElement('style');
  css.textContent = \`
    #demo-cursor{position:fixed;left:0;top:0;width:22px;height:22px;margin:-11px 0 0 -11px;border-radius:50%;
      border:2px solid #f8e6d2;background:rgba(242,179,194,.35);z-index:100000;pointer-events:none;
      box-shadow:0 2px 10px rgba(0,0,0,.4);transition:transform .15s ease}
    #demo-cursor.down{transform:scale(.7);background:rgba(242,179,194,.8)}
    #demo-cap{position:fixed;left:50%;bottom:34px;transform:translate(-50%,12px);z-index:99999;pointer-events:none;
      max-width:min(860px,90vw);padding:14px 26px 15px;border-radius:999px;background:rgba(31,0,12,.86);
      border:1px solid rgba(248,230,210,.28);backdrop-filter:blur(10px);color:#f8e6d2;text-align:center;
      font:400 26px/1.15 'Instrument Serif',serif;opacity:0;transition:opacity .45s ease,transform .45s ease;
      box-shadow:0 14px 40px rgba(0,0,0,.45)}
    #demo-cap.on{opacity:1;transform:translate(-50%,0)}
    #demo-cap b{display:block;margin-bottom:6px;font:500 10.5px/1 'IBM Plex Mono',monospace;letter-spacing:.18em;
      text-transform:uppercase;color:#f2b3c2;font-weight:500}
    #demo-card{position:fixed;inset:0;z-index:99998;display:grid;place-items:center;pointer-events:none;
      background:rgba(20,0,8,.72);backdrop-filter:blur(6px);opacity:0;transition:opacity .5s ease}
    #demo-card.on{opacity:1}
    #demo-card .box{width:min(620px,88vw);padding:34px 38px;border-radius:24px;background:linear-gradient(170deg,#4d0a26,#2a0011 75%);
      border:1px solid rgba(248,230,210,.25);color:#f8e6d2;box-shadow:0 30px 80px rgba(0,0,0,.5);
      transform:translateY(14px) scale(.98);transition:transform .6s cubic-bezier(.2,.8,.2,1)}
    #demo-card.on .box{transform:none}
    #demo-card .k{font:500 10.5px/1 'IBM Plex Mono',monospace;letter-spacing:.18em;text-transform:uppercase;color:#f2b3c2}
    #demo-card h3{margin:12px 0 18px;font:400 38px/1 'Instrument Serif',serif}
    #demo-card p{margin:0;font:16px/1.6 'Inter Variable',system-ui,sans-serif;color:rgba(248,230,210,.78)}
    #demo-card .row{display:flex;justify-content:space-between;gap:16px;padding:12px 0;border-top:1px solid rgba(248,230,210,.18);
      font:16px/1.4 'Inter Variable',system-ui,sans-serif}
    #demo-card .row span:first-child{font:500 10.5px/1.6 'IBM Plex Mono',monospace;letter-spacing:.14em;text-transform:uppercase;color:rgba(248,230,210,.6)}
    #demo-card pre{margin:14px 0 0;padding:18px 20px;border-radius:16px;background:rgba(248,230,210,.07);white-space:pre-wrap;
      font:400 19px/1.45 'Instrument Serif',serif;color:#f8e6d2;border:1px solid rgba(248,230,210,.15)}
    #demo-card .to{margin-top:16px;font:500 11px/1 'IBM Plex Mono',monospace;letter-spacing:.14em;text-transform:uppercase;color:#f2b3c2}
    #demo-card.end{background:#2a0011}
    #demo-card.end .box{background:none;border:0;box-shadow:none;text-align:center}
    #demo-card.end img{width:min(460px,70vw);height:auto;display:block;margin:0 auto 26px}
  \`;
  document.head.appendChild(css);
  const ui = document.createElement('div'); ui.id = 'demo-ui';
  ui.innerHTML = '<div id="demo-cursor"></div><div id="demo-cap"></div><div id="demo-card"><div class="box"></div></div>';
  document.body.appendChild(ui);
  const cur = document.getElementById('demo-cursor');
  addEventListener('mousemove', e => { cur.style.left = e.clientX + 'px'; cur.style.top = e.clientY + 'px'; }, true);
  addEventListener('mousedown', () => cur.classList.add('down'), true);
  addEventListener('mouseup', () => cur.classList.remove('down'), true);
  window.__cap = (k, t) => { const c = document.getElementById('demo-cap');
    if (!t) { c.classList.remove('on'); return; }
    c.classList.remove('on'); setTimeout(() => { c.innerHTML = (k ? '<b>' + k + '</b>' : '') + t; c.classList.add('on'); }, 250); };
  window.__card = (html, cls) => { const c = document.getElementById('demo-card');
    if (!html) { c.classList.remove('on'); return; }
    c.className = cls || ''; c.querySelector('.box').innerHTML = html; requestAnimationFrame(() => c.classList.add('on')); };
  // capture the WhatsApp link instead of leaving the page
  window.open = (url) => { window.__wa = String(url); return null; };
})();
`;

(async () => {
  const browser = await chromium.launch({ args: ['--lang=es-VE'] });
  const ctx = await browser.newContext({
    viewport: { width: W, height: H },
    deviceScaleFactor: 1,
    locale: 'es-VE',
    permissions: ['clipboard-read', 'clipboard-write'],
    recordVideo: { dir: OUT, size: { width: W, height: H } },
  });
  const t0 = Date.now();
  const events = [];
  const ev = (type, data = {}) => events.push([type, (Date.now() - t0) / 1000, data]);
  const page = await ctx.newPage();
  const wait = (ms) => page.waitForTimeout(ms);
  const cap = async (k, t) => { ev('cap', { k, t }); };
  const card = (html, cls) => { ev(html ? 'card' : 'uncard'); return page.evaluate(([h, c]) => window.__card(h, c), [html, cls]); };
  const zoom = (x, y, s) => ev('zoom', { x, y, s });
  const zoomOn = async (sel, s) => { const b = await page.locator(sel).first().boundingBox(); zoom(b.x + b.width / 2, b.y + b.height / 2, s); };
  const type = async (text, delay) => { for (const ch of text) { await page.keyboard.type(ch); ev('key'); await wait(delay); } };
  let mx = W / 2, my = H / 2;
  const move = async (x, y, ms = 700) => { const steps = Math.max(6, Math.round(ms / 45)); await page.mouse.move(x, y, { steps }); mx = x; my = y; };
  const moveTo = async (sel, ms) => { const b = await page.locator(sel).first().boundingBox(); await move(b.x + b.width / 2, b.y + b.height / 2, ms); return b; };
  const click = async (sel, ms = 700) => { await moveTo(sel, ms); await wait(180); ev('click'); await page.mouse.down(); await wait(110); await page.mouse.up(); };
  const scrollBy = async (px, ms) => { ev('whoosh'); const n = Math.max(1, Math.round(ms / 90)); for (let i = 0; i < n; i++) { await page.mouse.wheel(0, px / n); await wait(60); } };
  const scrollToSel = async (sel, ms, offset = 0) => {
    const d = await page.evaluate(([s, o]) => document.querySelector(s).getBoundingClientRect().top - o, [sel, offset]);
    await scrollBy(d, ms); await wait(900);
  };

  await page.goto('http://localhost:4180/', { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(OVERLAY.replace(/(\d+(?:\.\d+)?)px/g, (m, n) => (n * S) + 'px'));
  const tStart = (Date.now() - t0) / 1000;
  const marks = [];
  const mark = (n) => marks.push([n, (Date.now() - t0) / 1000]);
  await page.mouse.move(mx, my);

  mark('intro')
  // 1. intro
  await wait(2600);
  await cap('Ikorart — Estudio Floral', 'Flores que dicen lo que sientes, desde Valencia, Carabobo.');
  await wait(3200);

  mark('cursor')
  // 2. the flower reacts to the cursor
  await cap('Interactiva', 'Una flor hecha de palabras de amor. Reacciona al pasar el cursor.');
  await move(690 * S, 520 * S, 900); await move(760 * S, 360 * S, 900); await move(820 * S, 300 * S, 700); await move(700 * S, 260 * S, 800);
  ev('click'); await page.mouse.down(); await wait(100); await page.mouse.up(); await wait(1300);

  mark('plant')
  // 3. plant a dedication
  await zoomOn('.rs-form', 1.75);
  await cap('Siembra una dedicatoria', 'Escribe una frase y florece en rosa dentro de la flor.');
  await click('#rs-memory');
  await type('te quiero bonito', 95);
  await wait(400);
  await click('.rs-form button', 600);
  zoom(700 * S, 330 * S, 1.25);
  await move(760 * S, 330 * S, 1200);
  await wait(2200);

  mark('cta')
  // 4. hero CTA buttons
  await zoomOn('.ik-cta', 1.8);
  await cap('Botones de acción', 'Pide por WhatsApp o mira los arreglos con un toque.');
  await moveTo('.ik-btn--solid', 900); await wait(900);
  await moveTo('.ik-cta .ik-btn:not(.ik-btn--solid)', 600); await wait(1000);
  zoom(640 * S, 360 * S, 1);
  await move(1100 * S, 420 * S, 700);

  mark('scroll1')
  // 5. scroll story: bloom → scatter → isotipo
  await cap('Desliza', 'Al deslizar, la flor se abre, las palabras vuelan…');
  const heroScroll = await page.evaluate(() => document.querySelector('.rs-track').offsetHeight - innerHeight);
  await scrollBy(heroScroll * 0.42, 3600);
  await wait(3200);
  mark('scroll2')
  zoom(720 * S, 380 * S, 1.12);
  await cap('Desliza', '…y se juntan para formar el isotipo de Ikorart.');
  await scrollBy(heroScroll * 0.58 + 4, 4200);
  await wait(2400);

  mark('arreglos')
  zoom(640 * S, 360 * S, 1);
  // 6. arrangements
  await cap('Arreglos', 'Ramos, cajas, bodas y fechas especiales. Cada uno se pide por WhatsApp.');
  await scrollToSel('#arreglos', 1800, -10);
  await scrollBy(330 * S, 1300);
  zoom(640 * S, 470 * S, 1.25);
  await moveTo('.ik-card--a .ik-btn', 900); await wait(700);
  await moveTo('.ik-card--b .ik-btn', 600); await wait(600);
  await moveTo('.ik-card--c .ik-btn', 600); await wait(600);
  await moveTo('.ik-card--d .ik-btn', 600); await wait(900);

  mark('pagos')
  // 7. payments
  await cap('Pagos', 'Paga como prefieras: Binance Pay, bolívares o Zelle.');
  zoom(640 * S, 360 * S, 1);
  await scrollToSel('#pagos', 1800, -10);
  await scrollBy(320 * S, 1200);
  await wait(1100);
  await zoomOn('.ik-pay__methods', 1.45);
  await click('#tab-binance', 600); await wait(1300);
  await click('#tab-bolivares', 500); await wait(1500);
  await click('#tab-zelle', 500); await wait(1100);

  mark('copy')
  // 8. Zelle step 1: copy the email
  await cap('Pago con Zelle · Paso 1', `Copia el correo Zelle: ${ZELLE_CORREO}`);
  await zoomOn('.ik-dato:first-child', 2.1);
  await click('.ik-dato:first-child .ik-copy', 800);
  ev('chime');
  await wait(2200);

  mark('banco')
  // 9. Zelle step 2: pay in the bank app (explained, not shown)
  zoom(640 * S, 360 * S, 1.12);
  await cap(null, null);
  await card(`
    <div class="k">Pago con Zelle · Paso 2</div>
    <h3>Envía el pago desde tu banco</h3>
    <p>Abre la app de tu banco en EE. UU., entra en Zelle y agrega el correo copiado.</p>
    <div style="margin-top:20px">
      <div class="row"><span>Correo Zelle</span><span>${ZELLE_CORREO}</span></div>
      <div class="row"><span>Titular</span><span>Ikorart</span></div>
      <div class="row"><span>Monto</span><span>El acordado por WhatsApp (USD)</span></div>
    </div>`);
  await wait(5200);
  await card(null);
  await wait(500);

  mark('form')
  // 10. Zelle step 3: fill in the order
  await cap('Pago con Zelle · Paso 3', 'Completa tu pedido con la referencia del pago.');
  await wait(300);
  await zoomOn('.ik-order', 1.6);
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

  mark('enviar')
  // 11. send to WhatsApp
  await cap('Pago con Zelle · Paso 4', 'Envía el comprobante por WhatsApp con un toque.');
  await zoomOn('.ik-order button[type="submit"]', 2);
  await wait(500);
  await click('.ik-order button[type="submit"]', 900);
  ev('chime');
  await wait(500);
  const wa = await page.evaluate(() => window.__wa || '');
  const msg = decodeURIComponent((wa.split('text=')[1] || ''));
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  await cap(null, null);
  zoom(640 * S, 360 * S, 1.3);
  await card(`
    <div class="k">Se abre WhatsApp</div>
    <h3>Tu mensaje, listo para enviar</h3>
    <p>Solo adjuntas la captura del pago y lo envías a Ikorart.</p>
    <pre>${esc(msg)}</pre>
    <div class="to">Para: +58 422-643 5674 · Ikorart</div>`);
  await wait(6500);
  await card(null);
  await wait(400);

  mark('fin')
  // 12. end card
  zoom(640 * S, 360 * S, 1);
  const logo = await page.evaluate(() => document.querySelector('.rs-kicker img').src);
  await card(`
    <img src="${logo}" alt="">
    <h3 style="margin:0 0 14px">Flores que dicen lo que sientes.</h3>
    <p>WhatsApp +58 422-643 5674 &nbsp;·&nbsp; Instagram @ikorart &nbsp;·&nbsp; Valencia, Carabobo</p>`, 'end');
  await wait(4200);

  mark('end')
  const total = (Date.now() - t0) / 1000;
  const video = page.video();
  await ctx.close();
  const file = await video.path();
  console.log(JSON.stringify({ file, tStart, total, wa, marks, events }));
  await browser.close();
})();
