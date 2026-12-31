// 2人対戦の効果音 public/sfx/*.mp3 を作り、場面ごとの大きさがそろうように sfx.json の volume を書き直す。
// 音源は Kenney の CC0 の効果音（README の「作者と出典」）と、ここで計算する合成音。録音や生成AIは使わない。
// 使い方: node games/kijo/tools/make-sounds.mjs <音源のフォルダ>
//   音源のフォルダには、配布ページの名前のまま impact-sounds・sci-fi-sounds・casino-audio を並べる。ffmpeg が要る
// 乱数には決まった種を使うので、同じ ffmpeg なら、何度作っても同じ音になる。
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { LAP, LONG } from "../public/air.js";

const RATE = 44100, HERE = path.dirname(fileURLToPath(import.meta.url)), GAME = path.join(HERE, ".."), OUT = path.join(GAME, "public", "sfx"), LIST = path.join(GAME, "sfx.json");
const [SOURCE, ONLY] = process.argv.slice(2); // ONLY: 1つだけ作り直す時の、音の名前。計算だけで作る音なら、音源のフォルダは - でよい
if (!SOURCE || (!ONLY && !existsSync(path.join(SOURCE, "impact-sounds")))) throw new Error("音源のフォルダを指定します: node games/kijo/tools/make-sounds.mjs <音源のフォルダ>");

const db = (x) => 20 * Math.log10(Math.max(x, 1e-9)), gainOf = (d) => 10 ** (d / 20), frames = (s) => Math.round(s * RATE);
const ffmpeg = (args, input) => execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", ...args], { input, maxBuffer: 1 << 28 });
const floats = (b) => new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
const decode = (file, rate = RATE) => floats(ffmpeg(["-i", file, "-ac", "1", "-ar", String(rate), "-f", "f32le", "-"]));

/* ---------- 1つの音。計算した波形と音源を、重ねていく ---------- */
class Clip {
  constructor(seconds, seed) { this.x = new Float32Array(frames(seconds)); this.seed = seed; this.files = new Set(); }
  source() { return this.files.size ? `Kenney（CC0 1.0）の ${[...this.files].join("・")} と、計算で作った合成音` : "計算で作った合成音"; }
  random() { this.seed = (this.seed * 1664525 + 1013904223) >>> 0; return this.seed / 2 ** 32; }
  mix(at, samples, volume) { const from = frames(at); for (let i = 0; i < samples.length && from + i < this.x.length; i++) this.x[from + i] += samples[i] * volume; return this; }

  // Kenney の音源。from 秒から time 秒ぶんを切り、speed で高さを変え、終わりを短く消す
  use(name, volume = 1, { at = 0, from = 0, time = 9, speed = 1, rise = 0, fade = 0.03 } = {}) {
    this.files.add(name);
    const all = decode(path.join(SOURCE, `${name}.ogg`), Math.round(RATE / speed)), x = all.slice(frames(from), frames(from + time)), up = frames(rise), down = Math.min(x.length, frames(fade));
    for (let i = 0; i < up && i < x.length; i++) x[i] *= i / up;
    for (let i = 0; i < down; i++) x[x.length - 1 - i] *= i / down;
    return this.mix(at, x, volume);
  }

  // 高さが from から to へ動く、1つの音。だんだん小さくなる
  tone(time, from, to, volume, { type = "sine", at = 0, attack = 0.001 } = {}) {
    const n = frames(time), x = new Float32Array(n); let phase = 0;
    for (let i = 0; i < n; i++) {
      const k = i / n; phase += (from * (to / from) ** k) / RATE;
      const p = phase % 1, wave = type === "sine" ? Math.sin(2 * Math.PI * p) : type === "square" ? (p < 0.5 ? 1 : -1) : 1 - 4 * Math.abs(p - 0.5);
      x[i] = wave * 0.001 ** k * Math.min(1, i / (attack * RATE));
    }
    return this.mix(at, x, volume);
  }

  // ざらざらした音。通す高さが from から to へ動く（式は Web Audio の BiquadFilter と同じ）
  noise(time, from, to, volume, { type = "lowpass", q = 0.8, at = 0, attack = 0 } = {}) {
    const n = frames(time), x = new Float32Array(n); let c = [], x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < n; i++) {
      const k = i / n;
      if (i % 32 === 0) c = biquad(type, Math.min(RATE * 0.45, from * (to / from) ** k), q);
      const v = this.random() * 2 - 1, y = c[0] * v + c[1] * x1 + c[2] * x2 - c[3] * y1 - c[4] * y2;
      x2 = x1; x1 = v; y2 = y1; y1 = y; x[i] = y * 0.001 ** k * Math.min(1, attack ? i / (attack * RATE) : 1);
    }
    return this.mix(at, x, volume);
  }

  // ラッパ。倍音を足して作り、始まりを少し明るくする
  horn(at, time, hz, volume) {
    const n = frames(time), x = new Float32Array(n), count = Math.min(12, Math.floor(9000 / hz));
    for (let i = 0; i < n; i++) {
      const t = i / RATE, env = Math.min(1, t / 0.018) * Math.min(1, (time - t) / 0.06) * (0.72 + 0.28 * Math.exp(-t * 9)), bright = 0.75 + 0.6 * Math.exp(-t * 7);
      const shift = 0.004 * Math.sin(2 * Math.PI * 5.5 * t) * Math.min(1, t * 3);
      for (let h = 1; h <= count; h++) x[i] += (Math.sin(2 * Math.PI * hz * h * t + shift * h * 6) * Math.exp((-(h - 1) * 0.42) / bright) * env) / 2.6;
    }
    return this.mix(at, x, volume);
  }
  drum(at, volume = 1) { return this.tone(0.24, 125, 46, volume, { at }).tone(0.09, 250, 90, volume * 0.45, { type: "triangle", at }).noise(0.08, 900, 200, volume * 0.4, { at }); }
  snare(at, volume) { return this.noise(0.11, 2600, 1500, volume, { type: "bandpass", q: 0.7, at }).tone(0.06, 230, 160, volume * 0.5, { type: "triangle", at }); }
  // 金属の板のような、短い合図の音
  chime(at, hz, time, volume) { for (const [k, v] of [[1, 1], [2, 0.32], [3.01, 0.14]]) this.tone(time / k ** 0.5, hz * k, hz * k, volume * v, { at, attack: 0.003 }); return this; }

  // 机で鳴っている響き。木の板の共鳴と、すぐ近くからの短い跳ね返り
  desk(amount, pitch = 1) {
    for (const [hz, time] of [[215, 0.26], [365, 0.2], [610, 0.14], [930, 0.09]]) this.tone(time, hz * pitch, hz * pitch * 0.97, amount * 0.3, { at: 0.002 });
    return this.echo([[0.0053, 0.42], [0.0117, 0.32], [0.0189, 0.24], [0.0271, 0.17], [0.0383, 0.11]], amount, 0.35);
  }
  // soft が小さいほど、跳ね返りの高い音が消える
  echo(taps, amount, soft) {
    const dry = new Float32Array(this.x.length); let low = 0;
    for (let i = 0; i < dry.length; i++) dry[i] = low += (this.x[i] - low) * soft;
    for (const [at, volume] of taps) this.mix(at, dry, volume * amount);
    return this;
  }
  // 環境音の下敷き。ざらざらした音を、最後まで同じ大きさで流す。wave で、大きさがゆっくり揺れる（start から time 秒だけ、出して消すこともできる）
  bed(hz, volume, { type = "bandpass", q = 0.7, wave = () => 1, at = 0, time = this.x.length / RATE - at, edge = 0 } = {}) {
    const n = frames(time), x = new Float32Array(n), c = biquad(type, hz, q); let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < n; i++) {
      const v = this.random() * 2 - 1, y = c[0] * v + c[1] * x1 + c[2] * x2 - c[3] * y1 - c[4] * y2, t = i / RATE;
      x2 = x1; x1 = v; y2 = y1; y1 = y; x[i] = y * wave(t) * (edge ? Math.min(1, t / edge, (time - t) / edge) : 1);
    }
    return this.mix(at, x, volume);
  }
  // 細かい音を、ばらばらの時刻に散らす。add(時刻, 乱数) が1つぶん
  scatter(count, add, until = this.x.length / RATE - 0.5) { for (let i = 0; i < count; i++) add(this.random() * until, () => this.random()); return this; }
  // 始まりと終わりを LAP 秒かけて出し入れする。ずらして重ねた時に、2つを足した力がいつも同じになる形
  lap() { const n = frames(LAP), end = this.x.length - 1; for (let i = 0; i < n; i++) { const k = Math.sin((i / n) * (Math.PI / 2)); this.x[i] *= k; this.x[end - i] *= k; } return this; }
  // 頂点を丸めて、割らずに厚みを出す
  drive(k) { const top = this.x.reduce((m, v) => Math.max(m, Math.abs(v)), 0); for (let i = 0; i < this.x.length; i++) this.x[i] = Math.tanh((this.x[i] / top) * k); return this; }
}

function biquad(type, hz, q) {
  const w = (2 * Math.PI * hz) / RATE, cos = Math.cos(w), a = Math.sin(w) / (2 * (type === "bandpass" ? q : gainOf(q))), a0 = 1 + a;
  const b = type === "lowpass" ? [(1 - cos) / 2, 1 - cos, (1 - cos) / 2] : type === "highpass" ? [(1 + cos) / 2, -1 - cos, (1 + cos) / 2] : [a, 0, -a];
  return [b[0] / a0, b[1] / a0, b[2] / a0, (-2 * cos) / a0, (1 - a) / a0];
}

/* ---------- 音の作り方。名前: [作る長さ（秒）, 目標の大きさ, 作り方] ---------- */
// 目標の大きさは、いちばん大きい0.1秒の実効値（dBFS）に volume を掛けた後の値。
// 撃ち合い < 命中 < 倒れる < 爆発・決着 の順に大きくする
const HIT = "impact-sounds/Audio/", SCI = "sci-fi-sounds/Audio/", CARD = "casino-audio/Audio/";
const several = (name, list, make) => Object.fromEntries(list.map((x, i) => [`${name}-${i + 1}`, make(x, i)]));

// 銃声: 乾いた破裂音・太い本体・短い低音の芯・机の響き
const gun = (k) => [0.3, -25, (c) => c.noise(0.05, 5200 * k, 1400, 0.75, { type: "highpass", q: 0.5 }).noise(0.17, 1900 * k, 260, 1.1, { q: 1 })
  .tone(0.16, 170 * k, 46, 1.1).tone(0.05, 340 * k, 120, 0.45, { type: "triangle" }).desk(0.55, k).drive(1.7)];

const SOUNDS = {
  "ui-ok": [0.12, -27, (c) => c.tone(0.09, 660, 880, 0.5, { type: "triangle", attack: 0.002 })],
  "ui-aim": [0.12, -27, (c) => c.tone(0.09, 880, 1320, 0.5, { type: "triangle", attack: 0.002 })],
  "ui-no": [0.15, -26, (c) => c.tone(0.12, 520, 330, 0.5, { type: "triangle", attack: 0.002 })],
  ...several("gun-blue", [1, 0.94, 1.07], gun),
  ...several("gun-orange", [0.82, 0.77, 0.88], gun),
  ...several("impact", ["000", "001", "002", "003"], (n) => [0.2, -33, (c) => c.use(`${HIT}impactWood_light_${n}`, 1, { time: 0.2 })]),
  ...several("hit", ["001", "002", "003"], (n, i) => [0.36, -21, (c) => c.use(`${HIT}impactPlank_medium_${n}`, 1, { time: 0.34, fade: 0.12 }).use(`${HIT}impactPunch_medium_00${i}`, 0.55, { time: 0.22, fade: 0.08 })]),
  ...several("fall", [["000", "001"], ["002", "003"]], ([a, b]) => [0.75, -17.5, (c) => c.use(`${HIT}impactWood_heavy_${a}`, 1).use(`${HIT}impactPunch_medium_${a}`, 0.5, { time: 0.25, fade: 0.1 })
    .use(`${HIT}impactWood_medium_${b}`, 0.6, { at: 0.17, speed: 1.08 }).use(`${HIT}impactWood_medium_${a}`, 0.32, { at: 0.3, speed: 1.18 }).use(`${HIT}impactWood_light_${b}`, 0.16, { at: 0.38, speed: 1.25 })]),
  lock: [0.14, -25, (c) => c.tone(0.05, 1250, 1250, 0.4, { type: "square" }).tone(0.07, 1875, 1875, 0.3, { at: 0.045, attack: 0.002 })],
  snipe: [1.1, -15.5, (c) => c.noise(0.05, 7000, 2200, 0.8, { type: "highpass", q: 0.5 }).noise(0.32, 2600, 180, 1.1, { q: 1 }).tone(0.24, 140, 38, 1.2).tone(0.08, 300, 90, 0.5, { type: "triangle" })
    .desk(0.4, 0.85).echo([[0.085, 0.3], [0.16, 0.2], [0.27, 0.13], [0.41, 0.08]], 1, 0.16).drive(2)],
  crit: [0.7, -14, (c) => c.use(`${HIT}impactPunch_heavy_000`, 1, { speed: 0.8 }).use(`${HIT}impactPlank_medium_000`, 0.7, { speed: 0.75, time: 0.4, fade: 0.2 }).use(`${HIT}impactMining_000`, 0.35, { time: 0.4, fade: 0.25 })
    .tone(0.45, 105, 34, 1).tone(0.12, 210, 80, 0.4, { type: "triangle" }).drive(1.8)],
  throw: [0.5, -24, (c) => c.use(`${HIT}impactTin_medium_002`, 0.5, { speed: 1.6 }).noise(0.36, 500, 2600, 1.5, { type: "bandpass", q: 1.4, at: 0.07, attack: 0.06 })],
  ...several("boom", [["003", "001", 1], ["004", "000", 0.94]], ([crunch, low, speed]) => [1.6, -12.5, (c) => {
    c.use(`${SCI}explosionCrunch_${crunch}`, 1, { time: 1.5, speed, fade: 0.5 }).use(`${SCI}lowFrequency_explosion_${low}`, 0.8, { time: 1.4, fade: 0.5 }).tone(0.5, 95, 28, 0.7).drive(1.8);
    for (const [i, at] of [0.32, 0.45, 0.56, 0.71, 0.9, 1.08].entries()) c.use(`${HIT}impactWood_light_00${i % 5}`, 0.22 - i * 0.025, { at, speed: 0.9 + i * 0.09 }); // 机に散る破片
    return c;
  }]),
  smoke: [1.9, -25, (c) => c.use(`${HIT}impactTin_medium_000`, 0.7).use(`${SCI}thrusterFire_000`, 0.55, { at: 0.05, from: 0.5, time: 1.8, speed: 1.35, rise: 0.12, fade: 1.2 }).noise(1.6, 3600, 1200, 0.5, { type: "bandpass", q: 0.6, at: 0.05, attack: 0.08 })],
  ...several("bag", ["000", "002"], (n) => [0.4, -27, (c) => c.use(`${HIT}impactSoft_medium_${n}`, 1).use(`${HIT}impactSoft_heavy_${n}`, 0.4, { time: 0.35, fade: 0.2 })]),
  crumble: [0.9, -22, (c) => c.use(`${HIT}impactSoft_heavy_001`, 1).use(`${HIT}impactSoft_heavy_003`, 0.6, { at: 0.13 }).use(`${HIT}impactSoft_medium_004`, 0.4, { at: 0.27 })
    .use(`${HIT}footstep_snow_000`, 0.4, { at: 0.12 }).use(`${HIT}footstep_snow_002`, 0.3, { at: 0.3 }).use(`${HIT}footstep_snow_003`, 0.18, { at: 0.46 })],
  ...several("step", ["000", "001", "002", "003"], (n) => [0.16, -36, (c) => c.use(`${HIT}footstep_wood_${n}`, 1, { time: 0.15 })]),

  count: [0.35, -19, (c) => c.drum(0).desk(0.3, 0.8)],
  start: [1.75, -15, (c) => {
    [392, 392, 523, 659].forEach((hz, i) => c.horn([0, 0.16, 0.32, 0.48][i], 0.15, hz, 0.5));
    for (const hz of [392, 523, 659, 784]) c.horn(0.68, 0.95, hz, hz === 784 ? 0.5 : 0.28);
    for (let i = 0; i < 8; i++) c.snare(i * 0.08, 0.25 + i * 0.04);
    return c.drum(0, 0.8).drum(0.68, 1).snare(0.68, 0.7).drive(1.3);
  }],
  alert: [0.95, -17, (c) => c.drum(0).drum(0.16, 0.75).horn(0.1, 0.38, 196, 0.45).horn(0.42, 0.45, 294, 0.5).drive(1.2)],
  hurry: [1.3, -18, (c) => c.use(`${HIT}impactBell_heavy_000`, 1, { time: 0.6, fade: 0.4 }).use(`${HIT}impactBell_heavy_000`, 1, { at: 0.26, time: 1, fade: 0.7 }).drum(0.52, 0.5)],
  tick: [0.12, -24, (c) => c.tone(0.035, 1500, 1100, 0.6, { type: "square" }).noise(0.03, 4000, 2000, 0.5, { type: "bandpass", q: 2 }).tone(0.07, 310, 290, 0.35, { type: "triangle" })],
  ready: [0.5, -22, (c) => c.chime(0, 784, 0.25, 0.5).chime(0.09, 1175, 0.4, 0.6)],
  warn: [0.5, -17, (c) => { for (const at of [0, 0.13, 0.26]) c.tone(0.11, 1180, 760, 0.5, { type: "square", at, attack: 0.002 }).tone(0.11, 590, 380, 0.5, { type: "triangle", at, attack: 0.002 }); return c; }],
  rule: [0.5, -24, (c) => c.use(`${CARD}card-slide-2`, 0.8, { time: 0.4, fade: 0.2 }).tone(0.07, 440, 460, 0.4, { type: "triangle", at: 0.16, attack: 0.003 }).tone(0.12, 660, 690, 0.45, { type: "triangle", at: 0.25, attack: 0.003 })],
  // 小さなスピーカーでも聞こえるよう、低い音に1つ上の倍音を足す
  heart: [0.5, -20, (c) => { for (const [at, v] of [[0, 1], [0.24, 0.7]]) c.tone(0.2, 88, 48, v, { at, attack: 0.006 }).tone(0.13, 176, 96, v * 0.5, { at, attack: 0.006 }).noise(0.05, 420, 160, v * 0.25, { at }); return c; }],
  finish: [2, -11, (c) => c.use(`${SCI}explosionCrunch_001`, 0.9, { fade: 0.6 }).use(`${SCI}lowFrequency_explosion_000`, 0.9, { time: 1.9, fade: 0.8 }).use(`${HIT}impactWood_heavy_002`, 0.9, { speed: 0.7 })
    .use(`${HIT}impactBell_heavy_001`, 0.6, { speed: 0.6, time: 1.9, fade: 0.9 }).tone(0.7, 90, 30, 0.9).drive(2)],
  // だんだん大きく、だんだん細かくなる小太鼓と、上がっていくラッパ。すぐ後に win が続く
  rise: [1.35, -15, (c) => {
    for (let i = 0; i < 20; i++) c.snare(1.24 * (1 - (1 - i / 20) ** 1.35), 0.12 + 0.03 * i);
    [392, 440, 494, 587].forEach((hz, i) => c.horn(i * 0.31, 0.3, hz, 0.2 + i * 0.09));
    return c.use(`${SCI}thrusterFire_000`, 0.5, { from: 0.5, time: 1.32, speed: 1.2, rise: 1.25, fade: 0.05 }).drive(1.3);
  }],

  win: [2.2, -13, (c) => {
    [[523, 0, 0.13], [523, 0.16, 0.13], [523, 0.32, 0.13], [659, 0.48, 0.26], [523, 0.78, 0.13], [659, 0.94, 0.13]].forEach(([hz, at, time]) => c.horn(at, time, hz, 0.5).horn(at, time, hz / 2, 0.3));
    for (const hz of [262, 523, 659, 784, 1047]) c.horn(1.1, 1.05, hz, hz === 1047 ? 0.42 : 0.26);
    for (let i = 0; i < 6; i++) c.snare(0.8 + i * 0.05, 0.2 + i * 0.05);
    return c.drum(0, 0.8).drum(0.48, 0.8).drum(1.1).snare(1.1, 0.6).drive(1.3);
  }],
  lose: [1.8, -15, (c) => { [[330, 0], [311, 0.27], [294, 0.54]].forEach(([hz, at]) => c.horn(at, 0.24, hz, 0.5).horn(at, 0.24, hz / 2, 0.3)); return c.horn(0.81, 0.9, 220, 0.55).horn(0.81, 0.9, 110, 0.35).drum(0.81, 0.7).drive(1.2); }],
  draw: [1.6, -15, (c) => { c.horn(0, 0.2, 392, 0.5).horn(0.25, 0.2, 392, 0.5); for (const hz of [220, 330, 440]) c.horn(0.5, 1, hz, 0.38); return c.drum(0.5, 0.8).snare(0.5, 0.4).drive(1.2); }],
  // 明るい鐘が3つ上がる。乱数の種は並び順で決まるので、後から足す音は、いちばん後ろに置く
  perfect: [1, -14, (c) => { [784, 1175, 1568].forEach((hz, i) => c.chime(i * 0.07, hz, 0.75, 0.5 + i * 0.12)); return c.tone(0.35, 120, 40, 0.9).drive(1.4); }],

  // 机ごとの環境音。繰り返し方は public/air.js。目立つ音を入れると、繰り返しに気づかれるので、どれも遠くの小さな音にする。4つ目は mp3 の細かさ（kbps）
  // 夜の机: 窓に当たる雨。さあっという雨の幕と、細かい粒と、窓枠に落ちる低い滴
  "air-night": [LONG, -40, (c) => c.bed(620, 0.5, { q: 0.5, wave: (t) => 1 + 0.18 * Math.sin(t * 0.57) }).bed(3600, 0.55, { q: 0.5, wave: (t) => 1 + 0.22 * Math.sin(t * 0.86 + 1) })
    .scatter(1500, (at, r) => { const hz = 1400 + r() * 3600; c.tone(0.012 + r() * 0.02, hz, hz * 0.8, 0.02 + 0.12 * r() ** 3, { at }); })
    .scatter(46, (at, r) => { const hz = 420 + r() * 420; c.tone(0.09, hz * 1.3, hz, 0.05 + 0.1 * r(), { at, attack: 0.002 }); }).lap(), 48],
  // 朝の食卓: 窓の外の小鳥（高さが細かく上下する短い声）と、台所で食器が触れる音
  "air-breakfast": [LONG, -40, (c) => c.bed(420, 0.045, { q: 0.5 }).bed(2400, 0.012, { q: 0.4 })
    .scatter(13, (at, r) => { const hz = 2900 + r() * 1700, far = 0.05 + r() * 0.1, n = 2 + Math.floor(r() * 4), up = r() < 0.5 ? 1.28 : 0.8; for (let i = 0; i < n; i++) c.tone(0.075, hz, hz * up, far, { at: at + i * (0.1 + r() * 0.03), attack: 0.014 }).tone(0.05, hz * up, hz * 1.06, far * 0.7, { at: at + i * 0.12 + 0.05, attack: 0.012 }); }, LONG - 1.5)
    .scatter(7, (at, r) => { const hz = 1750 + r() * 900; for (const [k, v] of [[1, 1], [1.62, 0.55], [2.41, 0.3]]) c.tone(0.2 / k ** 0.5, hz * k, hz * k, v * (0.04 + 0.05 * r()), { at, attack: 0.002 }); }).lap(), 48],
  // 工作台: 換気扇の低いうなりと、遠くで紙やすりを往復させる音と、木づちの音
  "air-workshop": [LONG, -40, (c) => { c.bed(170, 0.3, { q: 1.2 }).bed(900, 0.05, { q: 0.5 });
    for (const [at, time, beat] of [[2.6, 4.2, 2.3], [10.4, 3.4, 2.6], [17.2, 4.4, 2.2]]) c.bed(2300, 0.13, { q: 0.8, at, time, edge: 0.7, wave: (t) => Math.abs(Math.sin(Math.PI * beat * t)) ** 1.4 });
    for (const [at, n] of [[7.6, 3], [14.7, 4]]) for (let i = 0; i < n; i++) c.tone(0.1, 330, 240, 0.14 + 0.03 * c.random(), { at: at + i * (0.43 + 0.03 * c.random()), attack: 0.003 }).noise(0.05, 900, 400, 0.12, { at: at + i * 0.44 });
    return c.lap(); }, 48],
};

/* ---------- 仕上げ ---------- */
const PEAK = -1.6, LIMIT = -1; // 書き出す時の頂点と、mp3 にした後に超えてはいけない頂点（dBFS）
// 使わない低い音を除き、終わりの無音を切る
function tidy(x) {
  let last = 0, before = 0, out = 0; const k = Math.exp((-2 * Math.PI * 28) / RATE), y = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) { out = k * (out + x[i] - before); before = x[i]; y[i] = out; }
  const top = y.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  for (let i = 0; i < y.length; i++) if (Math.abs(y[i]) > top * 0.002) last = i;
  const cut = y.slice(0, Math.min(y.length, last + frames(0.01))), fade = frames(0.008);
  for (let i = 0; i < fade; i++) cut[cut.length - 1 - i] *= i / fade;
  // 短すぎる mp3 は、中身の一部しかない物とみなされて読めないことがある。0.15秒より短い音は、後ろを無音で埋める
  const whole = new Float32Array(Math.max(cut.length, frames(0.15)));
  whole.set(cut.map((v) => (v / top) * gainOf(PEAK)));
  return whole;
}
// 頂点、全体の実効値、いちばん大きい0.1秒の実効値
function measure(x) {
  const size = Math.min(x.length, frames(0.1)); let peak = 0, sum = 0, all = 0, loud = 0;
  for (let i = 0; i < x.length; i++) { const e = x[i] * x[i]; peak = Math.max(peak, Math.abs(x[i])); all += e; sum += e; if (i >= size) sum -= x[i - size] ** 2; loud = Math.max(loud, sum); }
  return { peak: db(peak), rms: db(Math.sqrt(all / x.length)), loud: db(Math.sqrt(loud / frames(0.1))) };
}
function encode(x, file, kbps = 96) {
  ffmpeg(["-y", "-f", "f32le", "-ar", String(RATE), "-ac", "1", "-i", "-", "-c:a", "libmp3lame", "-b:a", `${kbps}k`, "-map_metadata", "-1", "-id3v2_version", "0", file], Buffer.from(x.buffer, x.byteOffset, x.byteLength));
  return decode(file);
}

const list = JSON.parse(readFileSync(LIST, "utf8")), names = Object.keys(SOUNDS), odd = [...names.filter((n) => !list[n]), ...Object.keys(list).filter((n) => !SOUNDS[n])];
if (odd.length) throw new Error(`sfx.json と作り方で、名前がそろっていません: ${odd.join(", ")}`);
mkdirSync(OUT, { recursive: true });
console.log("| 名前 | 長さ（秒） | 頂点 dBFS | RMS dBFS | 最大0.1秒の RMS | volume | 鳴る時の RMS |\n|---|---:|---:|---:|---:|---:|---:|");
let bytes = 0;
for (const [i, name] of names.entries()) {
  if (ONLY && name !== ONLY) continue;
  const [seconds, target, make, kbps] = SOUNDS[name], clip = make(new Clip(seconds, 7919 * (i + 1))), x = tidy(clip.x), file = path.join(OUT, `${name}.mp3`);
  let out = encode(x, file, kbps), m = measure(out);
  // mp3 にすると頂点が少し動く。超えた時は、収まるまで元の音を少しずつ下げて書き出し直す
  for (let down = 1; m.peak > LIMIT && down > 0.5;) { down *= gainOf(LIMIT - 0.3 - m.peak); out = encode(x.map((v) => v * down), file, kbps); m = measure(out); }
  const volume = Math.round(gainOf(target - m.loud) * 1000) / 1000;
  if (m.peak > LIMIT || m.peak + db(volume) > LIMIT) throw new Error(`${name}: 頂点が ${LIMIT} dBFS を超えます（${m.peak.toFixed(2)}、volume ${volume}）`);
  const { scene, synth } = list[name]; list[name] = { scene, synth, volume, source: clip.source() }; bytes += readFileSync(file).length;
  console.log(`| ${name} | ${(out.length / RATE).toFixed(2)} | ${m.peak.toFixed(1)} | ${m.rms.toFixed(1)} | ${m.loud.toFixed(1)} | ${volume.toFixed(3)} | ${(m.loud + db(volume)).toFixed(1)} |`);
}
writeFileSync(LIST, `{\n${Object.entries(list).map(([name, x]) => `  ${JSON.stringify(name)}: ${JSON.stringify(x)}`).join(",\n")}\n}\n`);
console.log(`${names.length}個、合計 ${bytes} バイト`);
