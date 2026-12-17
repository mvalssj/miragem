import json, re, subprocess, sys, os
import numpy as np, soundfile as sf
from kokoro_onnx import Kokoro

L = json.load(open('/w/lines.json'))
k = Kokoro('/m/kokoro-v1.0.onnx', '/m/voices-v1.0.bin')
only = set(sys.argv[1:])

def norm(t):
    t = t.replace('2.0', 'dois ponto zero')
    t = re.sub(r'\bEMP\b', 'é, eme, pê', t)
    t = re.sub(r'\b(segure|apertando|Aperte) E\b', r'\1 é', t)
    t = re.sub(r'\bAperte C\b', 'Aperte cê', t)
    t = re.sub(r'\bQ para\b', 'quê para', t)
    t = t.replace('...', ', ')
    t = t.replace('VOCÊ ME ENTREGOU', 'você me entregou')
    t = re.sub(r'\b[A-ZÁÉÓÃÕÇÊ]{2,}\b', lambda m: m.group(0).capitalize(), t)
    if t.upper() == t: t = t.capitalize()
    return t.strip(' ,')

# voz base, velocidade, cadeia ffmpeg
V = {
    'ECO':     ('pf_dora', 1.0, 'asetrate=24000*1.06,aresample=24000,atempo=0.95,chorus=0.7:0.8:22|31:0.35|0.3:0.3|0.4:1.5|2.1,aecho=0.8:0.6:45:0.18,highpass=f=140'),
    'VOSS':    ('pf_dora', 0.95, 'asetrate=24000*0.89,aresample=24000,atempo=1.12,highpass=f=220,lowpass=f=6500,acompressor=threshold=0.1:ratio=4,aecho=0.8:0.5:30:0.12'),
    'SOL':     ('pm_santa', 0.9, 'asetrate=24000*0.89,aresample=24000,atempo=1.12,aecho=0.8:0.7:90|180:0.25|0.12,lowpass=f=7000'),
    'MARÉ':    ('pm_alex', 0.95, 'flanger=delay=2:depth=4:speed=0.35:regen=20,aecho=0.8:0.7:70|140:0.3|0.18,lowpass=f=5200'),
    'MEMÓRIA': ('pf_dora', 0.88, 'asetrate=24000*0.94,aresample=24000,atempo=1.06,aphaser=type=t:speed=0.4,aecho=0.8:0.8:240|480:0.3|0.15,highpass=f=200,lowpass=f=3800'),
    'GAIA':    ('pf_dora', 0.92, 'asetrate=24000*0.96,aresample=24000,atempo=1.04,bass=g=3,aecho=0.8:0.75:60|120:0.22|0.12,lowpass=f=6000'),
    'RÁDIO':   ('pm_alex', 1.05, 'highpass=f=320,lowpass=f=3000,acrusher=bits=10:mix=0.4,volume=1.4'),
}
os.makedirs('/o/wav', exist_ok=True)
idx = {}
if os.path.exists('/o/index.json'): idx = json.load(open('/o/index.json'))
for h, v in L.items():
    if only and h not in only: continue
    voice, sp, chain = V[v['s']]
    a, sr = k.create(norm(v['x']), voice=voice, speed=sp, lang='pt-br')
    raw = f'/o/wav/{h}.wav'; sf.write(raw, a, sr)
    out = f'/o/{h}.ogg'
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', raw, '-af',
                    chain + ',apad=pad_dur=0.25,loudnorm=I=-18:TP=-1.5,aresample=48000',
                    '-ac', '1', '-c:a', 'libopus', '-b:a', '40k', out], check=True)
    d = float(subprocess.check_output(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', out]))
    idx[h] = round(d, 2)
    print(h, v['s'], idx[h], norm(v['x']), flush=True)
json.dump(idx, open('/o/index.json', 'w'), sort_keys=True)
