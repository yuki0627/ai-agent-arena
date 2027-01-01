// 画面づくりの小さな道具。人が書いた文章は必ず文字として入れる（HTML として解釈させない）。
import { passHeader } from "/pass.js";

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
  const box = document.getElementById("toast"); box.textContent = text; box.classList.add("show");
  clearTimeout(timer); timer = setTimeout(() => box.classList.remove("show"), 4500);
}

export const keys = (token, seat) => ({ authorization: `Bearer ${token}`, ...(seat && { "x-arena-seat": seat }) });
// token は部屋の鍵。URL に載せると記録に残るので、Authorization ヘッダーで送る。会場用の合言葉は、部屋を作る時だけ付ける。
// seat は、対戦する人の手元の画面だけが付ける、端末の番号（live.js）
export async function api(path, body, token, seat) {
  let res;
  const headers = token ? keys(token, seat) : body !== undefined && /\/api\/(rooms|watch)$/.test(path) ? passHeader() : {};
  try {
    res = await fetch(path, body === undefined ? { cache: "no-store", headers } : { method: "POST", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify(body) });
  } catch { throw new Error("通信できませんでした。電波の状態を確かめて、もう一度押してください"); }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw Object.assign(new Error(data?.error?.message || "サーバーで問題が起きました"), { status: res.status });
  return data;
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
export const bidText = (b) => `${b.face}が${b.count}個以上`;
export const percent = (p) => (p >= 1 ? "100%" : p <= 0 ? "0%" : Math.max(1, Math.min(99, Math.round(p * 100))) + "%");
export const seconds = (ms) => { const s = Math.round(ms / 1000); return s < 60 ? `${s}秒` : `${Math.floor(s / 60)}分${String(s % 60).padStart(2, "0")}秒`; };
