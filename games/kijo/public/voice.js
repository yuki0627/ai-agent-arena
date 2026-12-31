// 実況の読み上げ。いまはブラウザの声で鳴らす。
// 共通の声の部品（/voice.js）が main に入ったら、この createVoice をそちらに差し替える。
// 使い方をそろえてあるので、呼ぶ側は変えなくてよい: el = 入切ボタン、play(lines, { cut }) = 順番に読む、hush() = 止める
import { h } from "./util.js";

const STALE_MS = 1200; // 前の文を待つうちに、これより古くなった文は読まない（サーバーで待つ2秒は別）
const synth = window.SpeechSynthesisUtterance ? window.speechSynthesis : null;

// audience: 観戦画面なら true。会場で同じ声があちこちから鳴らないよう、最初から鳴らすのは観戦画面だけにする
export function createVoice({ audience = false } = {}) {
  let on = audience, touched = !!navigator.userActivation?.hasBeenActive, queue = [], current = null, timer = 0;
  // 入切を覚えておくのは観戦画面だけ。対戦する画面は、開くたびに切った状態から始める
  const KEY = "kijo-voice-audience";
  if (audience) try { on = JSON.parse(localStorage.getItem(KEY)) ?? true; } catch { /* 覚えられないだけ */ }

  const el = h("button", { type: "button", class: "mute", hidden: !synth, onclick: () => {
    on = !on; draw();
    if (audience) try { localStorage.setItem(KEY, JSON.stringify(on)); } catch { /* 覚えられないだけ */ }
    if (!on) hush();
  } });
  // ブラウザは、画面が一度押されるまで声を出させない
  function draw() { el.textContent = !on ? "実況 切" : touched ? "実況 入" : "画面を押すと実況が出ます"; el.setAttribute("aria-pressed", String(on)); }
  for (const type of ["pointerup", "keyup"]) addEventListener(type, () => { if (!touched) setTimeout(() => { touched = true; draw(); }); });
  addEventListener("pagehide", () => hush());

  function next() {
    clearTimeout(timer); current = null;
    queue = queue.filter((q) => performance.now() - q.at < STALE_MS);
    const line = queue.shift()?.line;
    if (!line) return;
    const u = (current = new SpeechSynthesisUtterance(line.text)), done = () => { if (current === u) next(); };
    Object.assign(u, { lang: "ja-JP", rate: 1.15, onend: done, onerror: done });
    // 終わりの通知が来ないブラウザがある。読み終わるはずの時刻を過ぎたら、次へ進む
    timer = setTimeout(() => { if (current === u) { synth.cancel(); done(); } }, 1500 + line.text.length * 300);
    synth.speak(u);
  }
  // 新しい場面の文。前の場面で読み残した文は捨てる。cut なら、読んでいる途中の文も止める
  function play(lines, { cut = false } = {}) {
    if (!synth || !on || !touched) return false;
    if (cut) hush();
    queue = lines.map((line) => ({ line, at: performance.now() }));
    if (!current) next();
    return true;
  }
  function hush() { queue = []; clearTimeout(timer); if (current) { current = null; synth.cancel(); } }

  draw();
  return { el, play, hush };
}
