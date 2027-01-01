// 読み上げる文。いまの試合の状態だけから組み立てるので、部屋が休止から戻っても同じ id で同じ文になる。
// tone は演技の札で、声だけに効く（画面の字幕には出さない）。入れるのは、声に出して言ったことと勝ち負けだけ。出目・本音・作戦は入れない（会場の全員に聞こえるため）
import { GIVEN_NAMES, HELLO } from "../public/presets.js";
import { revealPlan } from "../public/reveal.js";
import { TRICKS } from "../public/tricks.js";
import { mergeTricks } from "../../../site/tricks.js";

// 宣言は「ごが、さんこ。」と、ひらがなで書く。いまの青と赤の声で36通りずつ作り、文字起こしで比べて選んだ書き方。
// 「4の目が、3個！」は、赤の声が「しのめ」と読む。青の「にが、ごこ。」だけは「ぼこ」に聞こえたので、数字で書く。声を替えたら、作り直して比べること。
// 演技の札（tone）は、数字や「ダウト！」が崩れて聞こえることがあったので、プレイヤーの声には付けない
const FACE = ["", "いち", "に", "さん", "よん", "ご", "ろく"], COUNT = ["", "いっこ", "にこ", "さんこ", "よんこ", "ごこ", "ろっこ", "ななこ"]; // 7個は、運命のサイコロが入る時だけ
const bidLine = (b) => (b.face === 2 && b.count === 5 ? "2が、5個。" : `${FACE[b.face]}が、${COUNT[b.count]}。`);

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
  return { id, voice: "host", text: CALLS[kind][n % CALLS[kind].length], tone: "excited" };
}
// 宣言の後の、あおりの実況。開ける前なので、全員に見えている「個数・回数・サイコロの合計」だけで決める。
// 出目・本当かどうか・確率は使わない（プレイヤーにも届くので、言い方が変わるだけで手がかりになる）
function rising(id, bids, i, total) {
  const high = (b) => b.count * 2 >= total;
  if (high(bids[i]) && !bids.slice(0, i).some(high)) return [call(`${id}-call`, "high")];
  return i === 3 ? [call(`${id}-call`, "long")] : [];
}

// ラウンドの勝者の文。あと1回で決まる時は、それも言う。数字が入る文には札を付けない
function winnerLine(id, { history, opt }, at, name, typed) {
  const r = history[at], loser = r.winner === "blue" ? "red" : "blue", wins = (s) => history.slice(0, at + 1).filter((x) => x.winner === s).length, line = (text, tone, ...sides) => ({ id, voice: "host", text: `${name(r.winner)}${text}`, ...(tone && { tone }), ...typed(...sides) });
  if (opt.mode === "dice") return r.dice[loser].length === 2 ? line(`の勝ち！ ${name(loser)}は、残り1個！`, undefined, r.winner, loser) : line("の勝ち！", "excited", r.winner);
  const near = wins(r.winner) === opt.target - 1, level = wins(r.winner) === wins(loser);
  return line(`${level ? "が、追いついた！" : "の勝ち！"}${near ? (level ? " 次で決まる！" : " 優勝に、王手！") : ""}`, "excited", r.winner);
}

// 言ったことの文。宣言とひとことは分ける。宣言は36通りしかないので、作った音声を使い回せる。試合が速い時に捨てるのも、ひとことの方になる。
// 人が書いたひとこと（40字まで）には typed を付ける。部屋はだれでも作れるので、受付が、人の文だけの小さい上限（VOICE_TYPED_LIMIT）で数える。
// typed の印が付く前に保存された試合もあるので、いまの種別が人の時も付ける
const spoken = (id, call, x, sides) => [{ id, voice: x.by, text: call }, ...(x.say ? [{ id: `${id}-say`, voice: x.by, text: x.say, ...((x.typed || sides[x.by].kind === "human") && { typed: true }) }] : [])];

// 場面ごとの文。1つの場面 = 試合の始まり、宣言1つ、またはダウトから判定まで。
// ダウトの場面の -open・-count・-verdict は、画面がサイコロを開ける・数える・判定を出す合図にも使う（public/room.js）
function scenes({ game: g, matchNo, config }) {
  if (!g) return [];
  const rounds = [...g.history, ...(g.phase === "bidding" ? [{ round: g.round, bids: g.bids, dice: g.dice, fate: g.fate }] : [])], name = (s) => config.sides[s].name;
  const typed = (...sides) => (sides.every((s) => GIVEN_NAMES.includes(name(s))) ? {} : { typed: true }); // 人が自由に付けた名前が入る文も、別の上限で数える
  const start = [call(`${matchNo}-start`, "start"), { id: `${matchNo}-names`, voice: "host", text: `${name("blue")}と、${name("red")}の対決！`, tone: "excited", ...typed("blue", "red") }];
  return [start, ...rounds.flatMap((r, at) => {
    const id = `${matchNo}-${r.round}`, total = r.dice.blue.length + r.dice.red.length + (r.fate ? 1 : 0);
    const out = r.bids.map((b, i) => [...spoken(`${id}-${i + 1}`, bidLine(b), b, config.sides), ...rising(`${id}-${i + 1}`, r.bids, i, total)]);
    // 観客に聞いた時は、開け始めるまで、ここから先を読まない（答えを声が先に言わないように。site/voice.js の after）。
    // まとめて開ける時の運命のサイコロは、後から開く。個数は、それを見せてから言う
    const plan = r.asked || (r.challenge && r.fate) ? revealPlan({ dice: { ...r.dice, ...(r.fate && { fate: [r.fate] }) }, bid: r.bids.at(-1), say: r.challenge.say, tricks: mergeTricks(TRICKS, config.tricks) }) : null;
    const wait = r.asked ? { after: plan.at[0] } : {}, late = plan?.fate && !plan.cups.length ? { after: plan.fate.at } : {};
    if (r.challenge) out.push([
      ...spoken(`${id}-doubt`, "ダウト！", r.challenge, config.sides),
      { ...call(`${id}-open`, "open"), ...wait },
      { id: `${id}-count`, voice: "host", text: r.actual ? `あったのは、${r.actual}個！` : "ひとつもない！", ...late },
      call(`${id}-verdict`, r.truth ? "truth" : "lie"),
      g.phase === "match_over" && at === rounds.length - 1 ? { id: `${id}-winner`, voice: "host", text: `優勝は、${name(r.winner)}！`, tone: "excited", ...typed(r.winner) } : winnerLine(`${id}-winner`, g, at, name, typed),
    ]);
    return out;
  })];
}

// いまの場面の文。2ラウンド目からは、まだだれも宣言していなければ空（前のラウンドの勝者を読む声を止めないため）
export const currentLines = (room) => (room.game && (room.game.phase !== "bidding" || room.game.bids.length || room.game.round === 1) ? scenes(room).at(-1) : []);

// 画面は id だけを送ってくる。いまの試合で部屋が出した文でなければ null
export const findLine = (room, id) => (id === HELLO.id ? HELLO : scenes(room).flat().find((x) => x.id === id) ?? null);
