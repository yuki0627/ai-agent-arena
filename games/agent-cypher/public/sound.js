// 音。声・効果音・BGM の入切と音量は、3つのゲーム共通の「音」のパネル（/sound.js）が受け持つ。
// 効果音の一覧は ../sfx.json、ファイルは sfx/、対戦中にいつ鳴らすかは track.js。声は ElevenLabs で、作れない時や遅い時は、その文だけブラウザの声になる。
import { createSound } from "/sound.js";
import { BASE } from "./base.js";

const SCENE = { draw: "reveal", table: "reveal", result: "result", edit: "bell", vote: "bell", champion: "bell" }; // 場面が変わった時の音。優勝の音は、発表の時に鳴らす（parts.js）
const CALM = 0.55, MOOD = [0, 0.75, 0.9, 1]; // BGM の大きさ。対戦のほかの場面と、対戦の 決着・始まり・円が縮む・残り2機

let sound = null;
export const mood = (n) => sound?.bgm.level(MOOD[n]);
export const settle = () => sound?.bgm.level(CALM); // 練習が終わって、部屋の画面へ戻った時
export const play = (name, { pan = 0, gain = 1 } = {}) => !!sound && !document.hidden && sound.sfx.play(name, { volume: gain, pan: Math.max(-0.8, Math.min(0.8, pan)) });
// 画面が一度も押されていないと、ブラウザは音を出させない
export const silent = () => !navigator.userActivation?.hasBeenActive;

// loud: 最初から鳴らすか。会場では観戦画面だけ、1人で遊ぶ部屋では、その人の画面
export function soundPanel({ room, token, loud }) {
  sound = createSound({
    audience: loud, sfx: { base: `${BASE}/sfx/` }, bgm: { track: "rock" },
    voice: { hello: { id: "hello", voice: "host", text: "実況を始めます。", local: true }, get: (line, signal) => fetch(`${BASE}/api/rooms/${room}/voice/${line.id}`, { signal, headers: { authorization: `Bearer ${token}` } }) },
  });
  const { voice, sfx, bgm } = sound; let step = null, count = 0;
  return {
    el: sound.el, voice,
    end() { voice.hush(); sfx.stop(); bgm.level(0); }, // 部屋がなくなった時
    // 部屋の様子が届くたびに呼ぶ
    scene(v) {
      if (v.phase === "lobby" && step === v.step && v.count > count) play("join");
      if (step !== null && step !== v.step && SCENE[v.phase]) play(SCENE[v.phase]);
      if (step !== v.step && v.phase !== "battle") bgm.level(CALM); // 対戦の間は、arena.js が mood で変える
      step = v.step; count = v.count;
    },
  };
}
