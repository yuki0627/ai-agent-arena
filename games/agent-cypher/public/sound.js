// 効果音。音の素材は使わず、その場で合成する。
import { h, store } from "./util.js";
let ctx = null, out = null, noise = null, on = store.get("sound") !== false;
const last = {};

function wake() {
  if (!on) return;
  if (!ctx) {
    const AC = window.AudioContext ?? window.webkitAudioContext; if (!AC) return;
    ctx = new AC(); out = ctx.createDynamicsCompressor(); const g = ctx.createGain(); g.gain.value = 0.55; out.connect(g).connect(ctx.destination);
    noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === "suspended") ctx.resume().then(paint, () => {});
}
const env = (vol, at, len) => { const g = ctx.createGain(); g.gain.setValueAtTime(vol, at); g.gain.exponentialRampToValueAtTime(0.0008, at + len); g.connect(out); return g; };
function tone(type, from, to, len, vol, delay = 0) { const at = ctx.currentTime + delay, o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(from, at); o.frequency.exponentialRampToValueAtTime(to, at + len); o.connect(env(vol, at, len)); o.start(at); o.stop(at + len); }
function hiss(kind, from, to, len, vol, delay = 0, q = 0.8) { const at = ctx.currentTime + delay, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(); s.buffer = noise; s.loop = true; f.type = kind; f.Q.value = q; f.frequency.setValueAtTime(from, at); f.frequency.exponentialRampToValueAtTime(to, at + len); s.connect(f).connect(env(vol, at, len)); s.start(at, Math.random()); s.stop(at + len); }

const SOUND = {
  gun() { tone("square", 720, 160, 0.07, 0.1); hiss("highpass", 2500, 1200, 0.05, 0.12); },
  missile() { hiss("bandpass", 500, 2600, 0.5, 0.4, 0, 1.5); tone("sawtooth", 110, 300, 0.4, 0.12); },
  dash() { hiss("bandpass", 900, 3600, 0.16, 0.22, 0, 2); },
  punch() { tone("sine", 190, 42, 0.2, 0.85); hiss("lowpass", 2400, 300, 0.12, 0.6); tone("square", 90, 40, 0.09, 0.2); },
  whiff() { hiss("bandpass", 1800, 600, 0.12, 0.14, 0, 2); },
  tick() { hiss("bandpass", 3600, 1800, 0.04, 0.14, 0, 3); },
  boom() { tone("sine", 130, 30, 0.55, 0.9); hiss("lowpass", 1800, 90, 0.6, 0.7); },
  overheat() { hiss("highpass", 5200, 2200, 0.9, 0.22); tone("sawtooth", 420, 90, 0.4, 0.09); },
  heal() { [523, 659, 784, 1047].forEach((f, i) => tone("triangle", f, f, 0.22, 0.24, i * 0.07)); },
  item() { [784, 1047].forEach((f, i) => tone("triangle", f, f, 0.18, 0.18, i * 0.1)); },
  out() { tone("sine", 95, 24, 1.1, 1); hiss("lowpass", 3200, 60, 1.1, 0.9); tone("sawtooth", 300, 40, 0.6, 0.18, 0.05); },
  zone() { for (const d of [0, 0.3, 0.6]) { tone("square", 440, 440, 0.12, 0.12, d); tone("square", 330, 330, 0.12, 0.12, d + 0.13); } },
  slam() { tone("sine", 150, 38, 0.22, 0.7); hiss("lowpass", 1500, 200, 0.16, 0.35); },
  count() { tone("square", 440, 440, 0.12, 0.2); },
  go() { tone("square", 880, 880, 0.4, 0.22); tone("sine", 110, 40, 0.5, 0.6); },
  win() { [392, 523, 659, 784, 1047].forEach((f, i) => { tone("triangle", f, f, i === 4 ? 1.1 : 0.2, 0.3, i * 0.12); tone("square", f / 2, f / 2, i === 4 ? 0.9 : 0.16, 0.08, i * 0.12); }); },
};
export function play(name) {
  if (!on || !ctx || ctx.state !== "running" || document.hidden) return;
  const now = ctx.currentTime; if (now - (last[name] ?? -1) < (name === "gun" || name === "tick" ? 0.045 : 0.03)) return; // 重なり過ぎを防ぐ
  last[name] = now; SOUND[name]();
}
const buttons = new Set();
function paint() { for (const b of buttons) { const live = on && ctx?.state === "running"; b.textContent = live ? "音 入" : on ? "音を出す" : "音 切"; b.setAttribute("aria-pressed", String(live)); } }
export function soundButton() {
  const b = h("button", { type: "button", class: "sound", onclick: () => { on = !(on && ctx?.state === "running"); store.set("sound", on); if (on) wake(); paint(); } });
  buttons.add(b); paint(); return b;
}
// ブラウザは、画面に触るまで音を出せない。どこかを押した時に出せるようにする
addEventListener("pointerdown", (e) => { if (!e.target.closest?.(".sound")) wake(); });
addEventListener("keydown", wake);
