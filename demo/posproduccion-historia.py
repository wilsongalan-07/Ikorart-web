"""Uso: python3 demo/posproduccion-historia.py   (lee demo/run-h.json y demo/raw-historia.mp4)
Montaje del video «la historia de un pedido»: ajusta el ritmo de cada escena, hace los zooms suaves,
funde los cambios de página, sintetiza la música (lo-fi muy suave) y los sonidos (teclas mecánicas «cremosas»,
toques, mensajes) y entrega demo/ikorart-historia.mp4 (1080x1920, 30 fps)."""
import json, math, os, subprocess, sys, wave
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__)) + '/'
d = json.load(open(HERE + 'run-h.json'))
SRC_W, SRC_H = 1080, 1920
FPS = 30
K = 2  # px de video por px CSS

# duración final de cada escena (s)
TARGET = {
    'hola': 3.2, 'bienvenida': 4.6, 'portada': 3.4, 'flor': 7.2, 'casa': 3.0,
    'catalogo': 5.0, 'granate': 2.8, 'ficha': 4.2, 'preguntas': 3.8,
    'pagos': 4.4, 'calc': 3.4, 'form': 4.4, 'tarjeta': 4.4, 'entrega': 4.4, 'total': 4.2,
    'wa-pedido': 4.0, 'orden': 5.0, 'agente': 3.8, 'camino': 5.4, 'llego': 3.8, 'resena-wa': 4.8,
    'resenas': 4.4, 'resena-texto': 6.4, 'vuelta': 5.6, 'palabra': 99, 'fin': 4.3,
}

# versión corta para Reels (python3 demo/posproduccion-historia.py --60): mismas tomas, más ritmo;
# una escena con 0 se salta (el salto se funde)
CORTO = '--60' in sys.argv
if CORTO:
    TARGET = {
        'hola': 2.2, 'bienvenida': 3.0, 'portada': 2.0, 'flor': 4.0, 'casa': 0,
        'catalogo': 2.6, 'granate': 1.8, 'ficha': 2.2, 'preguntas': 0,
        'pagos': 2.4, 'calc': 0, 'form': 2.0, 'tarjeta': 2.6, 'entrega': 2.2, 'total': 2.4,
        'wa-pedido': 2.0, 'orden': 2.8, 'agente': 2.0, 'camino': 2.6, 'llego': 1.8, 'resena-wa': 2.6,
        'resenas': 1.8, 'resena-texto': 2.8, 'vuelta': 2.0, 'palabra': 6.0, 'fin': 3.0,
    }
SUF = '-60' if CORTO else ''

# ------------------------------------------------------------------ mapa de tiempos
marks = d['marks']
segs = []
saltos = []
fin = 0.0
for i, (name, t) in enumerate(marks[:-1]):
    e = marks[i + 1][1]
    # si la escena siguiente se salta, esta termina en su último cambio de página (que no asome la otra)
    if i + 2 < len(marks) and TARGET.get(marks[i + 1][0], 1) <= 0:
        pasos = [te for typ, te, _ in d['events'] if typ == 'pasa' and t < te < e]
        if pasos: e = pasos[-1] + 0.15
    act = e - t
    tg = min(TARGET.get(name, act), act)
    if tg <= 0:
        saltos.append(fin)   # escena fuera: aquí se juntan dos tomas
        continue
    segs.append((t, e, fin, act / tg, name))
    fin += tg
TOTAL = fin

def to_final(t):
    for s, e, f0, k, _ in segs:
        if s <= t < e:
            return f0 + (t - s) / k
    return None

events = [(typ, to_final(t), data) for typ, t, data in d['events']]
events = [e for e in events if e[1] is not None]
print('duración final', round(TOTAL, 1), 's')

# ------------------------------------------------------------------ 1. ritmo por escena
inter = HERE + f'inter-h{SUF}.mp4'
if '--sin-ritmo' not in sys.argv:
    lst = []
    for i, (s, e, f0, k, name) in enumerate(segs):
        seg = HERE + f'seg-h{i:02d}.mp4'
        n_frames = int(round(((e - s) / k + f0) * FPS)) - int(round(f0 * FPS))
        subprocess.run(['ffmpeg', '-y', '-v', 'error', '-threads', '2', '-ss', f'{s:.3f}', '-t', f'{e - s:.3f}', '-i', d['file'],
                        '-vf', f'setpts=(PTS-STARTPTS)/{k:.4f},fps={FPS}', '-frames:v', str(n_frames),
                        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '12', '-pix_fmt', 'yuv420p', '-threads', '2', seg], check=True)
        lst.append(f"file '{seg}'")
    open(HERE + 'segs-h.txt', 'w').write('\n'.join(lst))
    subprocess.run(['ffmpeg', '-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', HERE + 'segs-h.txt', '-c', 'copy', inter], check=True)
    for i in range(len(segs)):
        os.remove(HERE + f'seg-h{i:02d}.mp4')
print('ritmo listo')

# ------------------------------------------------------------------ 2. audio
SR = 48000
N = int(math.ceil((TOTAL + 0.6) * SR))
mix = np.zeros((N, 2), np.float32)
rng = np.random.default_rng(11)

def tt(dur): return np.arange(int(dur * SR)) / SR

def place(sig, t, gain=1.0, pan=0.0, buf=None):
    buf = mix if buf is None else buf
    i = int(max(0, t) * SR)
    if i >= N: return
    sig = sig[: N - i] * gain
    l, r = math.cos((pan + 1) * math.pi / 4), math.sin((pan + 1) * math.pi / 4)
    buf[i:i + len(sig), 0] += sig * l * 1.41
    buf[i:i + len(sig), 1] += sig * r * 1.41

def lp(x, fc):
    """paso bajo de un polo (vectorizado con lfilter casero vía cumsum no sirve: bucle simple en float64)"""
    a = 1 - math.exp(-2 * math.pi * fc / SR)
    y = np.empty_like(x); acc = 0.0
    for i in range(len(x)):
        acc += a * (x[i] - acc); y[i] = acc
    return y

def hp(x, fc): return x - lp(x, fc)

# tecla mecánica «cremosa» (thock): cuerpo grave y redondo, clic apagado, poca cola
def key_bank(n=14):
    out = []
    for j in range(n):
        t = tt(0.11)
        f0 = rng.uniform(150, 210)
        body = np.sin(2 * np.pi * f0 * t * (1 + 0.6 * np.exp(-t / 0.01))) * np.exp(-t / 0.028)
        knock = np.sin(2 * np.pi * rng.uniform(520, 700) * t) * np.exp(-t / 0.012) * 0.45
        n_ = rng.standard_normal(len(t))
        click = lp(n_, rng.uniform(2200, 3000)) * np.exp(-t / 0.004) * 1.6
        up = np.zeros(len(t))
        u0 = int(rng.uniform(0.045, 0.06) * SR)
        tu = t[: len(t) - u0]
        up[u0:] = (lp(rng.standard_normal(len(tu)), 1800) * np.exp(-tu / 0.003) * 0.5 + np.sin(2 * np.pi * f0 * 1.3 * tu) * np.exp(-tu / 0.015) * 0.25)
        s = body * 0.9 + knock + click + up
        s *= np.minimum(1, t / 0.0006)
        out.append((s / np.max(np.abs(s)) * 0.8).astype(np.float32))
    return out
KEYS = key_bank()

def tap():
    t = tt(0.07)
    s = np.sin(2 * np.pi * 240 * t) * np.exp(-t / 0.014) + lp(rng.standard_normal(len(t)), 1500) * np.exp(-t / 0.004) * 0.9
    return (s * 0.7).astype(np.float32)

def whoosh(dur=0.7):
    t = tt(dur)
    n_ = rng.standard_normal(len(t))
    s = lp(n_, 900) - lp(n_, 140)
    env = np.sin(np.pi * t / dur) ** 2
    return (s * env * 2.2).astype(np.float32)

def bell(freq, dur=1.6, bright=1.0):
    t = tt(dur)
    s = sum(a * np.sin(2 * np.pi * freq * m * t) * np.exp(-t / (dur * dd))
            for m, a, dd in [(1, 1, .38), (2.0, .3 * bright, .2), (3.01, .12 * bright, .1), (4.16, .05 * bright, .06)])
    s *= np.minimum(1, t / 0.005)
    return (s * 0.5).astype(np.float32)

def two(f1, f2, gap=0.085, dur=1.0, bright=0.8):
    a, b = bell(f1, dur, bright), bell(f2, dur, bright)
    o = np.zeros(len(a) + int(gap * SR), np.float32)
    o[:len(a)] += a; o[int(gap * SR):] += b * 0.85
    return o

def send():   # el «fiuu» suave de un mensaje que sale
    t = tt(0.22)
    f = 380 + 900 * (t / 0.22) ** 1.5
    s = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.sin(np.pi * t / 0.22) ** 2
    return (s * 0.45).astype(np.float32)

def magic(dur=2.6):  # brillo que sube: arpegio de campanitas
    o = np.zeros(int((dur + 1.6) * SR), np.float32)
    notes = [72, 76, 79, 83, 84, 88, 91, 95]
    for j, n in enumerate(notes):
        tj = j * dur / len(notes) * 0.9
        b = bell(440 * 2 ** ((n - 69) / 12), 1.4, 0.5) * (0.5 + 0.5 * j / len(notes))
        i = int(tj * SR); o[i:i + len(b)] += b[: len(o) - i]
    t = np.arange(len(o)) / SR
    air = hp(rng.standard_normal(len(o)), 4000) * np.clip(t / dur, 0, 1) ** 2 * np.exp(-np.maximum(0, t - dur) / 0.4) * 0.06
    return (o * 0.6 + air).astype(np.float32)

def bloom():  # la flor recibe la palabra: acorde suave
    o = np.zeros(int(3.2 * SR), np.float32)
    for n, g in [(60, 1), (67, .8), (71, .6), (76, .5)]:
        b = bell(440 * 2 ** ((n - 69) / 12), 3.0, 0.4) * g
        o[:len(b)] += b
    return o * 0.55

ultima_tecla = [-1.0]
for typ, t, data in events:
    if typ == 'key':
        if t - ultima_tecla[0] < 0.075: continue   # a mucha velocidad, no todas las teclas suenan
        ultima_tecla[0] = t
        place(KEYS[rng.integers(len(KEYS))], t, rng.uniform(0.42, 0.52), rng.uniform(-0.15, 0.15))
    elif typ == 'click': place(tap(), t, 0.5, 0.05)
    elif typ == 'whoosh': place(whoosh(0.8), t - 0.05, 0.16)
    elif typ == 'pasa': place(whoosh(0.55), t - 0.25, 0.2)
    elif typ == 'manda': place(send(), t, 0.32)
    elif typ == 'llega': place(two(1046.5, 1318.5, dur=0.9), t, 0.16, -0.1)
    elif typ == 'chime': place(two(1318.5, 1975.5, dur=1.4, bright=1), t + 0.1, 0.16)
    elif typ == 'magia': place(magic(4.0), t, 0.32)
    elif typ == 'llega-flor': place(bloom(), t - 0.65, 0.3)
    elif typ == 'fin': place(two(784, 1174.7, gap=0.16, dur=2.4, bright=0.6), t + 0.2, 0.22)

# ---- música: lo-fi muy suave, 76 bpm (Fmaj9 – Em7 – Dm9 – Cmaj7/G), piano eléctrico con trémolo, bajo redondo, escobillas
def hz(n): return 440 * 2 ** ((n - 69) / 12)
BPM = 76; BEAT = 60 / BPM; BAR = BEAT * 4
CH = [[53, 60, 64, 67, 69], [52, 59, 62, 67, 71], [50, 57, 60, 64, 65], [48, 55, 59, 64, 67]]
music = np.zeros((N, 2), np.float32)

def ep(freq, dur):  # piano eléctrico: seno + campana leve, ataque suave
    t = tt(dur)
    s = (np.sin(2 * np.pi * freq * t) + 0.22 * np.sin(2 * np.pi * freq * 2 * t) * np.exp(-t / 0.35)
         + 0.07 * np.sin(2 * np.pi * freq * 3.98 * t) * np.exp(-t / 0.08))
    env = np.minimum(1, t / 0.012) * np.exp(-t / 1.9)
    return (s * env).astype(np.float32)

nbars = int(TOTAL / BAR) + 2
for bi in range(nbars):
    ch = CH[bi % 4]; t0 = bi * BAR
    if t0 >= TOTAL + 0.5: break
    # acorde en el 1 y un eco en el «y» del 2 (rasgueo lento, nota a nota)
    for hit, gain in [(0, 1.0), (BEAT * 2.5, 0.55)]:
        for j, n in enumerate(ch[1:]):
            s = ep(hz(n), BAR * 0.95)
            place(s, t0 + hit + j * 0.018, 0.05 * gain, (j - 1.5) * 0.25, music)
    # bajo: raíz en el 1, quinta en el 3
    for hit, n in [(0, ch[0] - 12), (BEAT * 2, ch[0] - 5)]:
        tb = tt(BEAT * 1.8)
        s = np.sin(2 * np.pi * hz(n) * tb) * np.minimum(1, tb / 0.02) * np.exp(-tb / 0.9)
        place(s.astype(np.float32), t0 + hit, 0.12, 0, music)
    # escobillas muy bajitas en 2 y 4, y un roce en cada corchea
    for b in range(8):
        tb = tt(0.12)
        nz = hp(rng.standard_normal(len(tb)), 5000) * np.exp(-tb / (0.05 if b % 4 == 2 else 0.018))
        place(nz.astype(np.float32), t0 + b * BEAT / 2 + rng.uniform(0, 0.012), 0.03 if b % 4 == 2 else 0.012, 0.2, music)
# trémolo leve y suavizado
tN = np.arange(N) / SR
trem = 1 - 0.12 * (0.5 + 0.5 * np.sin(2 * np.pi * 4.2 * tN))
music *= trem[:, None]
# vinilo apenas perceptible
vin = lp(rng.standard_normal(N), 3000) * 0.004
music[:, 0] += vin; music[:, 1] += vin
fade = np.clip(tN / 2.0, 0, 1) * np.clip((TOTAL - tN) / 3.0, 0, 1)
music *= fade[:, None]
mix += music

peak = np.max(np.abs(mix)) or 1
mix = np.tanh(mix / peak * 1.05) * 0.9
with wave.open(HERE + f'audio-h{SUF}.wav', 'wb') as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes((mix * 32767).astype('<i2').tobytes())
print('audio listo')

# ------------------------------------------------------------------ 3. zooms, fundidos y salida
zk = sorted((t, data['x'] * K, data['y'] * K, min(data['s'], 1.7)) for typ, t, data in events if typ == 'zoom')
cortes = sorted(t for typ, t, _ in events if typ == 'pasa')

def target_at(t):
    cur = (SRC_W / 2, SRC_H / 2, 1.0)
    for tz, x, y, s in zk:
        if tz - 0.12 <= t: cur = (x, y, s)
        else: break
    return cur

# el cambio de página ocurre poco después del evento 'pasa': se busca el salto real de imagen
dec = subprocess.Popen(['ffmpeg', '-v', 'error', '-i', inter, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], stdout=subprocess.PIPE)
out = HERE + f'ikorart-historia{SUF}.mp4'
enc = subprocess.Popen(['ffmpeg', '-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{SRC_W}x{SRC_H}',
                        '-r', str(FPS), '-i', '-', '-i', HERE + f'audio-h{SUF}.wav',
                        '-vf', f"fade=t=in:st=0:d=0.4,fade=t=out:st={TOTAL - 0.7:.2f}:d=0.7",
                        '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-pix_fmt', 'yuv420p', '-profile:v', 'high',
                        '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', out], stdin=subprocess.PIPE)
fsize = SRC_W * SRC_H * 3
cx, cy, cs = SRC_W / 2, SRC_H / 2, 1.0
dt = 1 / FPS
alpha = 1 - math.exp(-dt / 0.24)
prev = None        # último fotograma entregado
fundir = None      # (fotograma viejo, inicio)
FUNDIDO = 0.32
i = 0
while True:
    buf = dec.stdout.read(fsize)
    if len(buf) < fsize: break
    t = i * dt
    a0 = np.frombuffer(buf, np.uint8).reshape(SRC_H, SRC_W, 3)
    # salto de página: la imagen cambia de golpe cerca de un evento 'pasa'
    if prev is not None and fundir is None and any(abs(t - j) < dt / 2 for j in saltos):
        fundir = (prev_out, t)
    elif prev is not None and fundir is None and any(c - 0.1 <= t <= c + 1.2 for c in cortes):
        diff = np.abs(a0[::16, ::16].astype(np.int16) - prev[::16, ::16].astype(np.int16)).mean()
        if diff > 28:
            fundir = (prev_out, t)
    tx, ty, ts = target_at(t)
    cs += (ts - cs) * alpha; cx += (tx - cx) * alpha; cy += (ty - cy) * alpha
    s = max(1.0, cs)
    w, h = SRC_W / s, SRC_H / s
    x0 = min(max(cx - w / 2, 0), SRC_W - w)
    y0 = min(max(cy - h / 2, 0), SRC_H - h)
    img = Image.fromarray(a0)
    frame = img if s <= 1.0005 else img.resize((SRC_W, SRC_H), Image.BICUBIC, box=(x0, y0, x0 + w, y0 + h))
    out_a = np.asarray(frame)
    if fundir is not None:
        k = (t - fundir[1]) / FUNDIDO
        if k >= 1: fundir = None
        else:
            k = k * k * (3 - 2 * k)
            out_a = (fundir[0].astype(np.float32) * (1 - k) + out_a.astype(np.float32) * k).astype(np.uint8)
            frame = Image.fromarray(out_a)
    if fundir is None: prev_out = out_a
    prev = a0
    enc.stdin.write(frame.tobytes())
    i += 1
enc.stdin.close(); enc.wait(); dec.wait()
print('fotogramas', i, '→', out)

# volumen estándar para redes (-14 LUFS), sin tocar la imagen
final = HERE + f'ikorart-historia{SUF}-final.mp4'
subprocess.run(['ffmpeg', '-y', '-v', 'error', '-i', out, '-c:v', 'copy', '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11',
                '-ar', '48000', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', final], check=True)
print('listo →', final)
