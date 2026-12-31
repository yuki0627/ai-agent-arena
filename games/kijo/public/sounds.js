// 2人対戦の効果音。どの場面でどの音を鳴らすかと、音のファイルがない時の合成音を決める。
// どんな音かの説明は、../sfx.json にある。

/* ---------- 合成音。out につなぐだけで、音量・左右・入切は部品が受け持つ ---------- */
const buffers = new WeakMap();
function hiss(ctx) {
  let b = buffers.get(ctx);
  if (!b) { b = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate); const d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; buffers.set(ctx, b); }
  return b;
}
const fade = (ctx, out, at, time, volume) => { const g = ctx.createGain(); g.gain.setValueAtTime(volume, at); g.gain.exponentialRampToValueAtTime(0.001, at + time); g.connect(out); return g; };
function noise(ctx, out, time, from, to, volume, type = "lowpass", q = 0.8, wait = 0) {
  const at = ctx.currentTime + wait, s = ctx.createBufferSource(), f = ctx.createBiquadFilter();
  s.buffer = hiss(ctx); s.loop = true; f.type = type; f.Q.value = q;
  f.frequency.setValueAtTime(from, at); f.frequency.exponentialRampToValueAtTime(Math.max(30, to), at + time);
  s.connect(f); f.connect(fade(ctx, out, at, time, volume)); s.start(at, Math.random() * 1.5); s.stop(at + time + 0.02);
}
function tone(ctx, out, time, from, to, volume, type = "sine", wait = 0) {
  const at = ctx.currentTime + wait, o = ctx.createOscillator();
  o.type = type; o.frequency.setValueAtTime(from, at); o.frequency.exponentialRampToValueAtTime(Math.max(20, to), at + time);
  o.connect(fade(ctx, out, at, time, volume)); o.start(at); o.stop(at + time + 0.02);
}
const gun = (k) => (c, o) => { noise(c, o, 0.05, 5200 * k, 1400, 0.8, "highpass", 0.5); noise(c, o, 0.13, 1900 * k, 260, 1, "lowpass", 1); tone(c, o, 0.06, 190 * k, 60, 0.5, "triangle"); };
const tune = (notes, step, volume = 0.35) => (c, o) => notes.forEach((f, i) => { tone(c, o, 0.42, f, f, volume, "sawtooth", i * step); tone(c, o, 0.42, f / 2, f / 2, volume * 0.8, "square", i * step); });
const drum = (c, o, wait = 0, volume = 1) => { tone(c, o, 0.22, 120, 46, volume, "sine", wait); noise(c, o, 0.08, 900, 200, volume * 0.4, "lowpass", 0.8, wait); };

export const SYNTH = {
  "gun-blue": gun(1), "gun-orange": gun(0.82),
  impact: (c, o) => { noise(c, o, 0.07, 2600, 900, 1, "bandpass", 2); tone(c, o, 0.05, 700 + Math.random() * 900, 300, 0.25, "triangle"); },
  hit: (c, o) => { tone(c, o, 0.09, 420, 150, 0.8, "triangle"); noise(c, o, 0.05, 1500, 500, 0.6, "bandpass", 1); },
  fall: (c, o) => { for (const [wait, v] of [[0, 1], [0.13, 0.55], [0.22, 0.3]]) { tone(c, o, 0.08, 310 - wait * 300, 120, v, "triangle", wait); noise(c, o, 0.06, 1800, 500, v * 0.6, "bandpass", 1.2, wait); } },
  lock: (c, o) => tone(c, o, 0.05, 1250, 1250, 0.4, "square"),
  snipe: (c, o) => { noise(c, o, 0.05, 7000, 2200, 0.7, "highpass", 0.5); noise(c, o, 0.32, 2600, 180, 1, "lowpass", 1); tone(c, o, 0.12, 150, 42, 0.6, "triangle"); noise(c, o, 0.9, 1100, 140, 0.16, "lowpass", 0.6, 0.07); },
  throw: (c, o) => { tone(c, o, 0.05, 2300, 1900, 0.4, "triangle"); noise(c, o, 0.32, 500, 2400, 0.5, "bandpass", 1.4, 0.08); },
  boom: (c, o) => { noise(c, o, 1.5, 900, 50, 1, "lowpass", 0.7); noise(c, o, 0.12, 6000, 900, 0.5, "highpass", 0.4); tone(c, o, 0.7, 95, 26, 0.95); noise(c, o, 1, 3500, 500, 0.09, "bandpass", 0.7, 0.18); },
  smoke: (c, o) => { tone(c, o, 0.06, 260, 120, 0.6, "triangle"); noise(c, o, 1.6, 3200, 900, 0.4, "bandpass", 0.6); },
  bag: (c, o) => { noise(c, o, 0.09, 700, 160, 1, "lowpass"); noise(c, o, 0.05, 2400, 900, 0.22, "bandpass", 1); },
  crumble: (c, o) => { noise(c, o, 0.5, 1300, 260, 0.9, "bandpass", 0.8); noise(c, o, 0.2, 500, 120, 0.8, "lowpass", 0.8, 0.06); },
  step: (c, o) => noise(c, o, 0.035, 900, 300, 1, "bandpass", 1),
  count: (c, o) => drum(c, o),
  start: tune([392, 523, 659, 784], 0.17),
  alert: (c, o) => { drum(c, o); drum(c, o, 0.16, 0.7); tone(c, o, 0.6, 196, 294, 0.35, "sawtooth", 0.1); },
  hurry: (c, o) => { for (const wait of [0, 0.22]) { tone(c, o, 0.5, 988, 980, 0.4, "triangle", wait); tone(c, o, 0.5, 1976, 1960, 0.15, "sine", wait); } drum(c, o, 0.44); },
  tick: (c, o) => { tone(c, o, 0.035, 1500, 1100, 0.6, "square"); noise(c, o, 0.03, 4000, 2000, 0.4, "bandpass", 2); },
  "ui-ok": (c, o) => tone(c, o, 0.09, 660, 880, 0.5, "triangle"), "ui-aim": (c, o) => tone(c, o, 0.09, 880, 1320, 0.5, "triangle"), "ui-no": (c, o) => tone(c, o, 0.12, 520, 330, 0.5, "triangle"),
  win: tune([523, 523, 659, 784, 659, 1047], 0.17), lose: tune([330, 311, 294, 220], 0.24), draw: tune([392, 392, 440], 0.26),
};

/* ---------- 鳴らす ---------- */
// 名前: [続けて鳴らす最短の間隔（ミリ秒）, 同時に鳴る数, 音量]。撃ち合いは控えめに、爆発と決着は大きく
export const MIX = {
  "gun-blue": [45, 4, 0.32],
  "gun-orange": [45, 4, 0.32],
  impact: [160, 2, 0.16],
  hit: [120, 2, 0.4],
  fall: [200, 2, 0.7],
  lock: [300, 1, 0.45],
  snipe: [200, 2, 0.8],
  throw: [200, 2, 0.45],
  boom: [150, 2, 0.8],
  smoke: [300, 2, 0.45],
  bag: [180, 2, 0.35],
  crumble: [250, 2, 0.5],
  step: [130, 2, 0.09],
  count: [500, 1, 0.5],
  start: [1000, 1, 0.75],
  alert: [1500, 1, 0.6],
  hurry: [1500, 1, 0.6],
  tick: [800, 1, 0.4],
  win: [2000, 1, 0.8],
  lose: [2000, 1, 0.7],
  draw: [2000, 1, 0.7],
  "ui-ok": [40, 2, 0.3], "ui-aim": [40, 2, 0.3], "ui-no": [80, 2, 0.35],
};
const KEY = "kijo-sound", DUCK = 0.35; // DUCK = 実況を読んでいる間の、効果音の大きさ

// audience: 観戦画面なら true。会場で重ならないよう、最初から鳴るのは観戦画面だけ
// talking(): 実況を読んでいる間 true を返す関数
export function createPlayer({ audience, talking = () => false }) {
  const key = `${KEY}-${audience ? "audience" : "player"}`, last = {}, live = {};
  let on = audience, ctx = null, master = null, bus = null;
  try { on = JSON.parse(localStorage.getItem(key)) ?? audience; } catch { /* 覚えられないだけ */ }
  function open() {
    if (!ctx) try {
      ctx = new (window.AudioContext ?? window.webkitAudioContext)();
      const squeeze = ctx.createDynamicsCompressor(); squeeze.threshold.value = -16; squeeze.ratio.value = 5; // 重なった時に割れないようにする
      master = ctx.createGain(); bus = ctx.createGain(); master.gain.value = on ? 0.8 : 0;
      bus.connect(master); master.connect(squeeze); squeeze.connect(ctx.destination);
    } catch { ctx = null; }
    if (ctx && ctx.state !== "running") ctx.resume().catch(() => {});
  }
  // ブラウザは、画面が一度押されるまで音を出させない
  for (const type of ["click", "pointerup", "keydown"]) addEventListener(type, open);
  function play(name, { pan = 0, gain = 1 } = {}) {
    const [every, max, volume] = MIX[name], now = performance.now();
    if (!on || !ctx || ctx.state !== "running" || now - (last[name] ?? -1e9) < every || (live[name] ?? 0) >= max) return false;
    last[name] = now; live[name] = (live[name] ?? 0) + 1;
    const out = ctx.createGain(), side = ctx.createStereoPanner?.();
    out.gain.value = volume * gain;
    if (side) { side.pan.value = Math.max(-1, Math.min(1, pan)); out.connect(side); side.connect(bus); } else out.connect(bus);
    bus.gain.setTargetAtTime(talking() ? DUCK : 1, ctx.currentTime, 0.08);
    try { SYNTH[name](ctx, out); } catch (e) { console.error(e); }
    setTimeout(() => { live[name] -= 1; (side ?? out).disconnect(); }, LENGTH[name] ?? 700);
    return true;
  }
  return { play, get on() { return on; }, toggle() { on = !on; if (on) open(); if (master) master.gain.value = on ? 0.8 : 0; try { localStorage.setItem(key, JSON.stringify(on)); } catch { /* 覚えられないだけ */ } return on; } };
}
// 0.7秒より長く鳴る合成音の長さ（ミリ秒）
const LENGTH = { boom: 1700, smoke: 1800, snipe: 1100, start: 1200, alert: 900, hurry: 900, win: 1500, lose: 1300, draw: 1100 };

/* ---------- 場面と音の対応 ---------- */
const BUSY = 1200; // この間（ミリ秒）に鳴った銃声の数で、次の銃声の大きさを決める
export function createSounds(player) {
  let shots = [];
  const play = (name, o) => player.play(name, o);
  // 撃ち合いが激しいほど、1発を小さくする。大きな音（爆発・倒れる・実況）が埋もれないようにするため
  const crowd = () => { const now = performance.now(); shots = shots.filter((t) => now - t < BUSY); shots.push(now); return 1 / Math.sqrt(1 + shots.length / 4); };
  return {
    // 1人用と共通の絵の部品（solo/kijo/fx.js）が呼ぶ名前
    gun: (team, _, pan) => play(team === "b" ? "gun-blue" : "gun-orange", { pan, gain: crowd() }),
    tick: (what, _, pan) => play("impact", { pan }), boom: (_, pan) => play("boom", { pan }), smoke: () => play("smoke"),
    snipe: (hit, pan) => play("snipe", { pan }), bag: (pan) => play("bag", { pan }), crumble: (pan) => play("crumble", { pan }), step: (pan) => play("step", { pan }),
    play,
  };
}
