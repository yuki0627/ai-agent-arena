// 効果音の共通部品。どのゲームの画面からも `import { createSfx } from "/sfx.js"` で使う。使い方は CONTRIBUTING.md の「効果音を付ける」。
// 鳴らせる音は games/<id>/sfx.json に書く。mp3 がまだない音は、ブラウザで作る簡単な合成音で鳴らす。
// 声（/voice.js）が流れている間は、自動で音量を下げる。
const DUCK = 0.35; // 声の間の音量
const GAP_MS = 90; // 同じ音を続けて鳴らさない長さ。音ごとに変える時は、sfx.json の every に書く

/* ---------- 合成音 ---------- */
// 音の高さが from から to へ動く、1つの音
function tone(audio, out, at, { from, to = from, length, type = "sine", volume = 0.3 }) {
  const o = audio.createOscillator(), g = audio.createGain();
  o.type = type; o.frequency.setValueAtTime(from, at); o.frequency.exponentialRampToValueAtTime(to, at + length);
  g.gain.setValueAtTime(volume, at); g.gain.exponentialRampToValueAtTime(0.001, at + length);
  o.connect(g); g.connect(out); o.start(at); o.stop(at + length);
}
// ざらざらした音（ノイズ）。hz の周りの高さだけを通す
function noise(audio, out, at, { hz, to = hz, length, volume = 0.3 }) {
  const buffer = audio.createBuffer(1, Math.ceil(audio.sampleRate * length), audio.sampleRate), x = buffer.getChannelData(0);
  for (let i = 0; i < x.length; i++) x[i] = Math.random() * 2 - 1;
  const s = audio.createBufferSource(), f = audio.createBiquadFilter(), g = audio.createGain();
  s.buffer = buffer; f.type = "bandpass"; f.Q.value = 1.2; f.frequency.setValueAtTime(hz, at); f.frequency.exponentialRampToValueAtTime(to, at + length);
  g.gain.setValueAtTime(volume, at); g.gain.exponentialRampToValueAtTime(0.001, at + length);
  s.connect(f); f.connect(g); g.connect(out); s.start(at);
}
const notes = (list, step, extra) => (a, o, t) => list.forEach((from, i) => tone(a, o, t + i * step, { from, length: 0.28, type: "triangle", ...extra }));
export const SYNTH = {
  tick: (a, o, t, rate = 1) => tone(a, o, t, { from: 1400 * rate, length: 0.05, type: "square", volume: 0.08 }),
  click: (a, o, t) => { noise(a, o, t, { hz: 2400, length: 0.05 }); tone(a, o, t, { from: 420, to: 260, length: 0.07, volume: 0.2 }); },
  shake: (a, o, t) => { for (let i = 0; i < 7; i++) noise(a, o, t + i * 0.085, { hz: 1500 + (i % 3) * 700, length: 0.06, volume: 0.4 }); },
  whoosh: (a, o, t) => noise(a, o, t, { hz: 300, to: 3000, length: 0.35, volume: 0.35 }),
  hit: (a, o, t) => { tone(a, o, t, { from: 170, to: 38, length: 0.55, volume: 0.8 }); noise(a, o, t, { hz: 900, to: 200, length: 0.22, volume: 0.5 }); },
  open: (a, o, t) => { noise(a, o, t, { hz: 700, to: 2600, length: 0.18, volume: 0.4 }); tone(a, o, t + 0.12, { from: 520, to: 1040, length: 0.3, type: "triangle", volume: 0.25 }); },
  win: notes([523, 659, 784], 0.09),
  lose: notes([392, 330, 247], 0.15, { type: "sawtooth", volume: 0.12 }),
  rise: (a, o, t) => { for (let i = 0; i < 12; i++) noise(a, o, t + i * 0.09, { hz: 180 + i * 25, length: 0.08, volume: 0.15 + i * 0.03 }); },
  fanfare: (a, o, t) => { notes([523, 523, 523, 698], 0.13)(a, o, t); notes([880, 784, 1046], 0.16, { length: 0.6 })(a, o, t + 0.55); },
  alert: notes([880, 660, 880], 0.11, { type: "square", volume: 0.09 }),
};

const read = (key) => { try { return JSON.parse(localStorage.getItem(key)) ?? {}; } catch { return {}; } };
const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* 覚えられないだけ */ } };

// base: 音の置き場所。`${BASE}/sfx/` のように書く。一覧（sounds.json）は、公開ファイルをまとめる時に sfx.json から作られる
// audience: 会場で映す画面なら true。同じ音があちこちから鳴らないよう、最初から鳴らすのはこの画面だけにする
// 返り値: el = ボタンと音量、turn(true か false) = 入れる・切る、chosen() = この端末で、入れるか切るかを選んだことがあるか、play(名前, { volume（gain でも同じ）, rate, delay, pan }) = 鳴らす（鳴らせたら true。delay は秒、pan は左 -1 から右 1）、stop() = 鳴っている音を全部止める、reload() = 読み込めなかった物を取り直す、on() = 入れてあるか、open() = 音が出る状態か
// synth: mp3 がない時の、このゲームだけの合成音 { 名前: (audio, out, at, rate) => {} }。なければ、sfx.json の synth で選んだ共通の合成音
export function createSfx({ base, audience = false, synth = {} }) {
  const key = `arena-sfx-${audience ? "audience" : "player"}`, saved = read(key);
  let on = typeof saved.on === "boolean" ? saved.on : audience, volume = saved.volume >= 0 && saved.volume <= 1 ? saved.volume : 0.7;
  let audio = null, master = null, duck = null, speaking = false, list = {}, loading = null;
  const buffers = new Map(), last = new Map(), live = new Map(); // live: 鳴っている音 → 名前

  /* ---------- 音の用意 ---------- */
  // 一覧や mp3 を読み込めなくても、合成音か無音になるだけで、ゲームは止めない
  let known = null, asking = false, again = false, stops = 0;
  const get = () => fetch(`${base}sounds.json`).then((r) => (r.ok ? r.json() : {})).then((x) => { list = x; }).catch(() => {}), none = () => !Object.keys(list).length;
  // 読み込んでいる途中でもう一度頼まれたら、失敗した時に取り直す。頼まれていなければ、くり返さない
  async function fetchList() { do { again = false; await get(); } while (again && none()); asking = false; }
  function ask() { if (!none()) return; if (asking) { again = true; return; } asking = true; known = fetchList(); }
  ask();
  // 前に読み込めなかった一覧と mp3 だけを、取り直す
  function reload() { ask(); if (loading) loading = loading.then(() => { loading = null; return load(); }); }
  const load = () => (loading ??= known.then(() => Promise.all(Object.entries(list).filter(([name, x]) => x.file && !buffers.has(name)).map(async ([name, x]) => {
    try { const r = await fetch(`${base}${x.file}`); if (r.ok) buffers.set(name, await audio.decodeAudioData(await r.arrayBuffer())); } catch { /* 合成音で鳴らす */ }
  }))));

  const Context = window.AudioContext ?? window.webkitAudioContext;
  const open = () => audio?.state === "running";
  // ブラウザは、画面が一度押されるまで音を出させない
  function wake() {
    if (!on || !Context) return Promise.resolve();
    if (!audio) try {
      audio = new Context(); master = audio.createGain(); duck = audio.createGain();
      master.gain.value = volume; duck.gain.value = speaking ? DUCK : 1; duck.connect(master); master.connect(audio.destination); audio.onstatechange = draw; load();
    } catch { audio = null; }
    return Promise.resolve(audio && !open() ? audio.resume() : null).catch(() => {}).then(draw);
  }
  for (const type of ["click", "keydown"]) addEventListener(type, () => { if (on && !open()) wake(); });
  addEventListener("pagehide", () => stop());
  addEventListener("arena-voice", (e) => {
    speaking = !!e.detail?.speaking;
    duck?.gain.setTargetAtTime(speaking ? DUCK : 1, audio.currentTime, speaking ? 0.04 : 0.15);
  });

  /* ---------- 操作 ---------- */
  const el = document.createElement("div"), button = document.createElement("button"), slider = document.createElement("input");
  el.className = "voice sfx"; button.type = "button"; button.className = "btn small plain";
  for (const [k, v] of Object.entries({ type: "range", min: "0", max: "100", "aria-label": "効果音の音量" })) slider.setAttribute(k, v);
  slider.value = String(Math.round(volume * 100));
  function draw() { button.textContent = on ? "🔔 効果音 ON" : "🔕 効果音 OFF"; button.setAttribute("aria-pressed", String(on)); slider.hidden = !on; }
  const save = () => write(key, { on, volume });
  // 押された時に呼ぶ（ブラウザは、押された時にしか音の出口を開けさせない）
  async function turn(next) {
    on = next; save(); draw();
    if (!on) return stop();
    const mine = stops; await wake(); await loading; if (mine === stops) play(Object.keys(list)[0]); // 入れたことが、すぐ音で分かるように。読み込む間に止められたら、鳴らさない
  }
  button.addEventListener("click", () => turn(!on));
  slider.addEventListener("input", () => { volume = Math.min(1, Math.max(0, Number(slider.value) / 100)); if (master) master.gain.value = volume; save(); });
  el.append(button, slider);

  /* ---------- 鳴らす ---------- */
  function play(name, { gain = 1, volume: loud = gain, rate = 1, delay = 0, pan = 0 } = {}) {
    const sound = Object.hasOwn(list, name) && list[name], now = performance.now() + delay * 1000;
    if (!on || !open() || document.hidden || !sound || Math.abs(now - (last.get(name) ?? -Infinity)) < (sound.every ?? GAP_MS)) return false;
    if (sound.max && [...live.values()].filter((x) => x === name).length >= sound.max) return false;
    last.set(name, now);
    try {
      const out = audio.createGain(), at = audio.currentTime + delay, side = pan ? audio.createStereoPanner?.() : null; out.gain.value = loud * (sound.volume ?? 1);
      if (side) { side.pan.value = Math.min(1, Math.max(-1, pan)); out.connect(side); side.connect(duck); } else out.connect(duck);
      const buffer = buffers.get(name); let length = 2;
      if (buffer) { const s = audio.createBufferSource(); s.buffer = buffer; s.playbackRate.value = rate; s.connect(out); s.start(at); length = buffer.duration / rate; }
      else (Object.hasOwn(synth, name) ? synth[name] : SYNTH[sound.synth] ?? SYNTH.click)(audio, out, at, rate);
      live.set(out, name); setTimeout(() => { live.delete(out); out.disconnect(); side?.disconnect(); }, (delay + length) * 1000 + 300);
      return true;
    } catch { return false; }
  }
  function stop() { stops++; for (const out of live.keys()) out.disconnect(); live.clear(); }

  draw();
  return { el, play, stop, turn, reload, on: () => on, open, chosen: () => typeof read(key).on === "boolean" };
}
