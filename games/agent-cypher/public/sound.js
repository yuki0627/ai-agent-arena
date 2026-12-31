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

// 音の道具を作る。部屋の番号と鍵は、seat に後から入れられる。共通の部品は片付けられないので、1つの画面で1回だけ作る
let ready = null; // 入口で先に作って、まだ部屋の画面に渡していない物
function make(loud) {
  const seat = {};
  sound = createSound({
    audience: loud, sfx: { base: `${BASE}/sfx/` }, bgm: { track: "rock" },
    voice: { hello: { id: "hello", voice: "host", text: "実況を始めます。", local: true }, get: (line, signal) => fetch(`${BASE}/api/rooms/${seat.room}/voice/${line.id}`, { signal, headers: { authorization: `Bearer ${seat.token}` } }) },
  });
  return seat;
}
// 「すぐ遊ぶ」を押した瞬間（通信を待つ前）に呼ぶ。共通の部品はこの押した合図で音の出口を開ける。部屋を開くまで、曲は聞こえない大きさにする
export function prepareSound() { if (ready) sound.resume(); else ready = make(true); sound.bgm.level(0); }
// 部屋を作れなかった時に呼ぶ。曲を止めて道具は取っておき、もう一度押した時に続きから使う。押すたびに作ると、画面に登録した処理が増え続ける
export function restSound() { sound?.pause(); }

// loud: 最初から鳴らすか。会場では観戦画面だけ、1人で遊ぶ部屋では、その人の画面
export function soundPanel({ room, token, loud }) {
  const early = !!ready, seat = ready ?? make(loud); ready = null; Object.assign(seat, { room, token });
  const { voice, bgm } = sound; let step = null, count = 0; if (early) bgm.level(1);
  return {
    el: sound.el, voice,
    end() { sound?.end(); }, // 部屋がなくなった時
    // 部屋の様子が届くたびに呼ぶ
    scene(v) {
      if (v.phase === "lobby" && step === v.step && v.count > count) play("join");
      bgm.suggest?.(v.cup && (v.match?.stage === "決勝" || ["vote", "champion"].includes(v.phase)) ? "trance" : null); // 決勝と表彰は、別の曲にする
      if (step !== null && step !== v.step && SCENE[v.phase]) play(SCENE[v.phase]);
      if (step !== v.step && v.phase !== "battle") bgm.level(CALM); // 対戦の間は、arena.js が mood で変える
      step = v.step; count = v.count;
    },
  };
}
