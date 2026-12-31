// 効果音と曲。音の一覧は ../sfx.json、音のファイルがない時の合成は synth.js、対戦中にいつ鳴らすかは track.js、曲は music.js。
// 鳴らす・音量・入切は、3つのゲーム共通の部品（/sfx.js）が受け持つ。声の間に下げるのも、共通の部品がする。
import { createSfx } from "/sfx.js";
import { BASE } from "./base.js";
import { createMusic } from "./music.js";
import { SYNTH } from "./synth.js";
import { h } from "./util.js";

// 名前: [続けて鳴らす最短の間隔（ミリ秒）, 同時に鳴る数, 長さ（ミリ秒）]。書いていない音は OTHER。撃ち合いで音が埋まらないようにする
const EACH = { gun: [90, 2, 180], "gun-heavy": [90, 2, 220], hit: [100, 2, 150], wall: [140, 1, 150], dash: [120, 2, 300], whiff: [150, 1, 300], burn: [250, 1, 400] }, OTHER = [130, 2, 1200];
const SCENE = { draw: "reveal", table: "reveal", result: "result", edit: "bell", vote: "bell", champion: "champion" }; // 場面が変わった時の音
const MUSIC = { battle: "battle", champion: null }; // 書いていない場面は lobby

let sfx = null, music = null;
const last = {}, live = {};
export const mood = (n) => music?.layer(n); // 戦いの曲の厚さ。0 = 決着、1 = 始まり、2 = 円が縮む、3 = 残り2機
export function play(name, { pan = 0, gain = 1 } = {}) {
  if (!sfx || document.hidden) return false;
  const [every, most, length] = EACH[name] ?? OTHER, now = performance.now();
  if (now - (last[name] ?? -1e9) < every || (live[name] ?? 0) >= most) return false;
  if (!sfx.play(name, { volume: gain, pan: Math.max(-0.8, Math.min(0.8, pan)) })) return false;
  last[name] = now; live[name] = (live[name] ?? 0) + 1; setTimeout(() => { live[name]--; }, length);
  return true;
}
// 画面が一度も押されていないと、ブラウザは音を出させない
export const silent = () => !navigator.userActivation?.hasBeenActive;

// loud: 最初から鳴らすか。会場では観戦画面だけ、1人で遊ぶ部屋では、その人の画面
export function soundPanel(loud) {
  sfx = createSfx({ base: `${BASE}/sfx/`, audience: loud, synth: SYNTH });
  music = createMusic(); const state = () => { const on = sfx.el.querySelector("button")?.getAttribute("aria-pressed") === "true"; return on ? Number(sfx.el.querySelector("input")?.value ?? 70) / 100 : 0; };
  let step = null, count = 0, song = "lobby"; const sync = () => music.set(loud ? song : null, state());
  for (const type of ["click", "keydown", "input"]) addEventListener(type, () => setTimeout(sync)); // 入切と音量を、曲にも合わせる
  return {
    el: h("div", { class: "sounds" }, sfx.el),
    end() { song = null; sync(); sfx.stop(); }, // 部屋がなくなった時
    // 部屋の様子が届くたびに呼ぶ
    scene(v) {
      if (v.phase === "lobby" && step === v.step && v.count > count) play("join");
      if (step !== null && step !== v.step && SCENE[v.phase]) play(SCENE[v.phase]);
      step = v.step; count = v.count; song = v.phase in MUSIC ? MUSIC[v.phase] : "lobby"; sync();
    },
  };
}
