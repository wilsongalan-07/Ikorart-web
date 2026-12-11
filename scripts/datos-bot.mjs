// Ikorart · datos de la tienda para el asistente de WhatsApp e Instagram.
// Se ejecuta después de «vite build»: lee src/ikorart.config.ts y src/preguntas-datos.ts (la misma
// información que muestra la web) y escribe dist/.bot/datos.json. Nginx no sirve carpetas que empiezan
// por punto, así que este archivo no se publica: solo lo lee el bot en el servidor.
import { build } from 'esbuild'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const entrada = `
  import * as c from './src/ikorart.config'
  import { PREGUNTAS } from './src/preguntas-datos'
  import { FLORES, PASOS } from './src/cuidados-datos'
  export default {
    marca: c.MARCA, sitio: c.SITIO_URL, horario: c.HORARIO, anticipacionDias: c.ANTICIPACION_DIAS,
    servicios: c.SERVICIOS, zonas: c.ZONAS,
    pagos: c.PAGOS.map((p) => ({ id: p.id, nombre: p.nombre, moneda: p.moneda, resumen: p.resumen, datos: p.datos, pasos: p.pasos })),
    ramos: c.RAMOS.map(({ foto, alt, ...r }) => r),
    preguntas: PREGUNTAS, cuidados: { pasos: PASOS, flores: FLORES },
  }
`
const r = await build({
  stdin: { contents: entrada, resolveDir: raiz, loader: 'ts' },
  bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'error',
  loader: { '.webp': 'empty', '.png': 'empty', '.jpg': 'empty', '.svg': 'empty' },
  define: { 'import.meta.env': '{}' },
})
const mod = await import('data:text/javascript;base64,' + Buffer.from(r.outputFiles[0].text).toString('base64'))
const destino = resolve(raiz, 'dist/.bot/datos.json')
mkdirSync(dirname(destino), { recursive: true })
writeFileSync(destino, JSON.stringify({ generado: new Date().toISOString(), ...mod.default }, null, 1))
console.log(`datos del asistente: ${mod.default.ramos.length} ramos, ${mod.default.preguntas.length} preguntas → dist/.bot/datos.json`)
