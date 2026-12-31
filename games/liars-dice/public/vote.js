// 観客の画面。始まる前に、どちらが勝つかを予想する。出目や作戦は届かないので、だれが開いてもよい。
import { fill, h, toast } from "./util.js";
import { BASE } from "./base.js";
import { beast, logo } from "./art.js";
import { live } from "./live.js";

const SIDES = ["blue", "red"];
export const share = (n, total) => (total ? `${Math.round((n / total) * 100)}%` : "0%");
export const hitText = ({ right, total }) => (total ? `${total}人中${right}人が的中（${share(right, total)}）` : "予想した人はいませんでした");

// 票の割れ方の帯。観戦の画面でも使う
export function split(votes, nameOf) {
  return h("div", { class: "split", role: "img", "aria-label": SIDES.map((s) => `${nameOf(s)} ${votes[s]}票`).join("、") },
    SIDES.map((s) => h("div", { class: s, style: `flex-grow: ${votes[s] || 0.001}` }, h("b", {}, `${votes[s]}票`), h("span", {}, share(votes[s], votes.total)))));
}

// この端末の番号と、何試合目にどちらを選んだか。保存できない設定の端末でも、開いている間は動くようにする
function memory(roomId) {
  const key = `liars-dice:vote:${roomId}`, fresh = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16)))).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
  let data = null;
  try { data = JSON.parse(localStorage.getItem(key)); } catch { /* 読めなければ新しく作る */ }
  if (typeof data?.voter !== "string") data = { voter: fresh(), match: 0, side: null };
  const save = () => { try { localStorage.setItem(key, JSON.stringify(data)); } catch { /* 残せないだけ */ } };
  save();
  return { voter: data.voter, pick: (match) => (data.match === match ? data.side : null), keep(match, side) { Object.assign(data, { match, side }); save(); } };
}

export function enterVote(root, roomId) {
  const mine = memory(roomId), status = h("p", { class: "status", role: "status" }, "接続しています…"), main = h("main", { class: "poll" });
  let v = null, sending = false;
  root.className = "room audience";
  root.replaceChildren(h("header", { class: "bar" }, h("a", { href: `${BASE}/`, "aria-label": "最初の画面へ" }, logo("wide")), h("strong", {}, "🙋 勝者予想"), status), main);
  const net = live({ root, roomId, role: "audience", apply, onlost() { status.textContent = "接続が切れました。つなぎ直しています…"; } });
  const match = () => v.matchNo + (v.phase === "lobby" ? 1 : 0), nameOf = (s) => v.players[s].name;

  async function choose(side) {
    if (sending) return;
    sending = true; draw();
    try { await net.post("vote", { voter: mine.voter, side }); mine.keep(match(), side); } catch (e) { toast(e.message); if (e.status === 409) await net.refresh().catch(() => {}); }
    sending = false; draw();
  }

  function apply(next) {
    if (v && next.rev < v.rev) return; // 追い越された古い状態
    v = next; draw();
  }

  function draw() {
    if (!v) return;
    const picked = mine.pick(match()), { votes, result } = v, over = v.phase === "match_over", open = votes.open;
    status.textContent = open ? "受付中" : over ? "試合終了" : `第${v.matchNo}試合 第${result.round}ラウンド`;
    const card = (s) => {
      const p = v.players[s], won = over && result.winner === s;
      const inside = [beast(s), h("strong", {}, p.name), h("span", { class: "catch" }, `「${p.catch}」`), picked === s && h("em", {}, "あなたの予想"), won && h("em", { class: "gold" }, "勝者")];
      const cls = `pick ${s} ${picked === s ? "mine" : ""} ${won ? "won" : ""}`;
      return open ? h("button", { type: "button", class: cls, "aria-pressed": String(picked === s), disabled: sending, onclick: () => choose(s) }, inside) : h("div", { class: cls }, inside);
    };
    const score = result && (v.mode === "dice" ? `残りサイコロ ${result.count.blue} 対 ${result.count.red}` : `${result.score.blue} 対 ${result.score.red}`);
    const head = open ? "どちらが勝つ？" : !over ? "予想は締め切りました" : !picked ? `${nameOf(result.winner)}の優勝！` : picked === result.winner ? "当たり！" : "はずれ…";
    const text = open ? (picked ? `「${nameOf(picked)}」で受け付けました。始まるまでは変えられます。` : "名前を押すと予想できます。始まると締め切ります。")
      : over ? hitText(votes) : picked ? `あなたの予想は「${nameOf(picked)}」。会場の画面で見届けよう。` : "次の試合が始まる前に、また予想できます。";
    fill(main, h("h1", { class: over && picked ? (picked === result.winner ? "hit" : "miss") : "" }, head), h("p", {}, text), score && h("p", { class: "tally" }, score),
      h("div", { class: "picks" }, SIDES.map(card)), votes.total > 0 && split(votes, nameOf), open && h("p", { class: "note" }, `いま${votes.total}人が予想しています`));
  }

  net.connect();
}
