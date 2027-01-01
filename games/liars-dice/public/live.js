// 部屋との通信。対戦・観戦の画面（room.js）と、観客の予想の画面（vote.js）の両方で使う。
// 鍵（トークン）は URL に載せない。API は Authorization ヘッダー、WebSocket はつながった後の最初のメッセージで渡す。
import { api, h, keys } from "./util.js";
import { BASE } from "./base.js";

const LOST = {
  key: ["このURLでは入れません", "URLが途中で切れていないか確かめて、もう一度開いてください。"],
  room: ["部屋が見つかりません", "しばらく使われなかった部屋は、自動で消えます。URLを確かめるか、新しい部屋を作ってください。"],
  full: ["満員です", "この部屋を見られる人数がいっぱいです。会場の画面でお楽しみください。"],
};
const WHY = { 401: "key", 404: "room", 429: "full", 4401: "key", 4404: "room", 4429: "full" }; // 前の3つは HTTP の番号、後ろは src/room.js の CLOSED

// apply(view) は新しい状態が届くたび、onlost() は切れてつなぎ直す時、onended() はもう入れない時に呼ばれる
// seat は、対戦する人の手元の画面だけが渡す、この端末の番号か、それを返す関数（/crowd.js の deviceSeat）。部屋は、これを登録してから出目を返す。だから、最初の通信から、全部に付ける
export function live({ root, roomId, role, token, seat, apply, onlost, onended = () => {} }) {
  const url = (action) => `${BASE}/api/rooms/${roomId}/${action}?role=${role}`;
  let retry = 0, socket = null, asked = false, down = false, told = null; // told: いまの接続で、最後に伝えた seat。まだ名乗っていなければ null
  // いまの番号。開いた後に変わることがある（保存できるようになった時など）ので、通信のたびに確かめる。変わっていたら、つながっている WebSocket にも伝える（部屋は、次の試合の登録に、それを使う）
  const mine = () => {
    const now = typeof seat === "function" ? seat() : seat;
    if (told !== null && now !== told && socket?.readyState === 1) { told = now; socket.send(JSON.stringify({ type: "seat", seat: now })); }
    return now;
  };
  const post = (action, body = {}) => api(url(action), body, token, mine()).then(apply);
  const refresh = () => api(url("state"), undefined, token, mine()).then(apply);

  const ended = (why) => {
    down = true; onended();
    const [title, text] = LOST[why];
    root.replaceChildren(h("main", { class: "glass lost" }, h("h1", {}, title), h("p", {}, text), h("a", { class: "btn gold", href: `${BASE}/` }, "最初の画面へ")));
  };
  function again() { down = true; onlost(); setTimeout(connect, Math.min(15000, 800 * 2 ** retry++)); }

  async function connect() {
    try { await refresh(); } catch (e) { return WHY[e.status] ? ended(WHY[e.status]) : again(); }
    down = false;
    const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}${BASE}/ws/rooms/${roomId}`);
    socket = ws; asked = false; told = null;
    let alive = true; const beat = setInterval(() => { if (!alive) return ws.close(); alive = false; if (ws.readyState === 1) { ws.send("ping"); mine(); } }, 25000);
    ws.onopen = () => { told = mine(); ws.send(JSON.stringify({ type: "hello", role, token, seat: told })); };
    ws.onmessage = (e) => { alive = true; if (e.data === "pong") return; const m = JSON.parse(e.data); if (m.type === "state") { asked = false; retry = 0; mine(); apply(m.view); } }; // 状態が届くたびに番号も確かめる。ダウトの後は、正解が出る前に、観客が選び終わった知らせが届くので、その間に変わった番号も、点が入る前に登録される
    ws.onclose = (e) => { clearInterval(beat); if (WHY[e?.code]) ended(WHY[e.code]); else again(); };
  }

  return {
    connect, post, refresh,
    // 番号が変わっていないかを、次の通信を待たずに確かめる
    resync() { mine(); },
    // 観戦画面が、読み上げの始まりと終わりを部屋に知らせる。届かなくても、部屋は待たずに進む
    tell(message) { if (socket?.readyState !== 1) return false; socket.send(JSON.stringify(message)); return true; },
    // 読み上げの音声を取りに行く（/voice.js から使う）
    sound: (id, signal) => fetch(url(`voice/${id}`), { signal, cache: "no-store", headers: keys(token, mine()) }),
    // 進んでいるはずの場面で更新が途絶えた時に聞き直す。まず WebSocket で聞き、前回の返事がまだなら HTTP で取り直す。
    // つなぎ直している間は connect に任せる
    nudge() {
      if (socket?.readyState === 1 && !asked) { asked = true; socket.send("sync"); }
      else if (!down) refresh().catch(() => {});
    },
  };
}
