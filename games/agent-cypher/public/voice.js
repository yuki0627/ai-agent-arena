// 実況の読み上げ。いまはブラウザの声で鳴らす。
// 3つのゲーム共通の部品（/voice.js、ElevenLabs の声）と同じ形にしてあるので、後でこのファイルごと入れ替えられる。
//   play(lines, { cut }): 新しい文を順番に読む。前の合図で読み残した文は捨てる。cut なら、いまの文も止める
//   hush(): 止める / el: 入切のボタン
// 会場のあちこちから同じ声が出ないよう、最初から鳴らすのは観戦画面（audience）だけ
import { h, store } from "./util.js";

const synth = () => (typeof window.SpeechSynthesisUtterance === "function" ? window.speechSynthesis : null);
// 1つの文を読む。声を差し替える時は、ここを変える。返り値は途中で止める関数。done は必ず1回だけ呼ぶ
function speak({ text }, done) {
  const s = synth(); let over = false;
  const end = () => { if (!over) { over = true; clearTimeout(timer); done(); } }, halt = () => { try { s?.cancel(); } catch { /* 止めるものがない */ } end(); };
  const timer = setTimeout(halt, 1500 + [...text].length * 300); // 終わりの知らせが来ないブラウザがある
  if (!s) { setTimeout(end); return halt; }
  try { const u = new window.SpeechSynthesisUtterance(text); Object.assign(u, { lang: "ja-JP", rate: 1.2, pitch: 1, onend: end, onerror: end }); s.speak(u); } catch { setTimeout(end); }
  return halt;
}

export function createVoice({ audience = false }) {
  const key = `voice-${audience ? "audience" : "other"}`, saved = store.get(key);
  let on = typeof saved === "boolean" ? saved : audience, queue = [], stop = null, busy = false;
  // ブラウザは、画面が一度押されるまで声を出させない
  let touched = navigator.userActivation?.hasBeenActive ?? false;
  const next = () => { stop = null; const line = queue.shift(); busy = !!line; if (line) stop = speak(line, next); };
  const hush = () => { queue = []; stop?.(); };
  const el = h("button", { type: "button", class: "sound voice" });
  const paint = () => { el.textContent = !on ? "実況 切" : touched ? "実況 入" : "実況を出す"; el.setAttribute("aria-pressed", String(on && touched)); };
  el.addEventListener("click", () => { on = !(on && touched); touched = true; store.set(key, on); if (on) play([{ id: "hello", voice: "host", text: "実況を始めます。" }], { cut: true }); else hush(); paint(); });
  const touch = (e) => { if (e.target.closest?.(".voice")) return; touched = true; paint(); };
  for (const type of ["click", "keydown"]) addEventListener(type, touch);
  addEventListener("pagehide", hush); document.addEventListener("visibilitychange", () => { if (document.hidden) hush(); });
  function play(lines, { cut = false } = {}) {
    if (!on || !touched || !synth()) return false;
    if (cut) hush();
    queue = [...lines]; if (!busy) next();
    return true;
  }
  paint(); return { el, play, hush };
}
