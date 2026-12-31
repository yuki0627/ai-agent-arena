// 会場用の合言葉。司会の人が配る「会場用のURL」（/#pass=<合言葉>）を一度開くと、この端末に残り、部屋を作る時に付ける。
// # の後ろはサーバーへ送られず、記録にも残らない。読んだ後は、画面を映しても見えないよう、アドレス欄から消す。空（#pass=）で開くと忘れる。
const KEY = "arena-pass";
const box = { get() { try { return localStorage.getItem(KEY); } catch { return null; } }, set(x) { try { if (x) localStorage.setItem(KEY, x); else localStorage.removeItem(KEY); } catch { /* 残せないだけ */ } } };

// 部屋を作る通信のヘッダーに足す: fetch(url, { headers: { ...passHeader(), … } })
export const passHeader = () => { const pass = box.get(); return pass && /^[\x21-\x7e]+$/.test(pass) ? { "x-arena-pass": pass } : {}; };

export function readPass() {
  if (!location.hash.startsWith("#pass=")) return;
  let pass = ""; try { pass = decodeURIComponent(location.hash.slice(6)); } catch { /* 途中で切れた URL */ }
  box.set(pass); history.replaceState(null, "", location.pathname + location.search);
  const note = document.createElement("p"); note.className = "pass-note"; note.setAttribute("role", "status");
  note.textContent = pass ? "会場用のURLで開きました。この端末から、会場の分の部屋を作れます" : "会場用の合言葉を、この端末から消しました"; document.body.prepend(note); setTimeout(() => note.remove(), 8000);
}
