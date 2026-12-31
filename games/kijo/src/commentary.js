// 試合の実況。起きたことから、読む文を1つずつ選ぶ。試合中に AI は呼ばない。
// 使うのは、両方の画面に出ていることだけ（道具、撃った後の狙い撃ち、倒れた兵士とその番号・場所、人数、時間、勝敗）。
// 狙い撃ちの準備、兵士の行き先、作戦は使わない。声を聞いた相手に伝わってしまうため。
//
// 文の番号（id）は「試合-場面-側-その場面の何回目か」。兵士の番号か場所の入る文は、後ろに「-n番号」か「-p場所」が付く。
// どの言い方にするかも番号だけで決まるので、声を作る側は、番号から lineOf() で同じ文を組み立て直せる。
import { DESKS } from "../public/shared/desks.js";
import { RULES, SIDES, other } from "../public/shared/rules.js";

const HURRY = 20; // 「残りわずか」を読む時の、残り秒数。画面の時計の色が変わるのと同じ
const FRESH = 1.2; // 前の文を読んでいる間に起きたことを、待っておく長さ（秒）。古くなったら読まない
const QUIET = 8; // 読む文がないまま、この長さ（秒）が過ぎたら、いまの戦況を読む
const ROUT = 3; // 人数の差がこれだけ開いたら、大差と読む
const EARLY = RULES.timeLimit / 3, LATE = RULES.timeLimit / 2; // 序盤と読むのはここまで、後半戦と読むのはここから（始まってからの秒数）
const TEAM = { blue: "青チーム", orange: "オレンジチーム" }; // 「青軍」「橙軍」は、声によって読み間違える
// 場所の名前に使う、戦場の大きな物と、その真ん中。CLOSE より近い時だけ「近く」と言う
const PLACES = Object.assign({}, ...Object.values(DESKS).map((d) => d.places)), CLOSE = 0.1;

// 場面ごとの文。◯ はその側、● は相手の側になる。1文は25字まで。
// lines はいつでも使える文。num は兵士の番号（#）、at は場所（△）の入る文で、分かる時だけ、lines と交ぜて使う。
// rank が大きいほど大事。cut は、読んでいる途中の文を止めて読む。
// 倒した側をほめる文は入れない。味方の手榴弾で倒れることもあるため
// win と draw のほかには、「決めたのは」のように、試合が終わったと聞こえる文も入れない
export const SCENES = {
  start: { rank: 14, lines: ["さあ、机の上の戦いが始まります！", "両チーム、位置につきました！", "小さな兵士たちの、大きな戦いです！", "いつもの机が、いま戦場に変わる！"] },
  win: { rank: 14, cut: true, lines: ["決着！ ◯の勝利です！", "勝負あり！ 勝ったのは◯！", "◯、見事な勝利です！", "これで決まった！ ◯の勝ち！"] },
  draw: { rank: 14, cut: true, lines: ["決着つかず！ 引き分けです！", "なんと、引き分け！", "両チームゆずらず、引き分けです！"] },
  duel: { rank: 13, lines: ["どちらも残りひとり！ 一騎打ちです！", "ついに、ひとり対ひとり！"] },
  last: { rank: 12, lines: ["◯、残りはたったひとり！", "◯、最後のひとりです！", "◯、もうひとりしかいない！"], num: ["◯、残ったのは#番だけ！"] },
  flip: { rank: 11, lines: ["逆転！ ◯が上回りました！", "ひっくり返した！ ◯がリード！", "流れが変わった！ ◯が前に出ます！"] },
  // 仕掛け「ピンセットの救助」。下りてきた時と、兵士が戻った時
  rescue: { rank: 11, lines: ["ピンセットが下りてきた！ ◯を救助！", "助けが来た！ ◯にピンセットです！"] },
  back: { rank: 10, lines: ["◯、ひとり戦場に戻りました！", "復帰しました！ ◯、反撃なるか！"], num: ["◯の#番が復帰しました！"] },
  // 仕掛け「観客が机に物を落とす」。影が出た時。読み終わる頃に落ちるので、落ちた時の文は持たない
  shadow: { rank: 9, lines: ["上から何か落ちてくる！ 逃げろ！", "大きな影だ！ 何かが降ってくる！"] },
  clash: { rank: 10, lines: ["相打ちだ！ 両チームに痛手！", "ほぼ同時に倒れた！ 激しい戦いです！", "両チーム、兵士を失いました！"] },
  multi: { rank: 10, lines: ["◯、まとめて倒された！", "なんと、一気に倒れた！", "大打撃！ ◯がくずれる！"], at: ["△の近くで、まとめて倒れた！"] },
  rout: { rank: 9, lines: ["◯、大差をつけました！", "◯が圧倒しています！", "これは、一方的な展開だ！", "●、もう後がない！"] },
  hurry: { rank: 8, lines: ["残り時間、あとわずか！", "まもなく時間切れです！", "さあ、最後の攻防です！", "時間がない！ 勝負をかけるか！"] },
  snipe: {
    rank: 7, lines: ["◯の狙い撃ちが決まった！", "狙い撃ち、命中！", "お見事！ ◯、正確な射撃です！", "狙いすました一発だ！", "とらえた！ ◯の狙い撃ち！", "これは、しびれる一発！", "◯の一発が当たりました！"],
    num: ["◯の#番、狙い撃ち命中！"], at: ["△の近くへ、狙い撃ちが決まる！"],
  },
  first: { rank: 6, lines: ["最初に倒れたのは、◯！", "試合が動いた！ ◯、ひとり失う！", "先に痛手を負ったのは、◯！"] },
  die: {
    rank: 5, lines: ["◯の兵士が倒れた！", "またひとり倒れた！", "◯、ひとり失いました！", "ここで、ひとり脱落！", "◯に、痛い一撃です！", "◯、苦しくなってきた！", "この一撃は大きい！"],
    num: ["◯の#番が倒れた！", "◯、#番を失いました！", "ここで◯の#番が脱落！"], at: ["△の近くで、◯が倒れた！", "◯、△のそばでひとり失う！"],
  },
  frag: {
    rank: 4, lines: ["◯、手榴弾を投げた！", "手榴弾が飛ぶ！ 逃げろ、逃げろ！", "◯の手榴弾！ 逃げられるか！", "投げた！ 爆発するぞ！", "◯、爆発で勝負に出ます！", "危ない！ 手榴弾だ！"],
    num: ["◯の#番が、手榴弾を投げた！"], at: ["△の近くに、手榴弾が飛ぶ！", "手榴弾は、△のそばへ！"],
  },
  smoke: { rank: 3, lines: ["◯、煙幕を張りました！", "煙が広がる！ 何も見えない！", "◯、煙で姿をかくします！", "煙幕だ！ この間に動けるか！"], at: ["△の近くに、煙幕が飛ぶ！"] },
  wall: { rank: 2, lines: ["◯、どのうを積みます！", "どのうの壁ができていきます！", "◯、どのうを積み始めた！", "◯、壁を作っています！"], at: ["△の近くに、どのうを積みます！"] },
  // ここから下は、しばらく何も読んでいない時の戦況。watch の最後で選ぶ
  ahead: { rank: 1, lines: ["◯がリードしています！", "人数では、◯が上です！", "◯、このまま押し切るか！", "●、ここから巻き返せるか！", "◯、優位に立っています！"] },
  even: { rank: 1, lines: ["人数は互角！ 目が離せません！", "どちらもゆずりません！", "まだ分からない！ 互角の戦いです！", "息づまる攻防です！", "次の一手が、勝負を分ける！"] },
  early: { rank: 1, lines: ["まだ序盤、ここからです！", "時間はまだ、たっぷりあります！", "戦いは、始まったばかりです！"] },
  late: { rank: 1, lines: ["試合は後半戦です！", "残り時間が減ってきました！", "時間との勝負にもなってきた！"] },
};
// 側の名前が入る文が1つでもある場面は、番号に必ず青か橙が付く。それ以外は both
const sided = (scene) => SCENES[scene].lines.some((text) => /[◯●]/.test(text));
// 大事さの区切り。いま読んでいる文より上の区切りのことが起きたら、途中でも読み替える
const level = (rank) => (rank >= 10 ? 3 : rank >= 5 ? 2 : rank >= 4 ? 1 : 0);

// 何番目の文を使うか。始まりと進む幅を試合ごとに変え、全部を1回ずつ使うまで同じ文に戻らない
const gcd = (a, b) => (b ? gcd(b, a % b) : a);
function order(match, scene, count, n) {
  let h = 7;
  for (const c of `${scene}${match}`) h = (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0;
  const steps = Array.from({ length: n }, (_, i) => i + 1).filter((s) => gcd(s, n) === 1);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h = Math.imul(h ^ (h >>> 12), 0x297a2d39); h = (h ^ (h >>> 15)) >>> 0; // 番号が1つ違うだけでも、大きく変える
  return ((h >>> 3) % n + count * steps[(h >>> 9) % steps.length]) % n;
}

// 番号から文を組み立てる。知らない番号なら null。tone は声だけに付く演技の札で、字幕には出ない。
// 兵士の番号を読む文には付けない（数字に札を付けると、聞き取りにくくなるため）
export function lineOf(id) {
  const [, match, scene, side, count, number, place] = /^(\d{1,9})-([a-z]+)-(blue|orange|both)-(\d{1,4})(?:-n([1-9])|-p([a-z]+))?$/.exec(id) ?? [];
  if (!scene || !Object.hasOwn(SCENES, scene) || sided(scene) !== (side !== "both")) return null;
  if (number > RULES.soldiers || (place && !Object.hasOwn(PLACES, place))) return null;
  const lines = SCENES[scene][number ? "num" : place ? "at" : "lines"];
  if (!lines) return null;
  const text = lines[order(match, scene, Number(count), lines.length)].replace("◯", TEAM[side]).replace("●", TEAM[other(side)]).replace("#", number).replace("△", PLACES[place]?.[0]);
  return { id, voice: "host", text, ...(!number && { tone: "excited" }) };
}

// 実況で使う文の全部。大事な場面から並べ、番号や場所の入る文は後ろにまとめる。同じ文は1つでよい
export function allLines() {
  const found = new Map(), scenes = Object.entries(SCENES).sort(([, a], [, b]) => b.rank - a.rank);
  const add = (scene, lines, tail) => {
    for (const side of sided(scene) ? SIDES : ["both"]) for (const i of lines.keys()) { const line = lineOf(`0-${scene}-${side}-${i}${tail}`); if (!found.has(line.text)) found.set(line.text, line); }
  };
  for (const [scene, { lines }] of scenes) add(scene, lines, "");
  for (const [scene, { num = [], at = [] }] of scenes) {
    for (let n = 1; n <= RULES.soldiers; n++) add(scene, num, `-n${n}`);
    for (const p of Object.keys(PLACES)) add(scene, at, `-p${p}`);
  }
  return [...found.values()];
}

// 読み終わるまでの、おおよその秒数
export const secondsOf = (text) => 0.6 + [...text].length * 0.14;

// p のすぐ近くにある物。2つ以上の物の近くや、何も無い所では null
function placeOf(field, p) {
  if (!field || !p) return null;
  const near = Object.keys(DESKS[field.desk].places).filter((k) => field.away(p, PLACES[k][1], PLACES[k][2]) <= CLOSE);
  return near.length === 1 ? near[0] : null;
}

export class Commentator {
  constructor(matchNo) { Object.assign(this, { matchNo, counts: {}, waiting: null, freeAt: 0, saying: 0, lead: 0, last: {}, rout: {}, fallen: false, calm: 0, hurried: false, started: false, over: false }); }

  // 配信のたびに呼ぶ。いま読む文があれば { lines, cut, quick } を返す。
  // cut は決着。quick は、読んでいる途中の文を止めて、すぐ読む時に true
  watch(battle, events) {
    // unit は番号を読む兵士、p は起きた場所
    const now = battle.time, note = (scene, side = "both", { unit, p } = {}) => {
      const found = { scene, side, at: now, number: unit?.number, p };
      if (!this.waiting || now - this.waiting.at > FRESH || SCENES[scene].rank >= SCENES[this.waiting.scene].rank) this.waiting = found;
    };
    if (this.over) return null;
    // 始まりの文は、秒読みの間に読む
    if (!this.started) { this.started = true; return this.say("start", "both", now - 3); }
    if (battle.result) { this.over = true; const { winner } = battle.result; return this.say(winner ? "win" : "draw", winner ?? "both", now); }

    const of = (id) => battle.units.find((u) => u.id === id), dead = [];
    for (const [name, a, b, c, d, what, sniped] of events) {
      if (name === "throw") note(c, of(a).side, { unit: of(a), p: battle.nades?.find((n) => n.id === b) }); // c は frag か smoke
      else if (name === "wall") note("wall", b, { p: battle.field?.walls.find((w) => w.id === a) });
      else if (name === "shot" && sniped && what === "body") note("snipe", of(a).side, { unit: of(a), p: { x: b, z: d } }); // 外れた時は読まない
      else if (name === "die") dead.push(of(a));
      else if (name === "shadow") note(name);
      else if (name === "back") this.last[of(a).side] = false; // 1人戻ったので、また残りひとりになったら読む
    }
    if (dead.length) {
      const both = new Set(dead.map((u) => u.side)).size === 2;
      note(both ? "clash" : dead.length > 1 ? "multi" : this.fallen ? "die" : "first", both ? "both" : dead[0].side, { unit: dead[0], p: dead[0] });
      this.fallen = true;
    }
    for (const [name, a] of events) if (name === "rescue" || name === "back") note(name, of(a).side, { unit: of(a) }); // 同じ時に倒れた兵士がいても、こちらを読む
    if (!this.hurried && RULES.timeLimit - now <= HURRY) { this.hurried = true; note("hurry"); }
    const left = Object.fromEntries(SIDES.map((s) => [s, battle.alive(s).length])), gap = left.blue - left.orange, lead = Math.sign(gap), ahead = lead > 0 ? "blue" : "orange";
    if (Math.abs(gap) >= ROUT && !this.rout[ahead]) { this.rout[ahead] = true; note("rout", ahead); }
    if (lead && this.lead && lead !== this.lead) note("flip", ahead);
    if (lead) this.lead = lead;
    const alone = SIDES.filter((s) => left[s] === 1), fresh = alone.filter((s) => !this.last[s]);
    for (const s of fresh) this.last[s] = true;
    if (fresh.length) note(alone.length === 2 ? "duel" : "last", alone.length === 2 ? "both" : fresh[0], { unit: battle.alive(fresh[0])[0] });

    // 待っている間に並び直されていたら逆転とは言わず、差が縮まっていたら大差とは言わない。救助で1人戻っていたら、残りひとりとも言わない
    const w = this.waiting;
    if (w && (now - w.at > FRESH || (w.scene === "flip" && (!lead || ahead !== w.side)) || (w.scene === "last" && left[w.side] !== 1) || (w.scene === "duel" && alone.length < 2) || (w.scene === "rout" && (Math.abs(gap) < ROUT || ahead !== w.side)))) this.waiting = null;
    const busy = now < this.freeAt, quick = busy && !!this.waiting && level(SCENES[w.scene].rank) > level(this.saying);
    if (busy && !quick) return null;
    if (this.waiting) { this.waiting = null; return { ...this.say(w.scene, w.side, now, w, battle.field, quick), t: Math.round(w.at * 1000) / 1000 }; } // t: 起きた時刻（場面の時刻と同じ丸め方）。画面が、飛ばした場面の文を捨てるのに使う
    // 戦況。人数と時間を交互に読む。時間の文は、序盤と、後半戦の「残りわずか」の前だけ。
    // どちらかが残り2人以下になったら、読んでいる間に決着がつくことがあるので、何も言わない
    if (now - this.freeAt < QUIET || Math.min(left.blue, left.orange) < 3) return null;
    const clock = now < EARLY ? "early" : now >= LATE && !this.hurried ? "late" : null;
    if (this.calm++ % 2 && clock) return this.say(clock, "both", now);
    return lead ? this.say("ahead", ahead, now) : this.say("even", "both", now);
  }

  // 番号・場所の入る文と、入らない文を順に使う。どれから始めるかは、試合ごとに変える
  say(scene, side, now, { number, p } = {}, field = null, quick = false) {
    const { num, at, rank, cut } = SCENES[scene], place = at && placeOf(field, p), kinds = ["", ...(num && number ? [`-n${number}`] : []), ...(place ? [`-p${place}`] : [])];
    const next = (key) => (this.counts[key] = (this.counts[key] ?? 0) + 1), tail = kinds[(next(scene) + this.matchNo) % kinds.length], count = next(scene + (tail.slice(0, 2) || "-"));
    const line = lineOf(`${this.matchNo}-${scene}-${side}-${count}${tail}`);
    this.freeAt = now + secondsOf(line.text); this.saying = rank;
    return { lines: [line], cut: !!cut, quick };
  }
}
