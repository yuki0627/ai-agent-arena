// 観戦の画面の、推しの兵士。共通の観客席の部品（/crowd.js）をつなぎ、選んだ人の名前を兵士の上に、声援を兵士のまわりに出す。
import { BASE } from "./base.js";
import { SIDE_NAME, fill, h, svg } from "./util.js";
import { crowdBoard } from "/crowd.js";
import { qrSvg } from "/qr.js";

// 声援の相手の番号（m<試合の番号>-blue-1。src/fans.js の pad）から、兵士の番号（blue-1）を引く
export const soldierOf = (id) => id.replace(/^m\d+-/, "");
const split = (id) => { const [side, n] = id.split("-"); return { side, number: Number(n) }; };

// 兵士 → その上に出す名前。最初の推しの上に出し、別の兵士へ声援を送った人（moved: 人の番号 → 兵士）は、その兵士へ移す
export function namesOn({ people, stay }, moved) {
  const out = new Map(); if (!stay || stay.state === "shown") return out;
  for (const p of people) { const id = moved.get(p.id) ?? stay.picks?.[p.id]; if (id) out.set(id, [...(out.get(id) ?? []), p.name]); }
  return out;
}

export function seats({ room, key, stage }) {
  let last = null, moved = new Map(); // だれがいまどの兵士を応援しているかは、届いた声援からしか分からない。画面を開き直すと、最初の推しに戻る
  const board = crowdBoard({
    game: "kijo", room, key,
    onview: (v) => {
      if (v.stay?.id !== last?.stay?.id) moved = new Map(); // 次の試合
      last = v; stage.fans = namesOn(v, moved); el.dataset.open = String(v.stay?.state === "open"); el.dataset.now = String(!!v.poll); draw(); // 試合中の隅には、推しを選べる間（open）は参加用のQRコード、投票や予想の間（now）は名札を出す（style.css）
    },
    oncheer: ({ option, word, id }) => { const to = soldierOf(option); moved.set(id, to); stage.fans = namesOn(last, moved); stage.cheer(split(to), word, last?.people.find((p) => p.id === id)?.name ?? ""); },
  });
  board.join.querySelector(".qr").replaceWith(svg(qrSvg(`${location.origin}${BASE}/seat#${room}`))); // 共通のページではなく、紙と机の見た目のページ（seat.html）を開いてもらう
  const el = h("section", { class: "seats" }, board.join, board.el, board.seats), list = h("section", { class: "fans", hidden: true });

  // 結果の紙に出す、推しの成績。発表（一番の働きが決まる）の後に、点も出る
  let match = null;
  function draw() {
    const poll = last?.stay, shown = match && poll?.id === `fan-${match.no}`; // 次の試合の推しを聞き始めたら、前の成績は残したまま直さない
    if (!match || !shown) { if (!match) list.hidden = true; return; }
    const rows = last.people.filter((p) => poll.picks?.[p.id]).map((p) => {
      const { side, number } = split(poll.picks[p.id]), kills = match.last.falls.filter((f) => f.by?.side === side && f.by.number === number && !f.own).length, lived = match.alive.has(poll.picks[p.id]);
      return { p, side, number, kills, lived, won: poll.state === "shown" && poll.answer === poll.picks[p.id] };
    }).sort((a, b) => b.won - a.won || b.kills - a.kills || b.lived - a.lived);
    list.hidden = !rows.length;
    fill(list, h("h2", {}, "みんなの推し"), h("ul", {}, rows.slice(0, 8).map((r) => h("li", { class: r.won ? "won" : "" }, h("b", {}, r.p.name), h("span", { class: r.side }, `${SIDE_NAME[r.side]}${r.number}番`), h("span", {}, `${r.kills ? `${r.kills}人倒し` : ""}${r.lived ? (r.kills ? "て生き残った" : "生き残った") : r.kills ? "て倒れた" : "倒れた"}`), r.won && h("em", {}, "一番の働き +1点")))),
      rows.length > 8 && h("p", { class: "note" }, `ほか${rows.length - 8}人`));
  }
  return {
    el, list,
    // 試合が終わった時に、1回だけ呼ぶ
    result(no, result, alive) { match = { no, last: result, alive }; draw(); },
    start() { match = null; list.hidden = true; },
    close() { board.close(); stage.fans = new Map(); },
  };
}
