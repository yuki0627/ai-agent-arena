// 試合の実況。起きたことから、読む文を1つずつ選ぶ。試合中に AI は呼ばない。
// 使うのは、両方の画面に出ていることだけ（道具、撃った後の狙い撃ち、倒れた兵士、人数、時間、勝敗）。
// 狙い撃ちの準備、兵士の行き先、作戦は使わない。声を聞いた相手に伝わってしまうため。
//
// 文の番号（id）は「試合-場面-側-その場面の何回目か」。どの言い方にするかも番号だけで決まるので、
// 声を作る側は、番号から lineOf() で同じ文を組み立て直せる。
import { RULES, SIDES, other } from "../public/shared/rules.js";

const HURRY = 20; // 「残りわずか」を読む時の、残り秒数。画面の時計の色が変わるのと同じ
const FRESH = 2; // 前の文を読んでいる間に起きたことを、待っておく長さ（秒）。古くなったら読まない
const QUIET = 8; // 読む文がないまま、この長さ（秒）が過ぎたら、いまの戦況を読む
const ROUT = 3; // 人数の差がこれだけ開いたら、大差と読む
const EARLY = RULES.timeLimit / 3, LATE = RULES.timeLimit / 2; // 序盤と読むのはここまで、後半戦と読むのはここから（始まってからの秒数）
const TEAM = { blue: "青チーム", orange: "オレンジチーム" }; // 「青軍」「橙軍」は、声によって読み間違える

// 場面ごとの文。◯ はその側、● は相手の側になる。1文は25字まで。名前や数字は入れない（同じ文の声を使い回すため）。
// rank が大きいほど大事。cut は、読んでいる途中の文を止めて読む。
// 倒した側をほめる文は入れない。味方の手榴弾で倒れることもあるため
export const SCENES = {
  start: { rank: 14, lines: ["さあ、机の上の戦いが始まります！", "両チーム、位置につきました！", "小さな兵士たちの、大きな戦いです！", "いつもの机が、いま戦場に変わる！"] },
  win: { rank: 14, cut: true, lines: ["決着！ ◯の勝利です！", "勝負あり！ 勝ったのは◯！", "◯、見事な勝利です！", "これで決まった！ ◯の勝ち！"] },
  draw: { rank: 14, cut: true, lines: ["決着つかず！ 引き分けです！", "なんと、引き分け！", "両チームゆずらず、引き分けです！"] },
  duel: { rank: 13, lines: ["どちらも残りひとり！ 一騎打ちです！", "ついに、ひとり対ひとり！"] },
  last: { rank: 12, lines: ["◯、残りはたったひとり！", "◯、最後のひとりです！", "あとひとり！ ◯、追いつめられた！"] },
  flip: { rank: 11, lines: ["逆転！ ◯が上回りました！", "ひっくり返した！ ◯がリード！", "流れが変わった！ ◯が前に出ます！"] },
  clash: { rank: 10, lines: ["相打ちだ！ 両チームに痛手！", "ほぼ同時に倒れた！ 激しい戦いです！", "両チーム、兵士を失いました！"] },
  multi: { rank: 10, lines: ["◯、まとめて倒された！", "なんと、一気に倒れた！", "大打撃！ ◯がくずれる！"] },
  rout: { rank: 9, lines: ["◯、大差をつけました！", "◯が圧倒しています！", "これは、一方的な展開だ！", "●、もう後がない！"] },
  hurry: { rank: 8, lines: ["残り時間、あとわずか！", "まもなく時間切れです！", "さあ、最後の攻防です！", "時間がない！ 勝負をかけるか！"] },
  snipe: { rank: 7, lines: ["◯の狙い撃ちが決まった！", "狙い撃ち、命中！", "お見事！ ◯、正確な射撃です！", "狙いすました一発だ！", "とらえた！ ◯の狙い撃ち！", "これは、しびれる一発！"] },
  first: { rank: 6, lines: ["最初に倒れたのは、◯！", "試合が動いた！ ◯、ひとり失う！", "先に痛手を負ったのは、◯！"] },
  die: { rank: 5, lines: ["◯の兵士が倒れた！", "またひとり倒れた！", "◯、ひとり失いました！", "ここで、ひとり脱落！", "◯に、痛い一撃です！", "◯、苦しくなってきた！", "この一撃は大きい！"] },
  frag: { rank: 4, lines: ["◯、手榴弾を投げた！", "手榴弾が飛ぶ！ 逃げろ、逃げろ！", "◯の手榴弾！ 逃げられるか！", "投げた！ 爆発するぞ！", "◯、爆発で勝負に出ます！", "危ない！ 手榴弾だ！"] },
  smoke: { rank: 3, lines: ["◯、煙幕を張りました！", "煙が広がる！ 何も見えない！", "◯、煙で姿をかくします！", "煙幕だ！ この間に動けるか！"] },
  wall: { rank: 2, lines: ["◯、どのうを積み始めた！", "どのうの壁ができていきます！", "◯、守りを固めます！", "ここで守りを固めにきた！", "◯、壁を作っています！"] },
  // ここから下は、しばらく何も読んでいない時の戦況。watch の最後で選ぶ
  ahead: { rank: 1, lines: ["◯がリードしています！", "人数では、◯が上です！", "◯、このまま押し切るか！", "●、ここから巻き返せるか！", "◯、優位に立っています！"] },
  even: { rank: 1, lines: ["人数は互角！ 目が離せません！", "どちらもゆずりません！", "まだ分からない！ 互角の戦いです！", "息づまる攻防です！", "次の一手が、勝負を分ける！"] },
  early: { rank: 1, lines: ["まだ序盤、ここからです！", "時間はまだ、たっぷりあります！", "戦いは、始まったばかりです！"] },
  late: { rank: 1, lines: ["試合は後半戦です！", "残り時間が減ってきました！", "時間との勝負にもなってきた！"] },
};
// 側の名前が入る文が1つでもある場面は、番号に必ず青か橙が付く。それ以外は both
const sided = (scene) => SCENES[scene].lines.some((text) => /[◯●]/.test(text));

// 番号から文を組み立てる。知らない番号なら null。tone は声だけに付く演技の札で、字幕には出ない
export function lineOf(id) {
  const [, match, scene, side, count] = /^(\d{1,9})-([a-z]+)-(blue|orange|both)-(\d{1,4})$/.exec(id) ?? [];
  if (!scene || !Object.hasOwn(SCENES, scene) || sided(scene) !== (side !== "both")) return null;
  const { lines } = SCENES[scene], text = lines[(Number(match) + Number(count)) % lines.length];
  return { id, voice: "host", text: text.replace("◯", TEAM[side]).replace("●", TEAM[other(side)]), tone: "excited" };
}

// 実況で使う文の全部。大事な場面から並べる。側の名前が入らない文は、1つでよい
export const allLines = () => Object.entries(SCENES).sort(([, a], [, b]) => b.rank - a.rank)
  .flatMap(([scene, { lines }]) => lines.flatMap((text, i) => (/[◯●]/.test(text) ? SIDES : sided(scene) ? ["blue"] : ["both"]).map((side) => lineOf(`0-${scene}-${side}-${i}`))));

// 読み終わるまでの、おおよその秒数
export const secondsOf = (text) => 0.6 + [...text].length * 0.14;

export class Commentator {
  constructor(matchNo) { Object.assign(this, { matchNo, counts: {}, waiting: null, freeAt: 0, lead: 0, last: {}, rout: {}, fallen: false, calm: 0, hurried: false, started: false, over: false }); }

  // 配信のたびに呼ぶ。いま読む文があれば { lines, cut } を返す
  watch(battle, events) {
    const now = battle.time, note = (scene, side = "both") => {
      const found = { scene, side, at: now };
      if (!this.waiting || now - this.waiting.at > FRESH || SCENES[scene].rank >= SCENES[this.waiting.scene].rank) this.waiting = found;
    };
    if (this.over) return null;
    // 始まりの文は、秒読みの間に読む
    if (!this.started) { this.started = true; return this.say("start", "both", now - 3); }
    if (battle.result) { this.over = true; const { winner } = battle.result; return this.say(winner ? "win" : "draw", winner ?? "both", now); }

    const sideOf = (id) => battle.units.find((u) => u.id === id)?.side, dead = [];
    for (const [name, a, b, c, , what, sniped] of events) {
      if (name === "throw") note(c, sideOf(a)); // c は frag か smoke
      else if (name === "wall") note("wall", b);
      else if (name === "shot" && sniped && what === "body") note("snipe", sideOf(a)); // 外れた時は読まない
      else if (name === "die") dead.push(sideOf(a));
    }
    if (dead.length) {
      const both = new Set(dead).size === 2;
      note(both ? "clash" : dead.length > 1 ? "multi" : this.fallen ? "die" : "first", both ? "both" : dead[0]);
      this.fallen = true;
    }
    if (!this.hurried && RULES.timeLimit - now <= HURRY) { this.hurried = true; note("hurry"); }
    const left = Object.fromEntries(SIDES.map((s) => [s, battle.alive(s).length])), gap = left.blue - left.orange, lead = Math.sign(gap), ahead = lead > 0 ? "blue" : "orange";
    if (Math.abs(gap) >= ROUT && !this.rout[ahead]) { this.rout[ahead] = true; note("rout", ahead); }
    if (lead && this.lead && lead !== this.lead) note("flip", ahead);
    if (lead) this.lead = lead;
    const alone = SIDES.filter((s) => left[s] === 1), fresh = alone.filter((s) => !this.last[s]);
    for (const s of fresh) this.last[s] = true;
    if (fresh.length) note(alone.length === 2 ? "duel" : "last", alone.length === 2 ? "both" : fresh[0]);

    if (now < this.freeAt) return null;
    const w = this.waiting;
    this.waiting = null;
    // 待っている間に並び直されていたら逆転とは言わず、差が縮まっていたら大差とは言わない
    const gone = !w || now - w.at > FRESH || (w.scene === "flip" && (!lead || ahead !== w.side)) || (w.scene === "rout" && (Math.abs(gap) < ROUT || ahead !== w.side));
    if (!gone) return this.say(w.scene, w.side, now);
    if (now - this.freeAt < QUIET) return null;
    // 戦況。人数と時間を交互に読む。時間の文は、序盤と、後半戦の「残りわずか」の前だけ
    const clock = now < EARLY ? "early" : now >= LATE && !this.hurried ? "late" : null;
    if (this.calm++ % 2 && clock) return this.say(clock, "both", now);
    return lead ? this.say("ahead", ahead, now) : this.say("even", "both", now);
  }

  say(scene, side, now) {
    const count = (this.counts[scene] = (this.counts[scene] ?? 0) + 1), line = lineOf(`${this.matchNo}-${scene}-${side}-${count}`);
    this.freeAt = now + secondsOf(line.text);
    return { lines: [line], cut: !!SCENES[scene].cut };
  }
}
