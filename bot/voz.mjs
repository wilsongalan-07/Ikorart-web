// Notas de voz de WhatsApp → texto, en el propio servidor (sin servicios de pago ni enviar el audio a nadie).
//
// Motor: whisper.cpp (licencia MIT) con el modelo «base» en español, que es el más rápido de la familia Whisper.
// Conversión: ffmpeg pasa el audio (OGG/Opus de WhatsApp) a WAV mono de 16 kHz.
// Todo corre en CPU y con pocos hilos para no quitarle recursos al resto del servidor. Un audio corto
// (unos segundos) tarda menos de un segundo en un VPS normal.
//
// Si no está instalado (scripts/voz-vps.sh) o VOZ=0, transcribir() devuelve null y el bot trata la nota
// como antes: la pasa a una persona del equipo.
//
// Variables (en /etc/ikorart/bot.env):
//   VOZ=0            apaga la transcripción
//   VOZ_BIN          binario de whisper.cpp (por defecto /opt/whisper.cpp/build/bin/whisper-cli)
//   VOZ_MODELO       modelo ggml (por defecto /opt/whisper.cpp/models/ggml-base.bin)
//   VOZ_HILOS        hilos de CPU (por defecto 2)
//   VOZ_MAX_S        audios más largos que esto (segundos) no se transcriben (por defecto 90)
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const E = process.env
export const VOZ = {
  activa: E.VOZ !== '0',
  bin: E.VOZ_BIN || '/opt/whisper.cpp/build/bin/whisper-cli',
  modelo: E.VOZ_MODELO || '/opt/whisper.cpp/models/ggml-base.bin',
  hilos: String(Math.max(1, Number(E.VOZ_HILOS || 2))),
  maxS: Number(E.VOZ_MAX_S || 90),
  dir: E.VOZ_DIR || join(tmpdir(), 'ikorart-voz'),
}
const log = (...a) => console.log(new Date().toISOString(), '[voz]', ...a)

// Un solo audio a la vez: en un VPS pequeño, dos transcripciones juntas se estorban y tardan más.
let cola = Promise.resolve()
const enFila = (fn) => { const r = cola.then(fn, fn); cola = r.catch(() => {}); return r }

/** ¿Está lista la transcripción? (binario, modelo y ffmpeg) */
export function listo() {
  return VOZ.activa && existsSync(VOZ.bin) && existsSync(VOZ.modelo)
}

function correr(cmd, args, { timeout }) {
  return new Promise((ok, mal) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    p.stdout.on('data', (d) => { out += d })
    p.stderr.on('data', () => {})
    const t = setTimeout(() => { p.kill('SIGKILL'); mal(new Error('tardó demasiado')) }, timeout)
    p.on('error', (e) => { clearTimeout(t); mal(e) })
    p.on('close', (code) => { clearTimeout(t); code === 0 ? ok(out) : mal(new Error(`código ${code}`)) })
  })
}

// Frases que Whisper inventa cuando el audio es silencio o ruido. Si aparecen solas, no son lo que dijo el cliente.
const ALUCINADAS = /^(gracias por ver|suscr[ií]bete|subt[ií]tulos?|amara\.org|\.{0,3})\.?$/i

/**
 * Transcribe un audio (buffer OGG/Opus, MP3, M4A…) a texto en español.
 * Devuelve el texto, o null si no se pudo (sin instalar, muy largo, en silencio o con error).
 */
export function transcribir(buffer) {
  if (!listo() || !buffer?.length) return Promise.resolve(null)
  return enFila(async () => {
    mkdirSync(VOZ.dir, { recursive: true, mode: 0o700 })
    const base = join(VOZ.dir, randomUUID())
    const entrada = `${base}.audio`, wav = `${base}.wav`
    try {
      writeFileSync(entrada, buffer, { mode: 0o600 })
      // WAV mono 16 kHz, que es lo que lee whisper.cpp
      await correr('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', entrada, '-ac', '1', '-ar', '16000', '-t', String(VOZ.maxS), wav], { timeout: 20000 })
      // -l es: español · -nt: sin marcas de tiempo · -np: sin mensajes del motor · -bs 1 -bo 1: decodificación rápida
      const salida = await correr(VOZ.bin, ['-m', VOZ.modelo, '-f', wav, '-l', 'es', '-t', VOZ.hilos, '-nt', '-np', '-bs', '1', '-bo', '1'], { timeout: 60000 })
      const texto = salida.replace(/\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim()
      if (!texto || ALUCINADAS.test(texto)) return null
      return texto
    } catch (e) {
      log('no se pudo transcribir:', e.message)
      return null
    } finally {
      for (const f of [entrada, wav]) { try { unlinkSync(f) } catch { /* ya no está */ } }
    }
  })
}
