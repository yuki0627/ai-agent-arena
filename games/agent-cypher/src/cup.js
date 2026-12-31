// 大会の組み合わせと順位（ルールブック5〜6ページ）。通信も時計も使わない。乱数は rnd（0以上1未満）で受け取る。
import { RULE } from "../public/engine.js";

export const CUP_SIZE = 20;
// 人が少ない時は、練習機だらけにせず、短い大会にする。4人までは全員で決勝3戦、8人までは2組の予選と決勝で全7戦、9人からは全15戦
export const cupSize = (people) => (people <= 4 ? 4 : people <= 8 ? 8 : CUP_SIZE);
export const cupMatches = (cup) => ({ 1: 3, 2: 7 })[cup.groups.length] ?? 15;
export const EDIT_MS = 60000;
export const STAGE = { qual: "予選", semi: "準決勝", final: "決勝" };
const LETTER = "ABCDE";

export function shuffle(list, rnd) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
// 人と練習機を別々に混ぜてから順に配る。人が少ない時も、1つの組に固まらない
export function drawGroups(people, bots, rnd) {
  const n = (people.length + bots.length) / 4, groups = Array.from({ length: n }, () => []);
  [...shuffle(people, rnd), ...shuffle(bots, rnd)].forEach((id, i) => groups[i % n].push(id));
  return groups.map((g) => shuffle(g, rnd));
}

const make = (stage, group, round, players, slots) => ({ id: `${stage}-${group}-${round}`, stage, group, round, players, slots, dq: [], ranking: null, stats: null, seed: null });
export const matchLabel = (m) => (m.stage === "final" ? `決勝 第${m.round + 1}戦` : m.stage === "semi" ? `準決勝 ${LETTER[m.group]}組` : `予選 ${LETTER[m.group]}組 第${m.round + 1}戦`);

// 決勝の3戦。最初の位置は抽選で、次の戦いからは時計回りに1つずつ
//   位置は、機体の並び（色の順）とは別に引く。並びは作戦を直す前に画面へ出るので、そこから位置が分からないように
//   戦場（engine.js の ARENAS）は、1戦ごとに変わる。同じ戦場で時計回りに移るだけだと、隣り合う相手が変わらず、同じ2機の殴り合いから始まりやすい
export const FINAL_ARENAS = ["cross", "duel", "core"];
const finals = (four, rnd) => { const lot = shuffle([0, 1, 2, 3], rnd); return [0, 1, 2].map((r) => ({ ...make("final", 0, r, four, lot.map((s) => (s + r) % 4)), arena: FINAL_ARENAS[r] })); };
export function newCup(people, bots, rnd) {
  const groups = drawGroups(people, bots, rnd), lots = Object.fromEntries(shuffle([...people, ...bots], rnd).map((id, i) => [id, i]));
  if (groups.length === 1) return { groups, lots, matches: finals(groups[0], rnd), at: 0, table: null, semis: null, finalists: groups[0], votes: {}, champion: null };
  // 2戦目は、開始位置を反対側に入れ替える
  const matches = groups.flatMap((g, k) => [make("qual", k, 0, g, [0, 1, 2, 3]), make("qual", k, 1, g, [2, 3, 0, 1])]);
  return { groups, lots, matches, at: 0, table: null, semis: null, finalists: null, votes: {}, champion: null };
}

// 反則（dq）の機体を0点にし、ほかを繰り上げた、その戦いの成績
export function scored(m) {
  const good = m.ranking.filter((r) => !m.dq.includes(r.who)), bad = m.ranking.filter((r) => m.dq.includes(r.who));
  return [...good.map((r, i) => ({ id: m.players[r.who], who: r.who, rank: i + 1, points: RULE.POINTS[i], kills: m.stats[r.who].kills, damage: m.stats[r.who].damage, drawn: r.drawn, dq: false })),
    ...bad.map((r, i) => ({ id: m.players[r.who], who: r.who, rank: good.length + i + 1, points: 0, kills: 0, damage: 0, drawn: false, dq: true }))];
}

// 合計点 → 合計撃破数 → 合計与ダメージ → 最終戦の順位 → 抽選（lots は大会の最初に引いておく）
const KEYS = ["points", "kills", "damage", "last"];
export function compare(p, q) { for (const k of KEYS) if (p[k] !== q[k]) return k === "last" ? p[k] - q[k] : q[k] - p[k]; return 0; }
export function sortRows(rows, lots) {
  return [...rows].sort((p, q) => compare(p, q) || lots[p.id] - lots[q.id]).map((r, i) => ({ ...r, place: i + 1, drawn: rows.some((x) => x.id !== r.id && compare(x, r) === 0) }));
}
export function totals(matches, lots) {
  const rows = new Map();
  for (const m of matches) if (m.ranking) for (const r of scored(m)) {
    const x = rows.get(r.id) ?? { id: r.id, points: 0, kills: 0, damage: 0, last: 9, each: [] };
    x.points += r.points; x.kills += r.kills; x.damage += r.damage; x.last = r.rank; x.each.push(r.points); rows.set(r.id, x);
  }
  return sortRows([...rows.values()], lots);
}
// 決勝の2戦目までの点で、もう優勝が決まっているか。1位が3戦目で最下位、2位が3戦目で1位でも追いつけない時。
//   この時は、3戦目の点を伏せても先が読めるので、「優勝を最後に発表する」演出をしない
//   反則は0点なので、1位の機体が3戦目で反則になったら逆転がある。その時は決まっていなかったことにする
export function settled(cup) {
  const [one, two, last] = stageMatches(cup, "final"); if (!one?.ranking || !two?.ranking) return false;
  const [a, b] = totals([one, two], cup.lots); if (last?.dq.includes(last.players.indexOf(a.id))) return false; return a.points - b.points > RULE.POINTS[0] - RULE.POINTS.at(-1);
}
export const stageMatches =(cup, stage, group) => cup.matches.filter((m) => m.stage === stage && (group === undefined || m.group === group));

// 予選の通過者: 各組1位の5人と、2位のうち成績上位3人
export function qualifiers(cup) {
  const tables = cup.groups.map((_, k) => totals(stageMatches(cup, "qual", k), cup.lots));
  const seconds = sortRows(tables.map((t) => t[1]), cup.lots);
  return { firsts: tables.map((t) => t[0].id), seconds: seconds.slice(0, 3).map((r) => r.id), race: seconds };
}

// 結果を確定して次へ進む。戻り値は次の場面 { phase: "table" | "edit" | "ready" | "vote" }
export function advance(cup, phase, rnd) {
  const m = cup.matches[cup.at];
  if (phase === "result") {
    if (m.stage === "qual" && m.round === 0) return { phase: "edit", who: m.players };
    if (m.stage === "qual") { cup.table = { kind: "group", group: m.group }; return { phase: "table" }; }
    if (m.stage === "semi" && m.group === 0) { cup.at++; return { phase: "ready" }; }
    // 並びは、ここで抽選しておく。進出の画面と決勝で、機体の色が変わらないようにするため
    if (m.stage === "semi") { cup.finalists = shuffle([0, 1].flatMap((g) => totals(stageMatches(cup, "semi", g), cup.lots).slice(0, 2).map((r) => r.id)), rnd); cup.table = { kind: "finalists" }; return { phase: "table" }; }
    if (m.round < 2) return { phase: "edit", who: m.players };
    cup.champion = totals(stageMatches(cup, "final"), cup.lots)[0].id; return { phase: "vote" }; // 合計点と優勝者は、投票の後の表彰で初めて見せる
  }
  if (phase === "table") {
    const { kind } = cup.table; 
    if (kind === "group" && m.group < cup.groups.length - 1) { cup.table = null; cup.at++; return { phase: "ready" }; }
    if (kind === "group" && cup.groups.length === 2) { cup.finalists = shuffle([0, 1].flatMap((g) => totals(stageMatches(cup, "qual", g), cup.lots).slice(0, 2).map((r) => r.id)), rnd); cup.table = { kind: "finalists" }; return { phase: "table" }; }
    if (kind === "group") { const q = qualifiers(cup); cup.semis = shuffle([...q.firsts, ...q.seconds], rnd); cup.table = { kind: "qualified", ...q }; return { phase: "table" }; }
    // 次の戦いの4機は、修正が始まる時に決める。修正の60秒の間に、紹介の声を作っておける
    if (kind === "qualified") {
      for (const g of [0, 1]) cup.matches.push(make("semi", g, 0, cup.semis.slice(g * 4, g * 4 + 4), [0, 1, 2, 3]));
      const { firsts, seconds } = cup.table; cup.table = null; return { phase: "edit", who: [...firsts, ...seconds] }; // 組と位置は紹介まで伏せるので、予選の順に並べて返す
    }
    if (kind === "finalists") {
      cup.matches.push(...finals(cup.finalists, rnd));
      cup.table = null; return { phase: "edit", who: cup.finalists };
    }
  }
  if (phase === "edit") { cup.at++; return { phase: "ready" }; }
  throw new Error(`advance: ${phase}`);
}

// 勝者の予想。出番でない人が、次に始まる1戦の勝者を1機だけ選ぶ。順位にも点にも関わらない
//   受け付けるのは、戦いの前の紹介と、出る4機が決まっている修正時間だけ
export function guessMatch(cup, phase, editing) {
  if (phase === "ready") return cup.matches[cup.at];
  const next = cup.matches[cup.at + 1];
  return phase === "edit" && next && editing.length === 4 ? next : null;
}
// その戦いの勝者を当てた人。guesses は始まる前の予想、calls は最終対決の予想（room.js の call）
export const rightOnes = (m, picks) => { if (!m.ranking || !picks) return []; const [top] = scored(m); return top.dq ? [] : Object.keys(picks).filter((who) => picks[who] === top.id); };
// 参加者ごとの、当てた数。反則や再試合で勝者が変われば、数え直す
//   最終対決の予想（calls）は数えない。戦いの記録は始まる時に全部の画面へ届くので、調べれば勝者が分かってしまい、表彰に使えない
export function guessHits(cup) {
  const hits = {};
  for (const m of cup.matches) for (const who of rightOnes(m, m.guesses)) hits[who] = (hits[who] ?? 0) + 1;
  return hits;
}
// 当てた数の多い順。同じ数の人は同じ順位
export function guessRace(cup) { const hits = guessHits(cup), all = Object.entries(hits).sort((a, b) => b[1] - a[1]); return all.map(([id, n]) => ({ id, hits: n, place: all.filter((x) => x[1] > n).length + 1 })); }

// 一番多く当てた人。誰も当てていなければ null
export function seers(cup) { const hits = guessHits(cup), count = Math.max(0, ...Object.values(hits)); return count ? { count, ids: Object.keys(hits).filter((id) => hits[id] === count) } : null; }

// 人気賞。最多得票、同票なら共同受賞
export function favorites(votes) {
  const count = {}; for (const id of Object.values(votes)) count[id] = (count[id] ?? 0) + 1;
  const top = Math.max(0, ...Object.values(count));
  return { count, winners: top ? Object.keys(count).filter((id) => count[id] === top) : [] };
}
