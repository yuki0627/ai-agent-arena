// 部屋の状態から、その役割に見せてよいものだけを組み立てる純粋関数。
// 「消す」のではなく「見せてよいものを1つずつ書き写す」。項目が増えても、ここに書かない限り外へ出ない。
import { SIDES, other, total, lastBid, legalBids, minCount, probability, atEdge } from "./engine.js";
import { PRESETS, STAGE_MS } from "../public/presets.js";
import { currentLines } from "./lines.js";
import { VOTE_MS, revealPlan } from "../public/reveal.js";
import { TRICKS } from "../public/tricks.js";
import { mergeTricks } from "../../../site/tricks.js";

const PHASE = { bidding: "bidding", round_over: "reveal", match_over: "match_over" };
const KIND_CATCH = { human: "己の口先ひとつで勝負", ai: "オリジナル作戦で参戦", program: "確率だけを信じる練習相手" };

// 相手にも会場にも見えるキャッチコピー。本人が書いた公開用の一言か、見本のもの。
// 作戦の文章からは作らない（作戦の中身が推測できてしまうため）
export const catchOf = (a) => a.intro || (a.kind === "human" ? null : PRESETS.find((p) => p.name === a.name)?.catch) || KIND_CATCH[a.kind];

const publicAuto = (a) => (a ? { fallback: !!a.fallback, replaced: !!a.replaced, reason: a.reason || "" } : null);
const spoken = (b) => ({ by: b.by, count: b.count, face: b.face, say: b.say, auto: publicAuto(b.auto) });
// 本音を渡すのは、観戦者と言った本人だけ。作戦の中身が読めてしまうので、ラウンドや試合が終わっても相手には渡さない
const thinkFor = (role, x) => (role === "spectator" || role === x.by ? { think: x.think } : {});
// asked は、このダウトを観客に聞いた宣言（開ける演出の長さが変わる。public/reveal.js）
const opened = (b, role) => ({ ...spoken(b), ...thinkFor(role, b), truth: b.truth, actual: b.actual, ...(b.asked && { asked: true }) });
// 終わったラウンドの出目。運命のサイコロがあれば fate に [目]
const diceOf = (h) => ({ blue: [...h.dice.blue], red: [...h.dice.red], ...(h.fate && { fate: [h.fate] }) });

// 終わったラウンド。相手の本音のほかは、全員に公開してよい
const finished = (h, role) => ({
  round: h.round, starter: h.starter, dice: diceOf(h), bids: h.bids.map((b) => opened(b, role)),
  challenge: { by: h.challenge.by, say: h.challenge.say, ...thinkFor(role, h.challenge), auto: publicAuto(h.challenge.auto) },
  actual: h.actual, truth: h.truth, winner: h.winner, ...(h.fate && { fate: h.fate }), ...(h.asked && { asked: true }),
});

function gameView(g, role) {
  const over = g.phase !== "bidding", all = over || role === "spectator", last = lastBid(g);
  // 運命のサイコロがあるラウンドは、開けるまで、本当かどうか（目の数）を観戦の画面にも渡さない。そこから運命の目が分かるため
  const known = over || (role === "spectator" && !g.fate);
  // 確率は「宣言を受けた側」の出目から計算する。プレイヤーには、自分が受けた側の時だけ渡す
  const asker = last && other(last.by), oddsOk = !over && last && (role === "spectator" || role === asker);
  return {
    round: g.round, starter: g.starter, turn: over ? null : g.turn, score: { ...g.score }, count: { ...g.count }, total: total(g), winner: g.winner,
    dice: Object.fromEntries(SIDES.map((s) => [s, all || role === s ? [...g.dice[s]] : null])),
    bids: g.bids.map((b) => (known ? opened(b, role) : { ...spoken(b), ...thinkFor(role, b) })),
    odds: oddsOk ? probability(g.dice[asker], g.count[last.by] + (g.fate ? 1 : 0), last.count, last.face) : null,
    history: g.history.map((h) => finished(h, role)),
    ...(g.fate && { fate: { value: over ? g.fate : null } }), // 運命のサイコロがある。目は、開けた後だけ
  };
}

// 崖っぷちの側。見せているラウンドが始まった時の勝ち数で決める（開けている間に、結果が分からないように）
function edgeOf(g) {
  if (g.phase === "bidding") return SIDES.filter((s) => atEdge(g, s));
  const before = scoreBefore(g);
  return SIDES.filter((s) => atEdge({ opt: g.opt, ...before }, s));
}
// 開け終わったラウンドが始まる前の、勝ち数とサイコロの数
function scoreBefore(g) {
  const { winner } = g.history.at(-1), score = { ...g.score }, count = { ...g.count };
  score[winner] -= 1; if (g.opt.mode === "dice") count[other(winner)] += 1;
  return { score, count };
}

// 「ウソをつくと影が笑う」が働くのは、両方が AI か練習プログラムの試合だけ
export const shadowOn = (config, tricks) => tricks.shadow && SIDES.every((s) => config.sides[s].kind !== "human");

// 自分の番の人間に見せる選択肢。自分の出目だけから計算する
function optionsFor(g, side) {
  const own = g.dice[side], unknown = g.count[other(side)] + (g.fate ? 1 : 0), max = total(g), low = legalBids(g)[0] || null, faces = [];
  for (let face = 1; face <= 6; face++) {
    const min = minCount(g, face), odds = {};
    if (min) for (let c = min; c <= max; c++) odds[c] = probability(own, unknown, c, face);
    faces.push({ face, min, odds });
  }
  return { canDoubt: !!lastBid(g), max, low, faces };
}

export function statsView(s) {
  if (!s) return null;
  const a = s.ai;
  return {
    matchStartedAt: s.startedAt, matchEndedAt: s.endedAt, durationMs: s.endedAt ? s.endedAt - s.startedAt : null,
    totalMoves: s.moves, totalRounds: s.rounds,
    aiStats: { calls: a.calls, fallbacks: a.fallbacks, totalLatencyMs: a.totalMs, avgLatencyMs: a.turns ? Math.round(a.totalMs / a.turns) : null, minLatencyMs: a.minMs, maxLatencyMs: a.maxMs, model: a.model },
  };
}

// 勝者予想。人数だけを渡し、だれが何に入れたかは渡さない。right は、試合が終わった時の当たった人数
function votesView(votes, g) {
  const { blue = 0, red = 0 } = votes ?? {};
  return { open: !g, blue, red, total: blue + red, right: g?.phase === "match_over" ? { blue, red }[g.winner] : null };
}

// 観客に見せる途中経過。対戦する2人の両方に、もう見えているものだけ（いまの宣言と、ダウトの結果）。出目・確率・ひとこと・本音は入れない
const sinceDoubt = (room, now) => now - (room.openedAt ?? 0);
// 終わったラウンドを、どの順番と時刻で見せるか。画面（public/room.js）も、届いた view から同じ計算をする
export const planOf = (room, r) => revealPlan({ dice: diceOf(r), bid: r.bids.at(-1), say: r.challenge.say, tricks: mergeTricks(TRICKS, room.config.tricks) });
function storyView(g, room, now) {
  const last = lastBid(g), over = g.phase !== "bidding", r = over ? g.history.at(-1) : null;
  return {
    turn: over ? null : g.turn, bid: last ? { by: last.by, count: last.count, face: last.face } : null,
    doubt: r && { by: r.challenge.by, actual: r.actual, truth: r.truth, winner: r.winner, waits: planOf(room, r).at.slice(2).map((ms) => ms - sinceDoubt(room, now)), wait: planOf(room, r).at[2] - STAGE_MS[2] - sinceDoubt(room, now) }, // wait は、更新する前から開いている画面のための、前の形。waits は、会場の画面より先に答えを出さないための、判定と優勝までの待ち時間
  };
}

// 観客（予想だけができる URL）。鍵なしで開けるので、対戦相手に見えてもよいものだけにする。出目・ひとこと・本音・作戦は入れない
function audienceView(room, info) {
  const g = room.game, base = { roomId: room.id, role: "audience", rev: room.rev, now: info.now ?? 0 };
  if (room.crowd) return { ...base, crowd: true }; // 予想も「ウソ」「本当」も観客席で受け付ける（public/vote.js）。試合の途中経過は、カップを開ける前に答えが分かるので渡さない
  return {
    ...base, phase: g ? PHASE[g.phase] : "lobby", matchNo: room.matchNo, mode: room.config.mode,
    players: Object.fromEntries(SIDES.map((s) => { const a = room.config.sides[s]; return [s, { name: a.name, kind: a.kind, catch: catchOf(a) }]; })),
    result: g ? { round: g.round, score: { ...g.score }, count: { ...g.count }, winner: g.winner } : null, story: g ? storyView(g, room, info.now ?? 0) : null, votes: votesView(info.votes, g),
  };
}

// 観客が「ウソ」「本当」を選んでいる間。戦っている人の画面には、まだ答えを渡さない（その人が、別の端末で答えられないように）
const holding = (room, now) => room.game?.phase !== "bidding" && !!room.game?.history.at(-1).asked && sinceDoubt(room, now) < VOTE_MS;
const isAnswer = ({ id }) => /-(count|verdict|winner)$/.test(id);
// その間、戦っている人には渡さない読み上げの文
export const answersIn = (room, now) => (holding(room, now) ? currentLines(room).filter(isAnswer).map((x) => x.id) : []);
// その間に、戦っている人へ渡すもの。ダウトの前から見えていた物と、ダウトのひとことだけ
function heldView(g, side) {
  const r = g.history.at(-1), { score, count } = scoreBefore(g), shown = (b) => ({ ...spoken(b), ...thinkFor(side, b) }), bids = r.bids.map((b) => ({ ...shown(b), ...(b.asked && { asked: true }) }));
  return {
    round: r.round, starter: r.starter, turn: null, score, count, total: r.dice.blue.length + r.dice.red.length + (r.fate ? 1 : 0), winner: null, odds: null,
    dice: { [side]: [...r.dice[side]], [other(side)]: null }, bids,
    history: [...g.history.slice(0, -1).map((h) => finished(h, side)), { round: r.round, starter: r.starter, dice: null, bids, challenge: { by: r.challenge.by, say: r.challenge.say, ...thinkFor(side, r.challenge), auto: publicAuto(r.challenge.auto) }, actual: null, truth: null, winner: null, asked: true }],
    ...(r.fate && { fate: { value: null } }),
  };
}

// room = { id, config, ready, matchNo, rev, game, stats, aiCalls }、info = { now, presence, votes, aiReady, aiLimit }
export function buildClientView(room, role, info = {}) {
  if (role === "audience") return audienceView(room, info);
  if (role !== "spectator" && !SIDES.includes(role)) throw new Error("unknown role");
  const g = room.game, hold = role !== "spectator" && holding(room, info.now ?? 0), phase = hold ? "reveal" : g ? PHASE[g.phase] : "lobby", players = {}; // hold の間は、試合が決まったことも分からないように
  for (const s of SIDES) {
    const a = room.config.sides[s];
    players[s] = { name: a.name, kind: a.kind, catch: catchOf(a), ready: !!room.ready[s], connected: !!info.presence?.[s] };
    if (role === s) players[s].strategy = a.strategy;
    if (role === s || role === "spectator") players[s].intro = a.intro ?? "";
  }
  const view = {
    roomId: room.id, role, rev: room.rev, now: info.now ?? 0, phase, matchNo: room.matchNo, mode: room.config.mode, tricks: mergeTricks(TRICKS, room.config.tricks), aiReady: !!info.aiReady, hosted: !!info.hosted, // hosted: 観戦画面（会場の進行役）が開いている
    players, game: g ? (hold ? heldView(g, role) : gameView(g, role)) : null, stats: statsView(room.stats && hold ? { ...room.stats, endedAt: null } : room.stats), options: null, lines: hold ? currentLines(room).filter((x) => !isAnswer(x)) : currentLines(room), ...(hold && { hold: true }),
  };
  if (phase === "reveal" || phase === "match_over") view.since = sinceDoubt(room, view.now); // ダウトからの経過（ミリ秒）。途中から見た画面が、続きから見せるために使う
  if (view.tricks.edge && g) view.edge = edgeOf(g);
  if (role === "spectator") {
    Object.assign(view, { aiUsage: { used: room.aiCalls, limit: info.aiLimit ?? null }, votes: votesView(info.votes, g), waits: !!info.waits });
    if (room.crowd) view.crowd = { screen: room.crowd.screen };
    if (phase === "match_over" && room.best) view.best = room.best.map(({ name, score, best }) => ({ name, score, best }));
    // 運命のサイコロがあるラウンドは、本当かどうかが分からないので null
    if (phase === "bidding" && shadowOn(room.config, view.tricks)) view.shadow = { lie: g.bids.length && !g.fate ? !g.bids.at(-1).truth : null };
  } else {
    if (room.crowd) view.crowd = true; // 観客席がある。手元の画面は、これを見て、この端末の観客席での名前を決めておく（public/room.js の sit）
    if (phase === "bidding" && g.turn === role && players[role].kind === "human") view.options = optionsFor(g, role);
  }
  return view;
}
