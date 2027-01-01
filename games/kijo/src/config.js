// 部屋の設定（両者の名前・種別・作戦文と、観客向けの仕掛け）の検査。
import { HttpError } from "./http.js";
import { isDeskChoice } from "../public/shared/desks.js";
import { LIMITS, SAMPLES } from "../public/shared/plan.js";
import { RIVALS, isRival } from "../public/shared/rivals.js";
import { SIDES } from "../public/shared/rules.js";
import { TRICKS } from "../public/tricks.js";
import { mergeTricks } from "../../../site/tricks.js";

export const KINDS = ["human", "ai", "program"];
const DEFAULT_NAME = { blue: "青軍", orange: "橙軍" };
const bad = (message) => new HttpError(400, "bad_config", message);
// 制御文字と、文字の並びを逆転させる記号を取り除く（名前の偽装を防ぐ）
const cleanName = (t) => t.replace(/[\p{Cc}\p{Cf}\s]+/gu, " ").trim();

export const defaultConfig = () => ({
  blue: { name: DEFAULT_NAME.blue, kind: "human", strategy: SAMPLES[0].text },
  orange: { name: DEFAULT_NAME.orange, kind: "human", strategy: SAMPLES[1].text },
});

/* ---------- 効いている仕掛けと、部屋の見積もり。部屋を作る所（server.js）と部屋（room.js）が、同じ物を使う ---------- */
// いま効いている仕掛け。勝ち抜きの部屋では、だれが遊んでも同じ条件になるよう、ルールが変わる物も観客席も入れない
export function activeTricks(config) {
  const on = mergeTricks(TRICKS, config.tricks);
  return SIDES.some((s) => isRival(config[s].rival)) ? { ...on, ...Object.fromEntries(TRICKS.filter((x) => x.rule || x.id === "fan").map((x) => [x.id, false])) } : on;
}
// 観客席を開く設定か
export const hasSeats = (config) => { const on = activeTricks(config); return on.fan || on.drop; };

// 1つの部屋が使う Durable Object の呼び出しの見積もり。3つの画面で1試合を見て数えた（2026-12-31、手元）。
// 1試合に約40回（実況13文の声が、部屋と受付で2回ずつ。それに接続と状態）。人が動かす側は、1人につき約60回を足す（上手な人の操作の数。強い相手だと、半分の試合で74回、1割の試合で96回を超える）
// 並びは、人が動かす側の数（0・1・2人）。cost は3試合分、match は1試合の分。会場用の合言葉がある人の部屋は、match で数える
const PLAIN = { cost: [150, 300, 480], match: [120, 120, 160] };
// 観客席がある部屋の分。通信をつないだ実測ではなく、本物の観客席の処理に作り物のスマホをつなぎ、計算して数えた真ん中の値（2026-12-31、手元）。
// 全員が声援を休まず押し続けるとして、1試合に、観客2人なら約86回、20人なら約240回（いちばん長い試合で約390回）が加わる。試合の始めから声援を送れるようにして増えたので、36試合ずつ測り直した（2027-01-01）。cost は観客2人（90回）の3試合分、match は観客20人（245回）の1試合分（40・100・160 + 245）
const SEATS = { cost: [420, 570, 750], match: [285, 345, 405] };
export function priceOf(config) {
  const { cost, match } = hasSeats(config) ? SEATS : PLAIN, people = SIDES.filter((s) => config[s].kind === "human").length;
  return { cost: cost[people], match: match[people] };
}

export function patchSide(current, patch, side) {
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) throw bad("設定を読み取れません");
  const next = { ...current };
  if (patch.name !== undefined) {
    if (typeof patch.name !== "string") throw bad("名前は文字で入れてください");
    const name = cleanName(patch.name);
    if ([...name].length > LIMITS.name) throw bad(`名前は${LIMITS.name}字以内にしてください`);
    next.name = name || DEFAULT_NAME[side];
  }
  if (patch.kind !== undefined) {
    if (!KINDS.includes(patch.kind)) throw bad("種別は 人・AI・練習プログラム から選んでください");
    next.kind = patch.kind;
  }
  if (patch.rival !== undefined) { // 練習相手を、勝ち抜きの何人目にするか。名前もその相手の物になる
    if (!isRival(patch.rival) || next.kind !== "program") throw bad("練習相手は、一覧から選んでください");
    next.rival = patch.rival; next.name = RIVALS[patch.rival].name;
  } else if (next.kind !== "program") delete next.rival;
  if (patch.strategy !== undefined) {
    if (typeof patch.strategy !== "string") throw bad("作戦は文字で入れてください");
    const strategy = patch.strategy.trim();
    if ([...strategy].length > LIMITS.strategy) throw bad(`作戦は${LIMITS.strategy}字以内にしてください`);
    next.strategy = strategy;
  }
  return next;
}

export function patchBoth(config, body) {
  const next = { ...config };
  for (const side of SIDES) if (body[side] !== undefined) next[side] = patchSide(config[side], body[side], side);
  if (body.desk !== undefined) { if (!isDeskChoice(body.desk)) throw bad("戦場は、一覧から選んでください"); next.desk = body.desk; }
  if (body.strategyTime !== undefined) { if (typeof body.strategyTime !== "boolean") throw bad("作戦タイムは、あり・なし から選んでください"); next.strategyTime = body.strategyTime; } // 書かれていない部屋は「なし」
  if (body.tricks !== undefined &&!(next.tricks = mergeTricks(TRICKS, config.tricks, body.tricks))) throw bad("仕掛けの設定を読み取れません");
  return next;
}
