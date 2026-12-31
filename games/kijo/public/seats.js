// 観戦の画面の、推しの兵士。共通の観客席の部品（/crowd.js）をつなぎ、選んだ人の名前を兵士の上に、声援を兵士のまわりに出す。
import { RULES } from "./shared/rules.js";
import { SIDE_NAME, fill, h } from "./util.js";
import { crowdBoard } from "/crowd.js";

const split = (id) => { const [side, n] = id.split("-"); return { side, number: Number(n) }; };

// 兵士 → その上に出す名前。いま応援している兵士（to。声援のボタンが出ている間だけ届く）の上に出す。まだなら、最初の推しの上
// past: 終わった試合の番号。すぐ再戦すると、発表までは前の試合の推しと声援が残っているので、この番号までの物は使わない
const fresh = (x, past) => (x && Number(x.id.split("-")[1]) > past ? x : null);
export function namesOn({ people, stay, cheer }, past = 0) {
  const out = new Map(), fan = fresh(stay, past), on = fresh(cheer, past); if (fan?.state === "shown") return out;
  for (const p of people) { const id = (on && p.to) ?? fan?.picks?.[p.id]; if (id) out.set(id, [...(out.get(id) ?? []), p.name]); }
  return out;
}

// 参加用のQRコードを、試合中も隅に出しておくか。推しを選べる間と、まだだれも倒れていない間（声援の相手が全員残っている）
export const inviting = ({ stay, cheer }) => stay?.state === "open" || cheer?.options.length === RULES.soldiers * 2;

// onview: 観客席の様子が変わるたびに呼ぶ
export function seats({ room, key, stage, onview = () => {} }) {
  let last = null, past = 0; // past: 決着を見せた試合の番号
  const names = () => { stage.fans = last ? namesOn(last, past) : new Map(); };
  const board = crowdBoard({
    game: "kijo", room, key,
    onview: (v) => {
      last = v; names(); el.dataset.open = String(inviting(v)); el.dataset.now = String(!!v.poll); el.dataset.people = String(v.people.length); draw(); onview(v); // people:0人の時に、準備の画面（foyer.css）で空の名札を見せる ／ 試合中の隅には、誘っている間（open）は参加用のQRコード、投票や予想の間（now）は名札を出す（style.css）
    },
    oncheer: ({ option, word, id }) => { if (!fresh(last.cheer, past)) return; names(); stage.cheer(split(option), word, last.people.find((p) => p.id === id)?.name ?? ""); }, // 送った人の to は、共通の部品がもう直している
  });
  const el = h("section", { class: "seats", "data-people": "0" }, board.join, board.el, board.seats), list = h("section", { class: "fans", hidden: true });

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
    result(no, result, alive) { match = { no, last: result, alive }; past = no; names(); draw(); }, // 決着の場面では、名前はもう描いていない
    start(no) { match = null; list.hidden = true; past = Math.max(past, no - 1); names(); }, // 決着を見ずに次の試合から開いた画面にも、前の試合の名前を出さない
    close() { board.close(); stage.fans = new Map(); },
  };
}
