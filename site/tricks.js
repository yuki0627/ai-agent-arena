// 「仕掛け」のオン・オフ。3つのゲームで共通に使う。使い方は CONTRIBUTING.md の「仕掛けを付ける」。
// ゲームは、仕掛けの一覧を1つ書く。画面とサーバーの両方が、同じ一覧とこのファイルを読む（サーバーでも動くよう、読み込んだだけでは画面に触らない）。
//   [{ id: "cups", name: "カップを1つずつ開ける", note: "どんな仕掛けか", on: true, rule: false, not: ["shadow"] }]
//   on = 最初の設定。rule = 勝ち負けやルールが変わる物（最初はオフにし、オンの時は試合の前に全員へ知らせる）。not = 一緒に使えない物
// 部屋が持つ値は { cups: true, … } の形

export const startOf = (list) => Object.fromEntries(list.map((x) => [x.id, x.on === true]));

// now に patch（変えたい物だけ）を重ねた値を返す。一緒に使えない物は、後から入れた方を残す。形が正しくなければ null。
// 一覧に後から足した仕掛けは最初の設定になり、なくした仕掛けは消える
export function mergeTricks(list, now, patch = {}) {
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) return null;
  const next = startOf(list); for (const id of Object.keys(next)) if (typeof now?.[id] === "boolean") next[id] = now[id];
  for (const [id, on] of Object.entries(patch)) {
    if (!Object.hasOwn(next, id) || typeof on !== "boolean") return null;
    next[id] = on; if (on) for (const other of clashes(list, id)) next[other] = false;
  }
  return next;
}
const clashes = (list, id) => list.filter((x) => x.id !== id && (x.not?.includes(id) || list.find((y) => y.id === id).not?.includes(x.id))).map((x) => x.id);

// オンになっている、ルールの変わる仕掛け。試合の前に、全員の画面へ出す
export const changedRules = (list, value) => list.filter((x) => x.rule && value?.[x.id]);

/* ---------- 画面 ---------- */
const node = (tag, className, text) => { const x = document.createElement(tag); if (className) x.className = className; if (text) x.textContent = text; return x; };
const style = () => { if (!document.querySelector('link[href="/tricks.css"]')) document.head?.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href: "/tricks.css" })); };
const recall = (key) => { try { return JSON.parse(localStorage.getItem(`arena-tricks-${key}`)); } catch { return null; } };

// 設定の欄。閉じたままでも、最初の設定で始められる
// value: いまの値。省くと、この端末で前に選んだ値（なければ最初の設定）
// key: 選んだ値を覚える名前（ゲームの id）。onchange(patch): 変えた物だけが届く
// 返り値: el、value() = いまの値、update(value) = サーバーの値に合わせる
export function createTricks({ list, value, key, onchange = () => {} }) {
  style();
  let now = mergeTricks(list, value ?? recall(key)) ?? startOf(list);
  const el = node("details", "tricks"), head = node("summary"), rows = node("ul"), boxes = new Map();
  for (const x of list) {
    const row = node("li"), label = node("label"), box = node("input"), text = node("span"); box.type = "checkbox"; boxes.set(x.id, box);
    text.append(node("strong", "", x.name), ...(x.rule ? [node("em", "", "ルールが変わる")] : []), node("small", "", x.note + (clashes(list, x.id).length ? `（「${clashes(list, x.id).map((id) => list.find((y) => y.id === id).name).join("」「")}」とは、どちらか片方）` : "")));
    box.addEventListener("change", () => {
      const before = now; now = mergeTricks(list, now, { [x.id]: box.checked }); draw();
      if (key) try { localStorage.setItem(`arena-tricks-${key}`, JSON.stringify(now)); } catch { /* 覚えられないだけ */ }
      onchange(Object.fromEntries(Object.entries(now).filter(([id, on]) => before[id] !== on)));
    });
    label.append(box, text); row.append(label); rows.append(row);
  }
  function draw() {
    for (const [id, box] of boxes) box.checked = now[id];
    const on = list.filter((x) => now[x.id]); head.textContent = `✨ 仕掛け ${on.length ? on.map((x) => x.name).join("、") : "なし"}`;
  }
  el.append(head, rows); draw();
  return { el, value: () => ({ ...now }), update(latest) { now = mergeTricks(list, latest) ?? now; draw(); } };
}

// 試合の前に全員へ見せる「今日の特別ルール」。ルールの変わる仕掛けがなければ null
export function ruleNotice(list, value) {
  const on = changedRules(list, value); if (!on.length) return null;
  style(); const el = node("section", "tricks-rule"); el.append(node("h3", "", "今日の特別ルール"), ...on.map((x) => { const p = node("p"); p.append(node("strong", "", x.name), ` ${x.note}`); return p; }));
  return el;
}
