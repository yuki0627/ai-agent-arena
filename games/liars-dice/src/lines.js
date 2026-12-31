// 読み上げる文。いまの試合の状態だけから組み立てるので、部屋が休止から戻っても同じ id で同じ文になる。
// 入れるのは、声に出して言ったことと勝ち負けだけ。出目・本音・作戦は入れない（会場の全員に聞こえるため）
import { HELLO } from "../public/presets.js";

// 宣言の数字は、読みをひらがなで書く。実際に作って確かめると、「五が、三個」は「ものが参加」のように読まれた。
// 「いっこ」だけは「ごこ」に聞こえるので「1個」と書く
const FACE = [, "いち", "に", "さん", "よん", "ご", "ろく"], COUNT = [, "1個", "にこ", "さんこ", "よんこ", "ごこ", "ろっこ"];

// 実況（host）の決まり文句。名前も数字も入れないので、一度作った音声を、どの部屋でも使い回せる。
// 種類は文の id から選ぶ。音声を頼まれるたびに組み立て直すので、乱数で選ぶと、画面と違う文を作ってしまう
const CALLS = {
  start: ["さあ、始まりました！", "いよいよ、試合開始！", "さあ、勝負の時間だ！"],
  high: ["おっと、大きく出た！", "これは、強気だ！", "勝負に出たか！"],
  long: ["どちらも引かない！", "まだ上がるのか！", "さあ、緊張が高まる！"],
  open: ["さあ、オープン！", "運命の、オープン！", "サイコロ、オープン！"],
  lie: ["ウソだ！", "ウソだった！", "やっぱりウソだ！"],
  truth: ["本当だ！", "本当だった！", "ウソじゃない！"],
};
function call(id, kind) {
  let n = 7; for (const c of id) n = (n * 31 + c.codePointAt(0)) % 9973;
  return { id, voice: "host", text: CALLS[kind][n % CALLS[kind].length] };
}
// 宣言の後の、あおりの実況。開ける前なので、全員に見えている「個数・回数・サイコロの合計」だけで決める。
// 出目・本当かどうか・確率は使わない（プレイヤーにも届くので、言い方が変わるだけで手がかりになる）
function rising(id, bids, i, total) {
  const high = (b) => b.count * 2 >= total;
  if (high(bids[i]) && !bids.slice(0, i).some(high)) return [call(`${id}-call`, "high")];
  return i === 3 ? [call(`${id}-call`, "long")] : [];
}

// 言ったことの文。人が書いたひとことは、有料の声で好きな文を読ませる入口になるので、分けて local を付ける。
// local の文は、画面がブラウザの声で読み、サーバーは音声を作らない。
// typed の印が付く前に保存された試合もあるので、いまの種別が人の時も分ける
function spoken(id, call, x, sides) {
  if (!x.say) return [{ id, voice: x.by, text: call }];
  if (x.typed || sides[x.by].kind === "human") return [{ id, voice: x.by, text: call }, { id: `${id}-say`, voice: x.by, text: x.say, local: true }];
  return [{ id, voice: x.by, text: `${call} ${x.say}` }];
}

// 場面ごとの文。1つの場面 = 試合の始まり、宣言1つ、またはダウトから判定まで。
// ダウトの場面の -open・-count・-verdict は、画面がサイコロを開ける・数える・判定を出す合図にも使う（public/room.js）
function scenes({ game: g, matchNo, config }) {
  if (!g) return [];
  const rounds = [...g.history, ...(g.phase === "bidding" ? [{ round: g.round, bids: g.bids, dice: g.dice }] : [])], name = (s) => config.sides[s].name;
  const start = [call(`${matchNo}-start`, "start"), { id: `${matchNo}-names`, voice: "host", text: `${name("blue")}と、${name("red")}の対決！` }];
  return [start, ...rounds.flatMap((r, at) => {
    const id = `${matchNo}-${r.round}`, total = r.dice.blue.length + r.dice.red.length;
    const out = r.bids.map((b, i) => [...spoken(`${id}-${i + 1}`, `${FACE[b.face]}が、${COUNT[b.count]}！`, b, config.sides), ...rising(`${id}-${i + 1}`, r.bids, i, total)]);
    if (r.challenge) out.push([
      ...spoken(`${id}-doubt`, "ダウト！", r.challenge, config.sides),
      call(`${id}-open`, "open"),
      { id: `${id}-count`, voice: "host", text: r.actual ? `あったのは、${COUNT[r.actual]}！` : "ひとつもない！" },
      call(`${id}-verdict`, r.truth ? "truth" : "lie"),
      { id: `${id}-winner`, voice: "host", text: g.phase === "match_over" && at === rounds.length - 1 ? `優勝は、${name(r.winner)}！` : `${name(r.winner)}の勝ち！` },
    ]);
    return out;
  })];
}

// いまの場面の文。2ラウンド目からは、まだだれも宣言していなければ空（前のラウンドの勝者を読む声を止めないため）
export const currentLines = (room) => (room.game && (room.game.phase !== "bidding" || room.game.bids.length || room.game.round === 1) ? scenes(room).at(-1) : []);

// 画面は id だけを送ってくる。いまの試合で部屋が出した、サーバーの声で読む文でなければ null
export const findLine = (room, id) => (id === HELLO.id ? HELLO : scenes(room).flat().find((x) => x.id === id && !x.local) ?? null);
