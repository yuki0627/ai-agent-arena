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
  return { voter: data.voter, pick: (match) => (data.match === match ? data.side : null), keep(match, side) { if (match >= data.match) { Object.assign(data, { match, side }); save(); } } };
}

export function enterVote(root, roomId) {
  const mine = memory(roomId), status = h("p", { class: "status", role: "status" }, "接続しています…"), main = h("main", { class: "poll" });
  let v = null, choice = null; const sending = new Set(); // 返事を待っている試合の番号
  root.className = "room audience";
  root.replaceChildren(h("header", { class: "bar" }, h("a", { href: `${BASE}/`, "aria-label": "最初の画面へ" }, logo("wide")), h("strong", {}, "🙋 勝者予想"), status), main);
  const net = live({ root, roomId, role: "audience", apply, onlost() { status.textContent = "接続が切れました。つなぎ直しています…"; } });
  const match = () => v.matchNo + (v.phase === "lobby" ? 1 : 0), nameOf = (s) => v.players[s].name;

  async function choose(side) {
    const at = match(); // 返事を待つ間に次の試合へ進んでも、押した時の試合への予想として扱う
    if (sending.has(at)) return;
    sending.add(at); draw();
    try { await net.post("vote", { voter: mine.voter, side, match: at }); mine.keep(at, side); } catch (e) { toast(e.message); if (e.status === 409) await net.refresh().catch(() => {}); }
    sending.delete(at); draw();
  }

  function apply(next) {
    if (v && next.rev < v.rev) return; // 追い越された古い状態
    v = next; draw();
  }

  function draw() {
    if (!v) return;
    const picked = mine.pick(match()), { votes, result } = v, over = v.phase === "match_over", open = votes.open;
    status.textContent = open ? "受付中" : over ? "試合終了" : `第${v.matchNo}試合 第${result.round}ラウンド`;
    const inside = (s) => { const p = v.players[s]; return [beast(s), h("strong", {}, p.name), h("span", { class: "catch" }, `「${p.catch}」`), picked === s && h("em", {}, "あなたの予想"), over && result.winner === s && h("em", { class: "gold" }, "勝者")]; };
    const look = (s) => `pick ${s} ${picked === s ? "mine" : ""} ${over && result.winner === s ? "won" : ""}`;
    if (open) return drawOpen(picked, inside, look);
    choice = null;
    const score = result && (v.mode === "dice" ? `残りサイコロ ${result.count.blue} 対 ${result.count.red}` : `${result.score.blue} 対 ${result.score.red}`);
    const head = !over ? "予想は締め切りました" : !picked ? `${nameOf(result.winner)}の優勝！` : picked === result.winner ? "当たり！" : "はずれ…";
    const text = over ? hitText(votes) : picked ? `あなたの予想は「${nameOf(picked)}」。会場の画面で見届けよう。` : "次の試合が始まる前に、また予想できます。";
    fill(main, h("h1", { class: over && picked ? (picked === result.winner ? "hit" : "miss") : "" }, head), h("p", {}, text), h("p", { class: "tally" }, score),
      h("div", { class: "picks" }, SIDES.map((s) => h("div", { class: look(s) }, inside(s)))), votes.total > 0 && split(votes, nameOf));
  }

  // 受付中は、だれかが予想するたびに届く。押している途中のボタンが入れ替わらないよう、ボタンは作り直さず、変わった所だけを直す
  function drawOpen(picked, inside, look) {
    if (!choice) {
      choice = { text: h("p", {}), tally: h("div", { class: "now" }), shown: {}, buttons: Object.fromEntries(SIDES.map((s) => [s, h("button", { type: "button", onclick: () => choose(s) })])) };
      fill(main, h("h1", {}, "どちらが勝つ？"), choice.text, h("div", { class: "picks" }, Object.values(choice.buttons)), choice.tally);
    }
    choice.text.textContent = picked ? `「${nameOf(picked)}」で受け付けました。始まるまでは変えられます。` : "名前を押すと予想できます。始まると締め切ります。";
    for (const s of SIDES) {
      const b = choice.buttons[s], now = JSON.stringify([v.players[s], picked === s]);
      b.setAttribute("aria-disabled", String(sending.has(match()))); // disabled にすると、選んでいるボタンからフォーカスが外れる
      if (choice.shown[s] === now) continue;
      choice.shown[s] = now; b.className = look(s); b.setAttribute("aria-pressed", String(picked === s)); fill(b, inside(s));
    }
    fill(choice.tally, v.votes.total > 0 && split(v.votes, nameOf), h("p", { class: "note" }, `いま${v.votes.total}人が予想しています`));
  }

  net.connect();
}
