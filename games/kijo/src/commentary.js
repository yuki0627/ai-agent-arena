// 試合の実況。起きたことから、読む文を1つずつ選ぶ。試合中に AI は呼ばない。
// 使うのは、両方の画面に出ていることだけ（道具、倒れた兵士、人数、時間、勝敗）。
// 狙い撃ちの準備、兵士の行き先、作戦は使わない。声を聞いた相手に伝わってしまうため。
//
// 文の番号（id）は「試合-場面-側-その場面の何回目か」。どの言い方にするかも番号だけで決まるので、
// 声を作る側は、番号から lineOf() で同じ文を組み立て直せる。
import { RULES, SIDES, other } from "../public/shared/rules.js";

const HURRY = 20; // 「残りわずか」を読む時の、残り秒数。画面の時計の色が変わるのと同じ
const FRESH = 2; // 前の文を読んでいる間に起きたことを、待っておく長さ（秒）。古くなったら読まない
const TEAM = { blue: "青チーム", orange: "オレンジチーム" }; // 「青軍」「橙軍」は、声によって読み間違える

// 場面ごとの文。◯ はその側、● は相手の側になる。1文は25字まで。名前や数字は入れない（同じ文の声を使い回すため）。
// rank が大きいほど大事。cut は、読んでいる途中の文を止めて読む
export const SCENES = {
  start: { rank: 9, lines: ["さあ、机の上の戦いが始まります！", "両チーム、位置につきました！", "小さな兵士たちの、大きな戦いです！"] },
  win: { rank: 9, cut: true, lines: ["決着！ ◯の勝利です！", "勝負あり！ 勝ったのは◯！", "◯、見事な勝利です！"] },
  draw: { rank: 9, cut: true, lines: ["決着つかず！ 引き分けです！", "なんと、引き分け！", "両チームゆずらず、引き分けです！"] },
  duel: { rank: 8, lines: ["どちらも残りひとり！ 一騎打ちです！", "ついに、ひとり対ひとり！"] },
  last: { rank: 7, lines: ["◯、残りはたったひとり！", "◯、最後のひとりです！", "あとひとり！ ◯、追いつめられた！"] },
  flip: { rank: 6, lines: ["逆転！ ◯が上回りました！", "ひっくり返した！ ◯がリード！", "流れが変わった！ ◯が前に出ます！"] },
  hurry: { rank: 5, lines: ["残り時間、あとわずか！", "まもなく時間切れです！", "さあ、最後の攻防です！"] },
  die: { rank: 4, lines: ["◯の兵士が倒れた！", "◯、ひとり失いました！", "◯に、痛い一撃です！", "●が、ひとり倒しました！"] },
  frag: { rank: 3, lines: ["◯、手榴弾を投げた！", "◯の手榴弾！ 逃げられるか！", "◯、爆発で勝負に出ます！"] },
  smoke: { rank: 2, lines: ["◯、煙幕を張りました！", "煙が広がる！ ◯の煙幕です！", "◯、煙で姿をかくします！"] },
  wall: { rank: 1, lines: ["◯、どのうを積み始めた！", "◯、守りを固めます！", "◯、壁を作っています！"] },
};

// 番号から文を組み立てる。知らない番号なら null
export function lineOf(id) {
  const [, match, scene, side, count] = /^(\d{1,9})-([a-z]+)-(blue|orange|both)-(\d{1,4})$/.exec(id) ?? [];
  if (!scene || !Object.hasOwn(SCENES, scene)) return null;
  const { lines } = SCENES[scene], text = lines[(Number(match) + Number(count)) % lines.length];
  if (side === "both") return /[◯●]/.test(text) ? null : { id, voice: "host", text };
  return { id, voice: "host", text: text.replace("◯", TEAM[side]).replace("●", TEAM[other(side)]) };
}

// 実況で使う文の全部。大事な場面から並べる
export const allLines = () => Object.entries(SCENES).sort(([, a], [, b]) => b.rank - a.rank)
  .flatMap(([scene, { lines }]) => lines.flatMap((text, i) => (/[◯●]/.test(text) ? SIDES : ["both"]).map((side) => lineOf(`0-${scene}-${side}-${i}`))));

// 読み終わるまでの、おおよその秒数
export const secondsOf = (text) => 0.6 + [...text].length * 0.14;

export class Commentator {
  constructor(matchNo) { Object.assign(this, { matchNo, counts: {}, waiting: null, freeAt: 0, lead: 0, last: {}, hurried: false, started: false, over: false }); }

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

    const sideOf = (id) => battle.units.find((u) => u.id === id)?.side;
    for (const [name, a, b, c] of events) {
      if (name === "throw") note(c, sideOf(a)); // c は frag か smoke
      else if (name === "wall") note("wall", b);
      else if (name === "die") note("die", sideOf(a));
    }
    if (!this.hurried && RULES.timeLimit - now <= HURRY) { this.hurried = true; note("hurry"); }
    const left = Object.fromEntries(SIDES.map((s) => [s, battle.alive(s).length])), lead = Math.sign(left.blue - left.orange);
    if (lead && this.lead && lead !== this.lead) note("flip", lead > 0 ? "blue" : "orange");
    if (lead) this.lead = lead;
    const alone = SIDES.filter((s) => left[s] === 1), fresh = alone.filter((s) => !this.last[s]);
    for (const s of fresh) this.last[s] = true;
    if (fresh.length) note(alone.length === 2 ? "duel" : "last", alone.length === 2 ? "both" : fresh[0]);

    const w = this.waiting;
    if (!w || now < this.freeAt) return null;
    this.waiting = null;
    // 待っている間に並び直されていたら、逆転とは言わない
    const gone = w.scene === "flip" && lead !== (w.side === "blue" ? 1 : -1);
    return gone || now - w.at > FRESH ? null :this.say(w.scene, w.side, now);
  }

  say(scene, side, now) {
    const count = (this.counts[scene] = (this.counts[scene] ?? 0) + 1), line = lineOf(`${this.matchNo}-${scene}-${side}-${count}`);
    this.freeAt = now + secondsOf(line.text);
    return { lines: [line], cut: !!SCENES[scene].cut };
  }
}
