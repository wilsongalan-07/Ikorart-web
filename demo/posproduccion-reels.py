"""Uso: python3 demo/posproduccion-reels.py  (lee run-v.json y raw-vertical.mp4; luego loudnorm a -14 LUFS).
Post-production for the Ikorart social video: retime scenes, add punch-in zooms, synthesise SFX + music, mux."""
import json, math, subprocess, wave, sys
import numpy as np
from PIL import Image

HERE = __import__('os').path.dirname(__import__('os').path.abspath(__file__)) + '/'
d = json.load(open(HERE + 'run-v.json'))
SRC_W, SRC_H = 1080, 1920
OUT_W, OUT_H = 1080, 1920
FPS = 30
K = 2

TARGET = {'intro': 4.8, 'cursor': 4.3, 'plant': 6.5, 'cta': 4, 'scroll1': 6.5, 'scroll2': 7,
          'arreglos': 7, 'pagos': 6, 'copy': 2.9, 'banco': 5.5, 'form': 7, 'enviar': 8, 'fin': 4.4}

# ------------------------------------------------------------------ retime map
marks = d['marks']
segs = []  # (raw_start, raw_end, final_start, factor)
fin = 0.0
for i, (name, t) in enumerate(marks[:-1]):
    s = t
    e = marks[i + 1][1]
    act = e - s
    tg = min(TARGET[name], act)
    segs.append((s, e, fin, act / tg))
    fin += tg
TOTAL = fin

def to_final(t):
    for s, e, f0, k in segs:
        if s <= t < e:
            return f0 + (t - s) / k
    return None

events = [(typ, to_final(t), data) for typ, t, data in d['events']]
events = [e for e in events if e[1] is not None]

# ------------------------------------------------------------- step 1: retime
inter = HERE + 'inter.mp4'
parts, labels = [], []
for i, (s, e, f0, k) in enumerate(segs):
    parts.append(f"[0:v]trim=start={s:.3f}:end={e:.3f},setpts=(PTS-STARTPTS)/{k:.4f}[v{i}]")
    labels.append(f"[v{i}]")
fc = ';'.join(parts) + f";{''.join(labels)}concat=n={len(labels)}:v=1:a=0,fps={FPS}[out]"
if '--skip-retime' not in sys.argv:
    # one scene at a time: decoding 1440p thirteen times in parallel exhausts memory
    lst = []
    for i, (s, e, f0, k) in enumerate(segs):
        seg = HERE + f'seg{i:02d}.mp4'
        n_frames = int(round(((e - s) / k + f0) * FPS)) - int(round(f0 * FPS))
        subprocess.run(['ffmpeg', '-y', '-v', 'error', '-threads', '2', '-ss', f'{s:.3f}', '-t', f'{e - s:.3f}', '-i', d['file'],
                        '-vf', f'setpts=(PTS-STARTPTS)/{k:.4f},fps={FPS}', '-frames:v', str(n_frames),
                        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '12', '-pix_fmt', 'yuv420p', '-threads', '2', seg], check=True)
        lst.append(f"file '{seg}'")
    open(HERE + 'segs.txt', 'w').write('\n'.join(lst))
    subprocess.run(['ffmpeg', '-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', HERE + 'segs.txt', '-c', 'copy', inter], check=True)
print('retimed', round(TOTAL, 2), 's')

# ------------------------------------------------------------- step 2: audio
SR = 48000
N = int(math.ceil((TOTAL + 0.5) * SR))
mix = np.zeros((N, 2), np.float32)
rng = np.random.default_rng(7)

def place(sig, t, gain=1.0, pan=0.0):
    i = int(t * SR)
    if i >= N: return
    sig = sig[: N - i] * gain
    l, r = math.cos((pan + 1) * math.pi / 4), math.sin((pan + 1) * math.pi / 4)
    mix[i:i + len(sig), 0] += sig * l * 1.41
    mix[i:i + len(sig), 1] += sig * r * 1.41

def tt(dur): return np.arange(int(dur * SR)) / SR

def onepole(x, a):  # simple low-pass, a in (0,1); a may be an array
    y = np.empty_like(x); acc = 0.0
    a = np.broadcast_to(a, x.shape)
    for i in range(len(x)):
        acc += a[i] * (x[i] - acc); y[i] = acc
    return y

def click():
    t = tt(0.06)
    body = np.sin(2 * np.pi * 1850 * t) * np.exp(-t / 0.007)
    tick = rng.standard_normal(len(t)) * np.exp(-t / 0.0025)
    thump = np.sin(2 * np.pi * 180 * t) * np.exp(-t / 0.018)
    return (0.55 * body + 0.35 * tick + 0.5 * thump).astype(np.float32)

def key():
    t = tt(0.04)
    f = rng.uniform(2600, 3600)
    s = np.sin(2 * np.pi * f * t) * np.exp(-t / 0.004) + rng.standard_normal(len(t)) * np.exp(-t / 0.0018) * 0.6
    return (s * 0.6).astype(np.float32)

def whoosh(dur=0.8):
    t = tt(dur)
    n = rng.standard_normal(len(t)).astype(np.float32)
    sweep = 0.02 + 0.25 * np.sin(np.pi * t / dur) ** 2     # filter opens then closes
    s = onepole(n, sweep) - onepole(n, sweep * 0.15)
    env = np.sin(np.pi * t / dur) ** 1.6
    return (s * env * 1.6).astype(np.float32)

def bell(freq, dur=1.6):
    t = tt(dur)
    s = sum(a * np.sin(2 * np.pi * freq * m * t) * np.exp(-t / (dur * dd))
            for m, a, dd in [(1, 1, .35), (2.01, .45, .2), (3.02, .2, .12), (4.2, .1, .07)])
    s *= np.minimum(1, t / 0.004)
    return (s * 0.5).astype(np.float32)

def chime():
    a = bell(1318.5); b = bell(1975.5)
    out = np.zeros(len(a) + int(0.09 * SR), np.float32)
    out[:len(a)] += a; out[int(0.09 * SR):] += b * 0.8
    return out

def pop():
    t = tt(0.16)
    f = 520 * np.exp(-t / 0.08) + 260
    return (np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.05) * 0.7).astype(np.float32)

for typ, t, data in events:
    if typ == 'click': place(click(), t, 0.55, 0.1)
    elif typ == 'key': place(key(), t, 0.22, rng.uniform(-0.2, 0.2))
    elif typ == 'whoosh': place(whoosh(), t - 0.05, 0.32)
    elif typ == 'card': place(whoosh(0.6), t - 0.1, 0.22); place(pop(), t + 0.15, 0.3)
    elif typ == 'uncard': place(whoosh(0.45), t, 0.16)
    elif typ == 'chime': place(chime(), t + 0.12, 0.28)
place(chime(), TOTAL - 4.2, 0.22)   # end card

# music bed: slow romantic progression (Fmaj7 – Am7 – Dm9 – Bbmaj7), soft pads + plucked arpeggio
def hz(n): return 440 * 2 ** ((n - 69) / 12)
CHORDS = [[53, 57, 60, 64, 69], [57, 60, 64, 67, 72], [50, 57, 60, 64, 65], [46, 53, 57, 62, 69]]
BAR = 4.0
music = np.zeros(N, np.float32)
tN = np.arange(N) / SR
for bi in range(int(TOTAL / BAR) + 2):
    ch = CHORDS[bi % 4]; t0 = bi * BAR
    i0 = int(t0 * SR); seg = int((BAR + 1.5) * SR)
    if i0 >= N: break
    t = np.arange(min(seg, N - i0)) / SR
    env = np.minimum(1, t / 1.2) * np.where(t < BAR, 1, np.maximum(0, 1 - (t - BAR) / 1.5))
    pad = np.zeros(len(t), np.float32)
    for n in ch:
        for det in (-0.12, 0.12):
            f = hz(n) * 2 ** (det / 12)
            pad += np.sin(2 * np.pi * f * t) + 0.18 * np.sin(4 * np.pi * f * t)
    music[i0:i0 + len(t)] += pad * env * 0.035
    # arpeggio, eighth notes at 120 bpm
    arp = ch[1:] + [ch[2] + 12, ch[3] + 12, ch[1] + 12]
    for j in range(8):
        n = arp[(j * 3) % len(arp)] + 12
        tj = t0 + j * 0.5
        a = int(tj * SR)
        if a >= N: break
        tp = tt(1.4)[: N - a]
        s = np.sin(2 * np.pi * hz(n) * tp) * np.exp(-tp / 0.45) + 0.3 * np.sin(4 * np.pi * hz(n) * tp) * np.exp(-tp / 0.2)
        s *= np.minimum(1, tp / 0.006)
        music[a:a + len(tp)] += s.astype(np.float32) * 0.05
# bass on the root
for bi in range(int(TOTAL / BAR) + 1):
    a = int(bi * BAR * SR)
    if a >= N: break
    tp = tt(BAR)[: N - a]
    f = hz(CHORDS[bi % 4][0] - 12)
    music[a:a + len(tp)] += (np.sin(2 * np.pi * f * tp) * np.exp(-tp / 1.6) * np.minimum(1, tp / 0.02) * 0.09).astype(np.float32)
fade = np.clip(tN / 1.5, 0, 1) * np.clip((TOTAL - tN) / 2.5, 0, 1)
music *= fade
# gentle stereo width: slight delay on the right channel
dly = int(0.012 * SR)
mix[:, 0] += music
mix[dly:, 1] += music[:-dly]

peak = np.max(np.abs(mix)) or 1
mix = np.tanh(mix / peak * 1.1) * 0.89
pcm = (mix * 32767).astype('<i2')
with wave.open(HERE + 'audio.wav', 'wb') as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes(pcm.tobytes())
print('audio done')

# ------------------------------------------------------------- step 3: zooms
zk = [(t, (190 if data['s'] == 1.45 else data['x']) * K, data['y'] * K, min(data['s'], 1.8)) for typ, t, data in events if typ == 'zoom']
zk.sort()

def target_at(t):
    cur = (SRC_W / 2, SRC_H / 2, 1.0)
    for tz, x, y, s in zk:
        if tz - 0.15 <= t: cur = (x, y, s)   # start moving a hair before the action
        else: break
    return cur


from PIL import ImageDraw, ImageFont
FONTS = HERE + '../node_modules/@fontsource/'
F_SERIF = ImageFont.truetype(FONTS + 'instrument-serif/files/instrument-serif-latin-400-normal.woff', 52)
F_MONO = ImageFont.truetype(FONTS + 'ibm-plex-mono/files/ibm-plex-mono-latin-500-normal.woff', 18)
CREAM, ROSA = (248, 230, 210), (242, 179, 194)

def tracked(draw, xy, text, font, fill, track):
    x, y = xy
    for ch in text:
        draw.text((x, y), ch, font=font, fill=fill)
        x += draw.textlength(ch, font=font) + track

def tracked_len(draw, text, font, track):
    return sum(draw.textlength(ch, font=font) for ch in text) + track * (len(text) - 1)

def wrap(draw, text, font, maxw):
    lines, cur = [], ''
    for w in text.split():
        nxt = (cur + ' ' + w).strip()
        if draw.textlength(nxt, font=font) <= maxw or not cur: cur = nxt
        else: lines.append(cur); cur = w
    return lines + [cur]

def caption_img(k, t):
    probe = ImageDraw.Draw(Image.new('RGBA', (8, 8)))
    k = (k or '').upper()
    lines = wrap(probe, t, F_SERIF, 820)
    tw = max(probe.textlength(l, font=F_SERIF) for l in lines)
    kw = tracked_len(probe, k, F_MONO, 3.6) if k else 0
    LH = 58
    w = int(max(tw, kw) + 96); h = int(44 + (36 if k else 0) + LH * len(lines))
    rad = min(h / 2, 46)
    img = Image.new('RGBA', (w + 40, h + 40), (0, 0, 0, 0))
    g = ImageDraw.Draw(img)
    for i in range(14, 0, -2):
        g.rounded_rectangle((20 - i / 2, 26 - i / 2, 20 + w + i / 2, 26 + h + i / 2), radius=rad + i, fill=(10, 0, 4, 9))
    g.rounded_rectangle((20, 20, 20 + w, 20 + h), radius=rad, fill=(31, 0, 12, 228), outline=(248, 230, 210, 80), width=2)
    y = 20 + 24
    if k:
        tracked(g, (20 + (w - kw) / 2, y), k, F_MONO, ROSA, 3.6); y += 36
    for l in lines:
        lw = g.textlength(l, font=F_SERIF)
        g.text((20 + (w - lw) / 2, y - 8), l, font=F_SERIF, fill=CREAM); y += LH
    return img

caps = []   # (start, end, image)
cap_ev = [(t, data) for typ, t, data in events if typ == 'cap']
for i, (t, data) in enumerate(cap_ev):
    end = cap_ev[i + 1][0] if i + 1 < len(cap_ev) else TOTAL
    if data.get('t'):
        img = caption_img(data.get('k'), data['t']); img.top = 'dedicatoria' in (data.get('k') or '').lower()
        caps.append((t + 0.15, end, img))

def caption_at(t):
    for s, e, img in caps:
        if s <= t < e + 0.3:
            a = min(1, (t - s) / 0.3) * (1 if t < e else max(0, 1 - (t - e) / 0.3))
            rise = (1 - min(1, (t - s) / 0.35)) ** 2 * 18
            return img, a, rise
    return None, 0, 0

dec = subprocess.Popen(['ffmpeg', '-v', 'error', '-i', inter, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], stdout=subprocess.PIPE)
enc = subprocess.Popen(['ffmpeg', '-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{OUT_W}x{OUT_H}',
                        '-r', str(FPS), '-i', '-', '-i', HERE + 'audio.wav',
                        '-vf', f"fade=t=in:st=0:d=0.5,fade=t=out:st={TOTAL - 0.8:.2f}:d=0.8",
                        '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-pix_fmt', 'yuv420p',
                        '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart',
                        HERE + 'ikorart-reels-raw.mp4'], stdin=subprocess.PIPE)
fsize = SRC_W * SRC_H * 3
cx, cy, cs = SRC_W / 2, SRC_H / 2, 1.0
dt = 1 / FPS
alpha = 1 - math.exp(-dt / 0.22)          # smooth ease-out toward each new zoom target
i = 0
while True:
    buf = dec.stdout.read(fsize)
    if len(buf) < fsize: break
    t = i * dt
    tx, ty, ts = target_at(t)
    cs += (ts - cs) * alpha
    cx += (tx - cx) * alpha
    cy += (ty - cy) * alpha
    s = max(1.0, cs * (1 + 0.014 * (0.5 + 0.5 * math.sin(t * 0.6))))  # slow breath; never below 1x
    w, h = SRC_W / s, SRC_H / s
    x0 = min(max(cx - w / 2, 0), SRC_W - w)
    over = (SRC_H - h) * 0.45                     # 0 at 1x, grows with the zoom
    y0 = min(max(cy - h * 0.42, 0), SRC_H - h + over)
    img = Image.frombuffer('RGB', (SRC_W, SRC_H), buf, 'raw', 'RGB', 0, 1)
    if y0 + h <= SRC_H:
        frame = img.resize((OUT_W, OUT_H), Image.BICUBIC, box=(x0, y0, x0 + w, y0 + h))
    else:
        a0 = np.asarray(img)
        ytop = int(y0)
        pad = int(math.ceil(y0 + h - SRC_H)) + 2
        col = a0[-6:].reshape(-1, 3).mean(axis=0)
        fade = np.linspace(1, 0.85, pad)[:, None, None]
        fill = np.broadcast_to(col[None, None, :] * fade, (pad, a0.shape[1], 3)).astype(np.uint8)
        blend = 40
        tail = a0[ytop:].copy()
        if tail.shape[0] > blend:
            w8 = np.linspace(0, 1, blend)[:, None, None]
            tail[-blend:] = (tail[-blend:] * (1 - w8) + col * w8).astype(np.uint8)
        ext = np.concatenate([tail, fill], axis=0)
        frame = Image.fromarray(ext).resize((OUT_W, OUT_H), Image.BICUBIC, box=(x0, y0 - ytop, x0 + w, y0 - ytop + h))
    cimg, ca, rise = caption_at(t)
    if cimg is not None and ca > 0.01:
        frame = frame.convert('RGBA')
        ov = cimg if ca >= 0.999 else Image.fromarray((np.asarray(cimg) * np.array([1, 1, 1, ca])).astype(np.uint8))
        frame.alpha_composite(ov, (int((OUT_W - cimg.width) / 2), int((250 if getattr(cimg, 'top', False) else OUT_H - 430 - cimg.height) + rise)))
        frame = frame.convert('RGB')
    enc.stdin.write(frame.tobytes())
    i += 1
enc.stdin.close(); enc.wait(); dec.wait()
print('frames', i, 'video done')
