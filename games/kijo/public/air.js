// 机ごとの環境音（夜の机の雨・朝の食卓の小鳥と台所・工作台の作業場）を、つなぎ目なく流し続ける。
// 鳴らすのは共通の部品（/sfx.js）で、1回鳴らすことしかできない。だから、終わる LAP 秒前に、同じ音をもう一度重ねる。
// 音の始まりと終わりは、重ねた時に大きさが変わらない形で、出し入れしてある（../tools/make-sounds.mjs の lap）。
// 効果音のボタンと音量で一緒に変わり、実況の間も、ほかの効果音と一緒に小さくなる。
export const LONG = 24, LAP = 2; // 1回の長さと、重ねる長さ（秒）
export const AIR = { night: "air-night", breakfast: "air-breakfast", workshop: "air-workshop" };

export function createAir() {
  let next = 0, playing = null, silent = false; // next: 次に鳴らし始める時刻（ミリ秒）
  const again = () => { next = 0; playing = null; };
  // 鳴っている分を止める。止めずに忘れると、戻った時に、続きと新しい音が重なる。共通の部品は1つずつ止められないので、効果音も一緒に止まるが、離れた画面と音の止まった端末では、どれも聞こえていない
  const leave = (sfx) => { if (playing) sfx.stop(); again(); };
  return {
    leave, // 画面を離れた時に呼ぶ。戻ったら、次の tick から、はじめから鳴らす
    // mp3 がまだ読み込めていない時に、共通の部品が代わりに呼ぶ合成音。何も鳴らさず、少し後にやり直す
    synth: Object.fromEntries(Object.values(AIR).map((name) => [name, () => { silent = true; }])),
    again, // 鳴っている音を全部止めた時に呼ぶ。次の tick から、はじめから鳴らす
    // 1秒に何度か呼ぶ。desk は、いまの戦場
    tick(sfx, desk) {
      if (!sfx.on()) return again(); // 切られた時は、共通の部品がもう全部止めている
      if (!sfx.open()) return leave(sfx); // 端末が音を止めた。続きが残っていて、動き出すとまた鳴る
      if (playing && playing !== desk) leave(sfx);
      const now = performance.now(), wait = Math.max(0, next - now);
      if (wait > 1000) return;
      silent = false; if (!sfx.play(AIR[desk], { delay: wait / 1000 })) return; // 隠れたタブなどで鳴らせない時は、次の tick でやり直す
      playing = desk; next = silent ? now + 1500 : now + wait + (LONG - LAP) * 1000;
    },
  };
}
