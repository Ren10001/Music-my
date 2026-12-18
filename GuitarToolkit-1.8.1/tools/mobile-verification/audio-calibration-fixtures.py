"""Independently synthesized scale recordings; no copyrighted song is included."""
import argparse, pathlib, wave
import numpy as np

p = argparse.ArgumentParser()
p.add_argument('out')
a = p.parse_args()
out = pathlib.Path(a.out)
out.mkdir(parents=True, exist_ok=True)
rate = 22050
rng = np.random.default_rng(571)

def recording(repeats=1, mix=False, sample_rate=22050):
    intro = .65
    duration = intro + 8*repeats + .3
    t = np.arange(round(duration*sample_rate))/sample_rate
    signal = np.zeros_like(t)
    for i, midi in enumerate([60,62,64,65,67,69,71,72]*repeats):
        local = t-intro-i
        envelope = np.clip(np.minimum(local/.02,(1-local)/.04),0,1)
        freq = 440*2**((midi-69)/12)
        signal += .38*envelope*(np.sin(2*np.pi*freq*t)+.25*np.sin(4*np.pi*freq*t))
    if mix:
        window = ((t>=intro)&(t<intro+8*repeats)).astype(float)
        for midi in [48,52,55]:
            signal += .09*window*np.sin(2*np.pi*440*2**((midi-69)/12)*t)
        signal += .012*window*rng.normal(size=len(t))
    return np.int16(np.clip(signal,-.99,.99)*32767)

for name, data in [('mono.wav',recording()),('mixed.wav',recording(mix=True)),('long.wav',recording(5)),('silence.wav',np.zeros(rate*4,dtype=np.int16))]:
    with wave.open(str(out/name),'wb') as f:
        f.setnchannels(2 if name=='mixed.wav' else 1);f.setsampwidth(2);f.setframerate(rate)
        if name=='mixed.wav': data=np.column_stack((data,np.int16(data*.7)))
        f.writeframes(data.astype('<i2').tobytes())
with wave.open(str(out/'mono48.wav'),'wb') as f:
    f.setnchannels(1);f.setsampwidth(2);f.setframerate(48000);f.writeframes(recording(sample_rate=48000).astype('<i2').tobytes())
(out/'score.txt').write_text("title=合成校准测试\n1=C4\ntime=4/4\ntempo=84\n1/4 ? 3/4 4/4 | 5/4 6/4 7/4 1'/4 |",encoding='utf-8')
(out/'bad.mp4').write_bytes(b'not a media file')
print('Generated mono, accompaniment, long, silent and invalid fixtures.')
