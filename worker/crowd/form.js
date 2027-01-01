// 観客席に渡す物の形。書き間違いは、試合中に「観客がいない」と取り違えないよう、呼んだ所ですぐに例外にする。
export const LIMITS = { people: 300, sockets: 400, name: 10, title: 40, label: 16, text: 60, options: 24, words: 6, message: 300 };
const ID = /^[\w-]{1,32}$/;

// 制御文字と、文字の並ぶ向きを変える文字を除く
export const cut = (text, max) => [...String(text ?? "").replace(/[\u202a-\u202e\u2066-\u2069]/g, "").replace(/[\p{Cc}\s]+/gu, " ").trim()].slice(0, max).join("");

export function idOf(id) {
  if (!ID.test(id)) throw new TypeError(`観客席: id は英数字・_・- の32文字までです（${id}）`);
  return String(id);
}
export function optionsOf(list) {
  if (!Array.isArray(list) || !list.length || list.length > LIMITS.options) throw new TypeError(`観客席: options は1〜${LIMITS.options}個の配列です`);
  const out = list.map((x) => ({ id: idOf(x.id), label: cut(x.label, LIMITS.label) || String(x.id), ...(x.note && { note: cut(x.note, LIMITS.text) }), ...(/^#[0-9a-f]{6}$/i.test(x.color) && { color: x.color }) }));
  if (new Set(out.map((x) => x.id)).size !== out.length) throw new TypeError("観客席: options の id が重なっています");
  return out;
}

export function pollOf({ id, title, note = "", options, ms = null, points = false, secret = true, stay = false, except = [], only = null, by = null, before = null, mark = null }) {
  if (ms !== null && !(ms > 0)) throw new TypeError("観客席: ms は0より大きい数です");
  if (only !== null && !Array.isArray(only)) throw new TypeError("観客席: only は who の配列です");
  if (before !== null && !Number.isFinite(before)) throw new TypeError("観客席: before は時刻（Date.now() の値）です");
  return { id: idOf(id), title: cut(title, LIMITS.title), note: cut(note, LIMITS.text), options: optionsOf(options), ms, by, before, mark: mark === null ? null : String(mark), points: !!points, secret: secret !== false, slot: stay ? "stay" : "now", except: except.map(String), only: only && only.map(String) };
}
export function padOf(pad) {
  if (!pad) return null;
  const words = (pad.words ?? ["応援する"]).map((x) => cut(x, LIMITS.label));
  if (!words.length || words.length > LIMITS.words || words.some((x) => !x)) throw new TypeError(`観客席: words は1〜${LIMITS.words}個の短い言葉です`);
  if (pad.of != null && pad.start != null) throw new TypeError("観客席: of と start は、どちらか1つだけです（of は選んだ相手に固定、start は選んだ相手から始めて、後で替えられる）");
  // start と carry は、書いた時だけ画面へ送る。書かなければ、応援先は端末が覚え、次の声援にも同じ id の相手がいれば続く
  const more = { ...(pad.start != null && { start: idOf(pad.start) }), ...((pad.start != null || pad.carry === false) && { carry: false }) };
  return { id: idOf(pad.id), title: cut(pad.title, LIMITS.title), options: optionsOf(pad.options), words, of: pad.of == null ? null : idOf(pad.of), except: (pad.except ?? []).map(String), ...more };
}
