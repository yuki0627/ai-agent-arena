// 読み上げる文。いまの試合の状態だけから組み立てるので、部屋が休止から戻っても同じ id で同じ文になる。
// 入れるのは、声に出して言ったことと勝ち負けだけ。出目・本音・作戦は入れない（会場の全員に聞こえるため）
import { HELLO } from "../public/presets.js";

const NUMBER = "〇一二三四五六七八九十"; // 「3個」のような数字は、読み間違えることがある
const kanji = (n) => NUMBER[n] ?? String(n);

function bidLine(b, id) { return { id, voice: b.by, text: `${kanji(b.face)}が、${kanji(b.count)}個！ ${b.say ?? ""}`.trim() }; }

// 場面ごとの文。1つの場面 = 宣言1つ、またはダウトと判定
function scenes({ game: g, matchNo, config }) {
  if (!g) return [];
  const rounds = [...g.history, ...(g.phase === "bidding" ? [{ round: g.round, bids: g.bids }] : [])];
  return rounds.flatMap((r, at) => {
    const id = `${matchNo}-${r.round}`, out = r.bids.map((b, i) => [bidLine(b, `${id}-${i + 1}`)]);
    if (r.challenge) out.push([
      { id: `${id}-doubt`, voice: r.challenge.by, text: `ダウト！ ${r.challenge.say ?? ""}`.trim() },
      { id: `${id}-result`, voice: "host", text: `宣言は、${r.truth ? "本当" : "ウソ"}！ ${config.sides[r.winner].name}の${g.phase === "match_over" && at === rounds.length - 1 ? "優勝" : "勝ち"}！` },
    ]);
    return out;
  });
}

// いまの場面の文。新しいラウンドが始まって、まだだれも宣言していなければ空
export const currentLines = (room) => (room.game && (room.game.phase !== "bidding" || room.game.bids.length) ? scenes(room).at(-1) : []);

// 画面は id だけを送ってくる。いまの試合で部屋が出した文でなければ null
export const findLine = (room, id) => (id === HELLO.id ? HELLO : scenes(room).flat().find((x) => x.id === id) ?? null);
