// 音の入口。声・効果音・BGM の3つを作り、入切と音量を1つの「音」のパネルにまとめる。使い方は CONTRIBUTING.md の「音を付ける」。
import { createBgm } from "./bgm.js";
import { createSfx } from "./sfx.js";
import { createVoice } from "./voice.js";

// audience: 会場で映す画面なら true。最初から鳴るのは、この画面だけ
// voice・sfx・bgm: それぞれの部品に渡す設定。voice を省くと、声なし
// 返り値: el = 「音」のボタンとパネル、voice・sfx・bgm = それぞれの部品、close() = パネルを閉じる（見せ場や自分の番で、画面を隠さないため）、pause() = いまの音を止め、BGM は resume() まで始めない、resume() = 読み込めなかった物を取り直して、BGM をまた始める、end() = 部屋に入れなくなった時に全部止める（もう始めない）
export function createSound({ audience = false, voice: voiceOptions = null, sfx: sfxOptions, bgm: bgmOptions = {} }) {
  if (!document.querySelector('link[href="/sound.css"]')) document.head?.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href: "/sound.css" }));
  const voice = voiceOptions && createVoice({ audience, ...voiceOptions }), sfx = createSfx({ audience, ...sfxOptions }), bgm = createBgm({ audience, ...bgmOptions });
  const parts = [voice, sfx, bgm].filter(Boolean), node = (tag, className, text) => { const x = document.createElement(tag); x.className = className; if (text) x.textContent = text; return x; };
  const el = node("details", "sound"), head = node("summary", "btn small plain"), panel = node("div", "sound-panel"), note = node("p", "note", "選んだ内容は、次に開いた時も残ります。");
  panel.append(...parts.map((x) => x.el), note); el.append(head, panel);
  // どれかを入れてあるのに、ブラウザがまだ音を止めている時は、押せば鳴ると分かるようにする
  function draw() {
    const on = parts.filter((x) => x.on()), shut = on.length > 0 && !on.some((x) => x.open());
    const text = !on.length ? "🔇 音 OFF" : shut ? "🔈 画面を押すと音が出ます" : "🔊 音"; if (head.textContent !== text) head.textContent = text;
    el.classList.toggle("shut", shut);
  }
  for (const type of ["click", "keydown", "change"]) addEventListener(type, () => { draw(); setTimeout(draw, 300); });
  addEventListener("click", (e) => { if (el.open && !el.contains(e.target)) el.open = false; });
  addEventListener("keydown", (e) => { if (e.key === "Escape" && el.open) { el.open = false; head.focus(); } });
  addEventListener("visibilitychange", () => setTimeout(draw, 300)); // スマホは、裏に回ると音の出口を閉じることがある
  // 開いたまま忘れると、ゲームの画面を隠し続ける。しばらく触らなければ閉じる
  let idle = 0; const close = () => { el.open = false; }, touch = () => { clearTimeout(idle); if (el.open) idle = setTimeout(close, 12000); };
  for (const type of ["toggle", "input", "click", "keydown"]) el.addEventListener(type, touch);
  draw();
  return { el, voice, sfx, bgm, close, pause() { voice?.hush(); sfx.stop(); bgm.pause(); }, resume() { sfx.reload(); bgm.resume(); draw(); }, end() { voice?.hush(); sfx.stop(); bgm.end(); } };
}
