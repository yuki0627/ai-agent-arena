// 効果音を鳴らす。音の一覧は ../sfx.json、合成は synth.js、対戦中にどこで鳴らすかは track.js。
import { SYNTH } from "./synth.js";
import { h, store } from "./util.js";

// 名前: [続けて鳴らす最短の間隔（ミリ秒）, 同時に鳴る数, 音量, 長さ（ミリ秒）]。撃ち合いは控えめに、撃破と決着は大きく
const EACH = { gun: [45, 4, 0.2, 100], "gun-heavy": [55, 4, 0.26, 130], hit: [60, 3, 0.2, 90], wall: [90, 2, 0.12, 100], dash: [60, 3, 0.3, 200], whiff: [80, 2, 0.28, 200], burn: [180, 2, 0.35, 250] };
const LOUD = { boom: 0.75, blast: 0.4, missile: 0.5, out: 0.95, win: 0.8, champion: 0.85, go: 0.8, zone: 0.75, duel: 0.75, "zone-soon": 0.55, low: 0.35, tock: 0.35, item: 0.55, heal: 0.6, entry: 0.55, join: 0.4, result: 0.5 };
export const mixOf = (name) => EACH[name] ?? [120, 2, LOUD[name] ?? (name.startsWith("melee-") ? 0.8 : name.startsWith("hurt-") ? 0.42 : name.startsWith("down-") ? 0.6 : 0.6), 2600];

let ctx = null, bus = null, on = null, start = true;
const last = {}, live = {}, buttons = new Set(), KEY = "sound";
const wanted = () => on ?? start;

// 最初から鳴らすかどうか。会場では観戦画面だけにする（押せば、どの画面でも鳴らせる）。画面ごとに別々に覚える
export function soundFrom(audience, quiet) { start = !quiet; on = store.get(`${KEY}-${audience ? "audience" : quiet ? "cup" : "solo"}`); buttons.key = `${KEY}-${audience ? "audience" : quiet ? "cup" : "solo"}`; paint(); }

function wake() {
  if (!wanted()) return;
  if (!ctx) {
    const AC = window.AudioContext ?? window.webkitAudioContext; if (!AC) return;
    ctx = new AC(); bus = ctx.createGain(); bus.gain.value = 0.9; const squeeze = ctx.createDynamicsCompressor(); squeeze.threshold.value = -16; squeeze.ratio.value = 5; bus.connect(squeeze).connect(ctx.destination); // 重なった時に割れないようにする
    ctx.onstatechange = paint;
  }
  if (ctx.state !== "running") ctx.resume().then(paint, () => {});
}
// 声が流れている間は、効果音を下げる
export function duck(talking) { if (bus) bus.gain.setTargetAtTime(talking ? 0.45 : 0.9, ctx.currentTime, 0.08); }
export function play(name, { pan = 0, gain = 1 } = {}) {
  if (!wanted() || !ctx || ctx.state !== "running" || document.hidden) return false;
  const [every, most, volume, length] = mixOf(name), now = performance.now();
  if (now - (last[name] ?? -1e9) < every || (live[name] ?? 0) >= most) return false; // 重なり過ぎを防ぐ
  last[name] = now; live[name] = (live[name] ?? 0) + 1;
  const out = ctx.createGain(), side = ctx.createStereoPanner?.(); out.gain.value = volume * gain;
  if (side) { side.pan.value = Math.max(-0.8, Math.min(0.8, pan)); out.connect(side).connect(bus); } else out.connect(bus);
  try { SYNTH[name]?.(ctx, out); } catch (e) { console.error(e); }
  setTimeout(() => { live[name]--; (side ?? out).disconnect(); }, length);
  return true;
}
function paint() { for (const b of buttons) { const sounding = wanted() && ctx?.state === "running"; b.textContent = sounding ? "音 入" : wanted() ? "音を出す" : "音 切"; b.setAttribute("aria-pressed", String(sounding)); } }
export function soundButton() {
  const b = h("button", { type: "button", class: "sound", onclick: () => { on = !(wanted() && ctx?.state === "running"); store.set(buttons.key ?? KEY, on); if (on) wake(); paint(); } });
  buttons.clear(); buttons.add(b); paint(); return b;
}
// ブラウザは、画面に触るまで音を出せない。どこかを押した時に出せるようにする
addEventListener("pointerdown", (e) => { if (!e.target.closest?.(".sound")) wake(); });
addEventListener("keydown", wake);
