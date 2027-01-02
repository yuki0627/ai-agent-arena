// 画面を組み立てる小さな道具。人が書いた文は必ず文字として入れる（HTML として解釈しない）。
import { BASE } from "./base.js";

export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "vars") for (const [n, x] of Object.entries(v)) el.style.setProperty(`--${n}`, x);
    else if (k in el && typeof v !== "string") el[k] = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  el.append(...kids.flat(9).filter((x) => x !== null && x !== undefined && x !== false));
  return el;
}
export const art = (name) => `${BASE}/art/${name}.webp`;
export const COLORS = ["#e8431a", "#4460d8", "#ffcf24", "#5fbf8a"]; // 出場順の色
export const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

let timer;
export function toast(text) {
  const el = document.getElementById("toast"); el.textContent = text; el.classList.add("on");
  clearTimeout(timer); timer = setTimeout(() => el.classList.remove("on"), 4500);
}

export class ApiError extends Error { constructor(code, message) { super(message); this.code = code; } }
export async function call(method, path, token, body, more = {}) {
  let res, data;
  try {
    res = await fetch(BASE + path, { method, headers: { ...(token && { authorization: `Bearer ${token}` }), ...(body && { "content-type": "application/json" }), ...more }, body: body && JSON.stringify(body) });
    data = await res.json();
  } catch { throw new ApiError("network", "通信できませんでした。電波を確かめて、もう一度押してください"); }
  if (!res.ok) throw new ApiError(data.error?.code, data.error?.message ?? "うまくいきませんでした。ページを読み込み直して、もう一度押してください");
  return data;
}
export const pageUrl = (role, room, token) => `${BASE}/${role}/${room}#${token}`;

// 使えない設定のブラウザでも、画面は止めない
export const store = {
  get(key) { try { return JSON.parse(localStorage.getItem(`agent-cypher:${key}`)); } catch { return null; } },
  del(key) { try { localStorage.removeItem(`agent-cypher:${key}`); } catch { /* もともと覚えていない */ } },
  set(key, value) { try { localStorage.setItem(`agent-cypher:${key}`, JSON.stringify(value)); } catch { /* 覚えないだけ */ } },
};

// ボタンを押している間は二度押しさせず、失敗は画面の下に出す
export function button(label, cls, run) {
  const b = h("button", { type: "button", class: `btn ${cls}` }, label);
  b.addEventListener("click", async () => { if (b.disabled) return; b.disabled = true; try { await run(b); } catch (e) { toast(e instanceof ApiError ? e.message : "うまくいきませんでした。ページを読み込み直して、もう一度押してください"); if (!(e instanceof ApiError)) console.error(e); } finally { b.disabled = false; } });
  return b;
}

// サーバーに合わせた時計。サーバーとの時刻の差を、ありえる範囲（low〜high）で持ち、知らせが届くたびに狭める
//   サーバーが now を書いたのは、必ず、こちらが受け取るより前で、問い合わせた時（sent）より後。だから差は「now - 受け取った時刻」以上、「now - sent」以下になる
//   WebSocket の知らせは、いつ送られたか分からないので、下の端だけを決める
//   こちらの時刻は、ページを開いてからの経過（local）で数える。端末の時計（Date）だと、途中で変えられた時に再生が飛び、終わった掛け声がまた出たり、勝者の画面のまま止まったりする
//   前の範囲と合わない時は、端末が休んでいて経過が遅れたか、サーバーの時計が変わっている。新しい範囲の、近い方の端へ移す
//   範囲が狭まると、真ん中が前より小さくなることがある（最初の問い合わせの行きが遅かった時など）。戻すと、終わった掛け声がまた出るので、一度見せた時刻（shown）より前は返さず、追いつくまで止めて待つ
//   サーバーの時計が JUMP より大きく戻った時だけは、戻して合わせ直す。待つと、その分だけ画面が止まってしまう
const JUMP = 1000, local = () => performance.now();
function serverClock() {
  let low = -Infinity, high = Infinity, skew = 0, shown = -Infinity;
  return {
    now: () => (shown = Math.max(shown, local() + skew)),
    sync(now, sent) { // sent は、問い合わせを送った時の local()
      const from = now - local(), to = sent === undefined ? Infinity : now - sent, fit = (x) => Math.min(to, Math.max(from, x));
      if (to < low - JUMP) shown = -Infinity;
      low = fit(low); high = fit(high); skew = high === Infinity ? low : (low + high) / 2;
    },
  };
}

// 部屋とのつながり。様子が変わるたびに onView を呼ぶ。切れたら自分でつなぎ直す
export function joinRoom(room, token, onView, onEnd, onSay = () => {}, onWords = () => {}) {
  let ws, tries = 0, view = null, ended = false; const clock = serverClock();
  // sent は、問い合わせを送った時刻。サーバーから送られてきた知らせでは省く
  const got = (v, sent) => {
    if (ended) return; clock.sync(v.now, sent);
    if (view && v.rev < view.rev) return;
    view = v; onView(v);
  };
  // 入れなくなった席は忘れる。残すと、QRコードを読み直しても古い席へ送られ、参加し直せない
  const forget = () => { if (store.get(`seat:${room}`) === token) store.del(`seat:${room}`); };
  // 部屋が終わったら、問い合わせも、つなぎ直しも止める
  const over = (why, hint) => { if (ended) return; ended = true; timers.forEach(clearInterval); removeEventListener("visibilitychange", seen); ws?.close(); forget(); onEnd(why, hint); };
  const seen = () => { if (!document.hidden) api.refresh().catch(() => {}); }, timers = [];
  const fail = (e) => { if (["no_room", "bad_token"].includes(e.code)) over(e.message); else throw e; };
  const api = {
    now: clock.now,
    get view() { return view; },
    async refresh() { if (ended) return; const at = local(); try { const { view: v } = await call("GET", `/api/rooms/${room}/state`, token); got(v, at); } catch (e) { fail(e); } },
    async post(action, body = {}) { const at = local(); try { const d = await call("POST", `/api/rooms/${room}/${action}`, token, body); got(d.view, at); return d; } catch (e) { if (e.code === "stale") api.refresh().catch(() => {}); return fail(e); } },
    run: (action, body = {}) => api.post(action, { step: view.step, ...body }), // 進行の操作には、いま見ている場面の番号を付ける
    record: (no) => call("GET", `/api/rooms/${room}/record/${no}`, token),
  };
  const open = () => {
    if (ended) return;
    ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}${BASE}/ws/rooms/${room}`);
    ws.onopen = () => { tries = 0; ws.send(`auth ${token}`); document.body.classList.remove("offline"); };
    ws.onmessage = (e) => { if (e.data === "pong") return; const d = JSON.parse(e.data); if (d.type === "say") { if (view?.step === d.step && !document.hidden) onSay(d); } else if (d.type === "words") { if (view?.step === d.step) onWords(d); } else got(d.view); };
    ws.onclose = (e) => {
      if (e.code === 4001) return over("参加が取り消されました", "間違いの時は、もう一度QRコードを読み取ると参加し直せます。");
      if (e.code === 4004) return over("この部屋は期限が切れました", "ゲームの入口から、新しい部屋を作ってください。");
      if (ended) return;
      document.body.classList.add("offline");
      setTimeout(() => { open(); api.refresh().catch(() => {}); }, Math.min(8000, 500 * 2 ** tries++));
    };
  };
  timers.push(setInterval(() => { if (ws?.readyState === 1) ws.send("ping"); }, 25000));
  // 場面が変わる時刻や、優勝を発表する時刻を過ぎても知らせが来ない時は、自分から聞きに行く
  timers.push(setInterval(() => { const c = view?.cup, at = view?.match?.endsAt ?? view?.edit?.until ?? view?.gift?.until ?? (c?.award && !c.champion ? c.award.champion : null); if (at && api.now() > at + 2500) api.refresh().catch(() => {}); }, 3000));
  addEventListener("visibilitychange", seen);
  api.refresh().then(open, (e) => { toast(e.message); open(); });
  return api;
}
