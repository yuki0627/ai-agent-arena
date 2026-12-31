// 読み上げる文。いまの試合の状態だけから組み立てるので、部屋が休止から戻っても同じ id で同じ文になる。
// 入れるのは、声に出して言ったことと勝ち負けだけ。出目・本音・作戦は入れない（会場の全員に聞こえるため）
import { HELLO } from "../public/presets.js";

const NUMBER = "〇一二三四五六七八九十"; // 「3個」のような数字は、読み間違えることがある
const kanji = (n) => NUMBER[n] ?? String(n);

// 言ったことの文。人が書いたひとことは、有料の声で好きな文を読ませる入口になるので、分けて local を付ける。
// local の文は、画面がブラウザの声で読み、サーバーは音声を作らない。
// typed の印が付く前に保存された試合もあるので、いまの種別が人の時も分ける
function spoken(id, call, x, sides) {
  if (!x.say) return [{ id, voice: x.by, text: call }];
  if (x.typed || sides[x.by].kind === "human") return [{ id, voice: x.by, text: call }, { id: `${id}-say`, voice: x.by, text: x.say, local: true }];
  return [{ id, voice: x.by, text: `${call} ${x.say}` }];
}

// 場面ごとの文。1つの場面 = 宣言1つ、またはダウトと判定
function scenes({ game: g, matchNo, config }) {
  if (!g) return [];
  const rounds = [...g.history, ...(g.phase === "bidding" ? [{ round: g.round, bids: g.bids }] : [])];
  return rounds.flatMap((r, at) => {
    const id = `${matchNo}-${r.round}`, out = r.bids.map((b, i) => spoken(`${id}-${i + 1}`, `${kanji(b.face)}が、${kanji(b.count)}個！`, b, config.sides));
    if (r.challenge) out.push([
      ...spoken(`${id}-doubt`, "ダウト！", r.challenge, config.sides),
      { id: `${id}-result`, voice: "host", text: `宣言は、${r.truth ? "本当" : "ウソ"}！ ${config.sides[r.winner].name}の${g.phase === "match_over" && at === rounds.length - 1 ? "優勝" : "勝ち"}！` },
    ]);
    return out;
  });
}

// いまの場面の文。新しいラウンドが始まって、まだだれも宣言していなければ空
export const currentLines = (room) => (room.game && (room.game.phase !== "bidding" || room.game.bids.length) ? scenes(room).at(-1) : []);

// 画面は id だけを送ってくる。いまの試合で部屋が出した、サーバーの声で読む文でなければ null
export const findLine = (room, id) => (id === HELLO.id ? HELLO : scenes(room).flat().find((x) => x.id === id && !x.local) ?? null);
