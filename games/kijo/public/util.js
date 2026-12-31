// 画面づくりの小さな道具。人が書いた文章は必ず文字として入れる（HTML として解釈させない）。
export function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === "class") e.className = v;
    else if (k === "value") e.value = v;
    else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? "" : v);
  }
  e.append(...present(kids));
  return e;
}
// 「条件 && 要素」と書けるように、空のものを除く
const present = (kids) => kids.flat(3).filter((x) => x != null && x !== false && x !== "");
export const fill = (e, ...kids) => e.replaceChildren(...present(kids));

// 自分たちで書いた固定の SVG だけに使う
export function svg(markup) { const t = document.createElement("template"); t.innerHTML = markup; return t.content.firstElementChild; }

let timer = 0;
export function toast(text) {
  const box = document.getElementById("toast");
  box.textContent = text; box.classList.add("show");
  clearTimeout(timer); timer = setTimeout(() => box.classList.remove("show"), 4500);
}

export async function api(path, { body, token, extra } = {}) { // extra: 足すヘッダー（部屋を作る時の、会場用の合言葉）
  let res;
  const headers = { ...extra, ...(token && { authorization: `Bearer ${token}` }), ...(body && { "content-type": "application/json" }) };
  try { res = await fetch(path, { cache: "no-store", headers, ...(body && { method: "POST", body: JSON.stringify(body) }) }); }
  catch { throw new Error("通信できませんでした。電波の状態を確かめて、もう一度押してください"); }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw Object.assign(new Error(data?.error?.message || "サーバーで問題が起きました"), { status: res.status });
  return data;
}

// この端末の保存場所。ブラウザの設定で断られる時は、触っただけで例外になる。その時は undefined（覚えないだけで、遊べる）
export const shelf = () => { try { return globalThis.localStorage; } catch { return undefined; } };
// 部屋の中の何試合目まで数えたか（seen）に、この試合を足す。もう数えてあれば null。古い結果を開き直しても、二重に数えないため
export function count(seen, room, matchNo) {
  const rows = (Array.isArray(seen) ? seen : []).filter((x) => Array.isArray(x)), old = rows.find(([id]) => id === room);
  return old?.[1] >= matchNo ? null : [...rows.filter((x) => x !== old), [room, matchNo]].slice(-300);
}

export function copyButton(label, text, cls = "btn small") {
  const b = h("button", { type: "button", class: cls }, label);
  b.addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(text); b.textContent = "コピーしました"; } catch { b.textContent = "コピーできませんでした"; }
    setTimeout(() => { b.textContent = label; }, 1800);
  });
  return b;
}

export const KIND = { human: "人", ai: "AI", program: "練習プログラム" };
export const KIND_HINT = { human: "指かマウスで、兵士を自分で動かします。", ai: "書いた作戦のとおりに、AIが5人を動かします。始まったら見守ります。", program: "作戦は選べません。決まった動きをする、やさしめの相手です。" };
export const SIDE_NAME = { blue: "青", orange: "橙" };
export const ITEM = { frag: "手榴弾", smoke: "煙幕", wall: "土のう" };

const line = 'fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"';
const ICONS = {
  shot: `<svg viewBox="0 0 32 32" aria-hidden="true"><g ${line}><path d="M3 13h20v5H13l-2 6H6l1.500-6H3zM23 14.500h6M14 18v4h4"/></g></svg>`,
  scope: `<svg viewBox="0 0 32 32" aria-hidden="true"><g ${line}><circle cx="16" cy="16" r="10"/><path d="M16 2v8M16 22v8M2 16h8M22 16h8"/></g></svg>`,
  frag: `<svg viewBox="0 0 32 32" aria-hidden="true"><g ${line}><ellipse cx="15" cy="20" rx="8" ry="9"/><path d="M12 11V7h6v4M18 8h5l3 7M7.500 18h15M7.500 23h15M15 11v18"/></g></svg>`,
  smoke: `<svg viewBox="0 0 32 32" aria-hidden="true"><g ${line}><path d="M8 24a5 5 0 0 1 0-10 7 7 0 0 1 13-3 6.500 6.500 0 0 1 3 13zM10 28.500h12"/></g></svg>`,
  wall: `<svg viewBox="0 0 32 32" aria-hidden="true"><g ${line}><rect x="3" y="19" width="12" height="7" rx="3.500"/><rect x="17" y="19" width="12" height="7" rx="3.500"/><rect x="10" y="10" width="12" height="7" rx="3.500"/></g></svg>`,
  move: `<svg viewBox="0 0 64 40" aria-hidden="true"><g ${line}><circle cx="12" cy="10" r="4"/><path d="M12 15v10m-6-6 6-2 6 2M12 25l-5 10m5-10 5 10"/><path stroke-dasharray="4 5" d="M23 24h22"/><path d="m43 18 7 6-7 6"/><circle cx="56" cy="24" r="4"/></g></svg>`,
  aim: `<svg viewBox="0 0 64 40" aria-hidden="true"><g ${line}><circle cx="32" cy="20" r="15"/><circle cx="32" cy="20" r="6"/><path d="M32 1v8M32 31v8M13 20h8M43 20h8"/></g></svg>`,
  tools: `<svg viewBox="0 0 64 40" aria-hidden="true"><g ${line}><ellipse cx="15" cy="24" rx="7" ry="8"/><path d="M12 16v-4h6v4M18 13h4l2 5"/><rect x="33" y="25" width="12" height="7" rx="3.500"/><rect x="47" y="25" width="12" height="7" rx="3.500"/><rect x="40" y="16" width="12" height="7" rx="3.500"/></g></svg>`,
  win: `<svg viewBox="0 0 64 40" aria-hidden="true"><g ${line}><path d="M20 38V4M20 5h26l-6 8 6 8H20"/></g></svg>`,
};
export const icon = (name) => svg(ICONS[name]);
