// 効果音のうち、機体の声・旋律・警告の合成。make-sounds.mjs が mp3 を作る時にだけ使う。どんな音かの説明は ../sfx.json にある。
// 1つの音は (ctx, out) => void
const buffers = new WeakMap();
function noise(ctx) {
  let b = buffers.get(ctx);
  if (!b) { b = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate); const d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; buffers.set(ctx, b); }
  return b;
}
const fade = (c, o, at, len, vol) => { const g = c.createGain(); g.gain.setValueAtTime(vol, at); g.gain.exponentialRampToValueAtTime(0.0008, at + len); g.connect(o); return g; };
// 音程のある音。from → to（Hz）へ、len 秒で動く
function tone(c, o, type, from, to, len, vol, wait = 0) { const at = c.currentTime + wait, s = c.createOscillator(); s.type = type; s.frequency.setValueAtTime(from, at); s.frequency.exponentialRampToValueAtTime(Math.max(20, to), at + len); s.connect(fade(c, o, at, len, vol)); s.start(at); s.stop(at + len); }
// 雑音。フィルターを from → to（Hz）へ動かす
function hiss(c, o, kind, from, to, len, vol, wait = 0, q = 0.8) { const at = c.currentTime + wait, s = c.createBufferSource(), f = c.createBiquadFilter(); s.buffer = noise(c); s.loop = true; f.type = kind; f.Q.value = q; f.frequency.setValueAtTime(from, at); f.frequency.exponentialRampToValueAtTime(Math.max(30, to), at + len); s.connect(f).connect(fade(c, o, at, len, vol)); s.start(at, Math.random()); s.stop(at + len); }
// 金属の鳴り。倍音をずらして重ねる
const metal = (c, o, base, len, vol, wait = 0) => [1, 1.47, 2.09, 2.76].forEach((k, i) => tone(c, o, "triangle", base * k, base * k * 0.985, len / (1 + i * 0.35), vol / (1 + i * 0.6), wait));
const drum = (c, o, vol = 1, wait = 0, pitch = 120) => { tone(c, o, "sine", pitch, pitch * 0.36, 0.28, vol, wait); hiss(c, o, "lowpass", 1200, 180, 0.09, vol * 0.45, wait); };
const notes = (c, o, list, step, vol, { len = 0.22, last = len, type = "triangle" } = {}) => list.forEach((f, i) => { const l = i === list.length - 1 ? last : len; tone(c, o, type, f, f, l, vol, i * step); tone(c, o, "square", f / 2, f / 2, l * 0.85, vol * 0.28, i * step); });

// 機体の声。低さ・速さ・ざらつきで、動物らしさを分ける
const CALL = {
  gorilla: (c, o, k) => { tone(c, o, "sawtooth", 150, 62 / k, 0.34 * k, 0.5); tone(c, o, "square", 96, 48 / k, 0.38 * k, 0.28); hiss(c, o, "bandpass", 480, 220, 0.3 * k, 0.4, 0, 2); },
  cheetah: (c, o, k) => { tone(c, o, "sawtooth", 520, 210 / k, 0.22 * k, 0.34); hiss(c, o, "bandpass", 1900, 800, 0.24 * k, 0.5, 0, 3); },
  turtle: (c, o, k) => { tone(c, o, "sawtooth", 88, 54 / k, 0.42 * k, 0.5); hiss(c, o, "bandpass", 300, 150, 0.4 * k, 0.4, 0, 4); },
  eagle: (c, o, k) => { tone(c, o, "sawtooth", 1500, 780 / k, 0.26 * k, 0.24); tone(c, o, "square", 2250, 1120 / k, 0.22 * k, 0.1); hiss(c, o, "highpass", 3200, 1800, 0.16, 0.16); },
  snake: (c, o, k) => { hiss(c, o, "highpass", 5200, 2600 / k, 0.42 * k, 0.5); tone(c, o, "square", 240, 120 / k, 0.12, 0.12); },
  fox: (c, o, k) => { tone(c, o, "sawtooth", 820, 360 / k, 0.13 * k, 0.32); tone(c, o, "sawtooth", 960, 300 / k, 0.18 * k, 0.28, 0.12); },
  standard: (c, o, k) => { for (const w of [0, 0.07, 0.14]) tone(c, o, "square", 300, 180 / k, 0.06 * k, 0.24, w); },
};
const MELEE = {
  gorilla: (c, o) => { tone(c, o, "sine", 150, 30, 0.36, 1); hiss(c, o, "lowpass", 2200, 160, 0.2, 0.8); metal(c, o, 130, 0.3, 0.3); },
  cheetah: (c, o) => { for (const w of [0, 0.075]) { hiss(c, o, "bandpass", 5200, 1500, 0.09, 0.75, w, 1.6); metal(c, o, 640, 0.1, 0.18, w); } tone(c, o, "sine", 170, 60, 0.12, 0.5); },
  turtle: (c, o) => { metal(c, o, 176, 0.7, 0.5); tone(c, o, "sine", 120, 40, 0.24, 0.9); },
  eagle: (c, o) => { hiss(c, o, "bandpass", 900, 3200, 0.1, 0.4, 0, 1.4); metal(c, o, 880, 0.28, 0.24, 0.06); tone(c, o, "sine", 180, 50, 0.16, 0.6, 0.06); },
  snake: (c, o) => { hiss(c, o, "highpass", 4200, 6000, 0.08, 0.35); tone(c, o, "square", 420, 90, 0.07, 0.4, 0.06); metal(c, o, 420, 0.16, 0.3, 0.07); tone(c, o, "sine", 160, 45, 0.16, 0.6, 0.06); },
  fox: (c, o) => { for (const [w, f] of [[0, 520], [0.09, 700]]) { metal(c, o, f, 0.13, 0.26, w); tone(c, o, "sine", 200, 70, 0.1, 0.55, w); } },
  standard: (c, o) => { tone(c, o, "sine", 180, 45, 0.2, 0.85); metal(c, o, 300, 0.18, 0.28); hiss(c, o, "lowpass", 2200, 300, 0.1, 0.4); },
};
const boom = (c, o, k) => { tone(c, o, "sine", 130, 28, 0.6 * k, 0.95); hiss(c, o, "lowpass", 2400, 80, 0.75 * k, 0.8); hiss(c, o, "bandpass", 3400, 1200, 0.5 * k, 0.16, 0.12, 2); };

export const SYNTH = {
  entry: (c, o) => { tone(c, o, "sine", 140, 34, 0.3, 0.9); hiss(c, o, "lowpass", 1500, 160, 0.18, 0.4); metal(c, o, 210, 0.22, 0.16); },
  count: (c, o) => { drum(c, o, 0.8); metal(c, o, 440, 0.12, 0.22); },
  go: (c, o) => { for (const f of [220, 277, 330]) tone(c, o, "sawtooth", f, f, 0.9, 0.2); drum(c, o, 1, 0, 150); hiss(c, o, "highpass", 3000, 6000, 0.7, 0.14); },
  gun: (c, o) => { tone(c, o, "square", 760, 170, 0.07, 0.5); hiss(c, o, "highpass", 2600, 1200, 0.05, 0.6); },
  "gun-heavy": (c, o) => { tone(c, o, "square", 420, 80, 0.1, 0.55); hiss(c, o, "lowpass", 2600, 400, 0.09, 0.8); tone(c, o, "sine", 140, 60, 0.08, 0.5); },
  hit: (c, o) => { metal(c, o, 1300 + Math.random() * 500, 0.06, 0.4); hiss(c, o, "bandpass", 3600, 1800, 0.04, 0.5, 0, 3); },
  wall: (c, o) => hiss(c, o, "bandpass", 900, 320, 0.08, 0.7, 0, 1.2),
  missile: (c, o) => { hiss(c, o, "bandpass", 500, 2800, 0.55, 0.9, 0, 1.4); tone(c, o, "sawtooth", 110, 320, 0.45, 0.28); },
  boom: (c, o) => { boom(c, o, 1.15); metal(c, o, 190, 0.5, 0.22, 0.05); },
  blast: (c, o) => boom(c, o, 0.65),
  dash: (c, o) => hiss(c, o, "bandpass", 900, 3800, 0.17, 0.9, 0, 2),
  whiff: (c, o) => hiss(c, o, "bandpass", 2000, 500, 0.15, 0.8, 0, 2),
  ...Object.fromEntries(Object.entries(MELEE).map(([k, f]) => [`melee-${k}`, f])),
  ...Object.fromEntries(Object.entries(CALL).map(([k, f]) => [`hurt-${k}`, (c, o) => f(c, o, 0.8)])),
  ...Object.fromEntries(Object.entries(CALL).map(([k, f]) => [`down-${k}`, (c, o) => { f(c, o, 2.4); metal(c, o, 150, 0.4, 0.3, 0.7); tone(c, o, "sine", 110, 32, 0.3, 0.6, 0.7); }])),
  out: (c, o) => { tone(c, o, "sine", 100, 22, 1.4, 1); hiss(c, o, "lowpass", 3600, 60, 1.3, 0.95); tone(c, o, "sawtooth", 300, 36, 0.7, 0.2, 0.05); for (const w of [0.3, 0.46, 0.7]) metal(c, o, 320 + w * 500, 0.16, 0.16, w); },
  overheat: (c, o) => { hiss(c, o, "highpass", 5400, 2200, 1, 0.6); tone(c, o, "sawtooth", 420, 80, 0.45, 0.3); },
  // 大技。charge は、撃つまでの0.8秒に合わせて音が上がっていく。super は、太い音が前へ抜けて低く残る
  charge: (c, o) => { tone(c, o, "sawtooth", 90, 520, 0.8, 0.3); tone(c, o, "square", 180, 1040, 0.8, 0.1); hiss(c, o, "bandpass", 500, 4200, 0.8, 0.5, 0, 2.5); },
  super: (c, o) => { tone(c, o, "sawtooth", 620, 48, 0.7, 0.55); tone(c, o, "sine", 150, 26, 0.95, 1); hiss(c, o, "lowpass", 5200, 140, 0.8, 0.85); metal(c, o, 150, 0.6, 0.24, 0.04); },
  "you-out": (c, o) => { notes(c, o, [330, 262, 196], 0.17, 0.4, { last: 0.7, type: "sawtooth" }); tone(c, o, "sine", 180, 32, 1, 0.8, 0.3); },
  low: (c, o) => { for (const w of [0, 0.17]) tone(c, o, "square", 620, 540, 0.1, 0.4, w); },
  burn: (c, o) => { hiss(c, o, "bandpass", 3000, 1300, 0.2, 0.8, 0, 4); tone(c, o, "sawtooth", 140, 95, 0.16, 0.3); },
  item: (c, o) => notes(c, o, [784, 988, 1319], 0.09, 0.32, { last: 0.6 }),
  heal: (c, o) => notes(c, o, [523, 659, 784, 1047], 0.07, 0.34, { last: 0.5 }),
  "zone-soon": (c, o) => { tone(c, o, "sawtooth", 196, 262, 0.45, 0.3); tone(c, o, "sawtooth", 262, 165, 0.55, 0.3, 0.45); },
  zone: (c, o) => { for (const w of [0, 0.42, 0.84]) { tone(c, o, "sawtooth", 330, 494, 0.2, 0.34, w); tone(c, o, "sawtooth", 494, 330, 0.2, 0.34, w + 0.2); } drum(c, o, 0.9, 0, 90); tone(c, o, "sine", 58, 58, 1.6, 0.4); },
  "zone-stop": (c, o) => { drum(c, o, 1, 0, 100); metal(c, o, 120, 0.8, 0.3); tone(c, o, "sawtooth", 120, 50, 0.6, 0.24); },
  duel: (c, o) => { drum(c, o, 1); drum(c, o, 0.8, 0.2); for (const f of [147, 196, 220]) tone(c, o, "sawtooth", f, f * 1.5, 1, 0.2, 0.3); },
  tock: (c, o) => { tone(c, o, "square", 1500, 1100, 0.035, 0.6); drum(c, o, 0.5, 0, 90); },
  win: (c, o) => { notes(c, o, [392, 523, 659, 784, 1047], 0.12, 0.42, { last: 1.3 }); drum(c, o, 0.8, 0.48); hiss(c, o, "highpass", 4000, 7000, 0.9, 0.12, 0.48); },
  result: (c, o) => { for (const w of [0, 0.08, 0.16]) hiss(c, o, "bandpass", 2400, 1200, 0.04, 0.8, w, 3); tone(c, o, "triangle", 1047, 1047, 0.3, 0.4, 0.26); },
  reveal: (c, o) => { for (let i = 0; i < 9; i++) hiss(c, o, "bandpass", 1500, 700, 0.05, 0.3 + i * 0.05, i * 0.055, 1.5); for (const f of [330, 415, 494]) tone(c, o, "sawtooth", f, f, 0.8, 0.22, 0.52); drum(c, o, 0.9, 0.52); },
  bell: (c, o) => { for (const w of [0, 0.22]) metal(c, o, 988, 0.7, 0.42, w); },
  join: (c, o) => { tone(c, o, "triangle", 587, 587, 0.08, 0.5); tone(c, o, "triangle", 880, 880, 0.16, 0.5, 0.09); },
  champion: (c, o) => { notes(c, o, [523, 523, 523, 659, 784, 659, 784, 1047], 0.19, 0.4, { len: 0.3, last: 2 }); for (const w of [0, 0.57, 0.95, 1.33]) drum(c, o, 0.9, w); for (const f of [262, 330, 392]) tone(c, o, "sawtooth", f, f, 2, 0.13, 1.33); hiss(c, o, "highpass", 4000, 8000, 1.6, 0.14, 1.33); },
};
