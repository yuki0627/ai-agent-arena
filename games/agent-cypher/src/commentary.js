// 実況。何を、いつ読むかを決める。AI は呼ばず、決まった文に機体の色・型・名前を入れる。
//   1戦ぶんは、戦闘を計算した時に全部決まる。結果が先に伝わらないよう、画面へ配るのは鳴らす時刻になってから（room.js）。
//   返すのは合図の一覧: { at: 始まりからのミリ秒, cut: いまの文を止めて読むか, lines: [{ id, voice, text }] }
//   数字は合成音声が読み間違えやすいので、ひらがなで書く。色と型だけの文は、何試合しても同じ音声を使い回せる。
import { RULE, TICK } from "../public/engine.js";
import { typeName } from "../public/presets.js";
import { INTRO_MS, fightMs, msAt } from "../public/timeline.js";

const COLOR = ["赤", "青", "黄色", "緑"]; // public/util.js の COLORS と同じ順
const GROUP = ["エー", "ビー", "シー", "ディー", "イー"], RANK = ["いちい", "にい", "さんい", "よんい"];
const BIG_HIT = 12; // 「大きな一撃」と呼ぶダメージ
export const POOL = {
  open: ["さあ、注目の一戦です！", "全機、位置につきました！", "勝ち残るのは、どの機体か！"],
  go: ["試合開始！", "いま、動き出した！", "戦闘開始です！"],
  first: ["最初の攻撃が当たった！", "さあ、ぶつかり合いだ！", "先に仕掛けた！"],
  melee: ["強烈な一撃！", "重い一撃が入った！", "これは痛い！", "まともに食らった！"],
  missile: ["ミサイルが命中！", "ミサイルが直撃だ！"],
  zone: ["円が縮み始めた！", "安全な場所が狭くなる！", "さあ、中央へ追い込まれる！"],
  duel: ["ここからは、一騎打ちだ！", "残るは、ふたつの機体だけ！", "最後の勝負です！"],
  finish: ["決着！", "勝負あり！", "決まったあ！"],
  timeup: ["時間切れ！ 判定です！"],
};
const hash = (s) => { let n = 2166136261; for (const c of s) n = Math.imul(n ^ c.codePointAt(0), 16777619) >>> 0; return n; };
// 同じ id なら、いつも同じ文になる。1戦の中で続けて同じ文は出さない
const pick = (kind, no, i = 0) => POOL[kind][(hash(`${no}-${kind}`) + i) % POOL[kind].length];
const line = (id, text) => ({ id, voice: "host", text });
// 声に出す名前。記号は読まない（[ ] などは、読み方の指示として働くことがある）。記号だけの名前は、機体の型で呼ぶ
export const spoken = (name, type = "standard") => name.normalize("NFKC").replace(/[\p{P}\p{S}\s]+/gu, " ").trim() || typeName(type);
const KO = { zone: (a) => `${COLOR[a]}が、円の外で脱落！`, by: (a, b) => `${COLOR[a]}が、${COLOR[b]}を撃破！`, both: "なんと、同時に脱落！", heal: (a) => `${COLOR[a]}が、回復した！` };
const TITLE = { semi: (g) => `準決勝、${GROUP[g]}組！`, qual: (g) => `予選、${GROUP[g]}組！`, final: ["いよいよ、決勝です！", "決勝の、次の戦いです！", "決勝も、最後の戦いです！"] };
const TABLE = { qualified: "準決勝へ進む機体が、出そろいました！", finalists: "決勝へ進む機体が、決まりました！" };
export const speakMs = (text) => 500 + [...text].length * 130; // 読む長さの見込み

// 機体の紹介。大会で、戦いの前の画面に出す
export function introCue(match, players) {
  const title = match.stage === "final" ? TITLE.final[match.round] : TITLE[match.stage](match.group);
  return { at: 0, cut: true, lines: [line(`${match.id}-title`, title), ...players.map((p, i) => line(`${match.id}-in${i}`, `${COLOR[i]}、${typeName(p.type)}、${spoken(p.name, p.type)}！`))] };
}

// 1戦ぶん。大事な文から場所を取り、重なる時は少し遅らせるか、読まない
export function battleCues(rec, no, names) {
  const end = INTRO_MS + fightMs(rec) + 350, taken = [], cues = [];
  const add = (at, id, texts, { late = 0, cut = false } = {}) => {
    const need = texts.reduce((n, t) => n + speakMs(t), 0); let from = at;
    for (const [a, b] of [...taken].sort((x, y) => x[0] - y[0])) if (from < b && from + need > a) from = b;
    if (from - at > late || (from < end && from + need > end)) return; // 決着の声にかぶる文は読まない
    taken.push([from, from + need]); cues.push({ at: Math.round(from), cut, lines: texts.map((t, i) => line(`${no}-${id}${i || ""}`, t)) });
  };
  const of = (type) => rec.events.filter((e) => e.type === type), ms = (t) => msAt(rec, t), outs = of("out"), hits = of("hit");
  const alone = rec.bots.filter((b) => b.alive).length === 1, win = rec.ranking[0].who;
  taken.push([end, Infinity]); cues.push({ at: Math.round(end), cut: true, lines: [line(`${no}-finish`,`${pick(rec.ticks >= RULE.SECONDS * TICK && !alone ? "timeup" : "finish", no)} 勝者、${names[win]}！`)] }); // 1つの文にする。分けると、すぐ後の順位の合図で名前が捨てられることがある
  add(150, "open", [pick("open", no)], { cut: true });
  add(INTRO_MS, "go", [pick("go", no)], { cut: true });
  // 撃破。同じ瞬間に2機落ちたら1つにまとめる。最後の撃破は、決着の声が受け持つ
  let left = 4;
  for (const t of new Set(outs.map((e) => e.t))) {
    const now = outs.filter((e) => e.t === t); left -= now.length; if (t >= rec.ticks) continue;
    const [e] = now, text = now.length > 1 ? KO.both : e.by === null ? KO.zone(e.who) : KO.by(e.by, e.who);
    add(ms(t), `out${t}`, left === 2 ? [text, pick("duel", no)] : [text], { late: 1500, cut: true });
    if (!cues.some((c) => c.lines[0].id === `${no}-out${t}`)) add(ms(t), `out${t}`, [text], { late: 1500, cut: true });
  }
  if (RULE.ZONE_START * TICK < rec.ticks) add(ms(RULE.ZONE_START * TICK), "zone", [pick("zone", no)], { late: 2500 });
  if (hits.length) add(ms(hits[0].t), "first", [pick("first", no)], { late: 800 });
  for (const e of of("heal")) add(ms(e.t), `heal${e.t}`, [KO.heal(e.who)], { late: 1000 });
  let n = 0, last = -Infinity;
  for (const e of hits) if (e.kind !== "gun" && e.dmg >= BIG_HIT && e.t < rec.ticks && ms(e.t) - last > 5000) { const had = cues.length; add(ms(e.t), `big${e.t}`, [pick(e.kind, no, n)], { late: 300 }); if (cues.length > had) { n++; last = ms(e.t); } }
  return cues.sort((a, b) => a.at - b.at);
}

// 結果の画面。順位は色で読む。rows は cup.js の scored（反則は最後に並ぶ）
export const resultCue = (no, rows, cut) => ({ at: 0, cut, lines: [line(`${no}-rank${rows.map((r) => r.who + (r.dq ? "x" : "")).join("")}`, rows.map((r, i) => (r.dq ? `${COLOR[r.who]}は、反則。` : `${RANK[i]}、${COLOR[r.who]}。`)).join(""))] });
export const tableCue = (kind) => (TABLE[kind] ? { at: 0, cut: true, lines: [line(`cup-${kind}`, TABLE[kind])] } : null);
export const championCue = (name, type) => ({ at: 0, cut: true, lines: [line("cup-champion", `優勝は、${spoken(name, type)}！ おめでとうございます！`)] });

// 名前も反則も入らない、どの試合でも使い回す文の全部。先に音声を作っておくため（say.js）
export function fixedLines() {
  const four = [0, 1, 2, 3], orders = four.flatMap((a) => four.filter((b) => b !== a).flatMap((b) => four.filter((c) => c !== a && c !== b).map((c) => [a, b, c, 6 - a - b - c])));
  // 続けて読む文は battleCues と同じく別々の文。勝者の名前が続く「決着」は、ここには入らない
  const list = [...Object.entries(POOL).filter(([k]) => k !== "finish" && k !== "timeup").flatMap(([, v]) => v), KO.both, ...four.flatMap((a) => [KO.zone(a), KO.heal(a), ...four.filter((b) => b !== a).map((b) => KO.by(a, b))]),
    ...GROUP.map((_, g) => TITLE.qual(g)), TITLE.semi(0), TITLE.semi(1), ...TITLE.final, ...Object.values(TABLE), ...orders.map((o) => resultCue(0, o.map((who) => ({ who })), false).lines[0].text)];
  return list.map((text, i) => line(`fixed-${i}`, text));
}
