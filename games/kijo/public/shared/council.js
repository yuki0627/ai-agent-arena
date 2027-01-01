// 作戦タイム（部屋ごとに選べるモード）。一定の時間ごとに試合を止め、両軍が命令と、相手の動きの「読み」を出す。
// ここにあるのは、命令の一覧、戦況の文、自動の側の決め方。止める・動かす・配るのは src/room.js、兵士の動きは commander.js の obey()。
import { LINE } from "./commander.js";
import { DEFAULT_PLAN } from "./plan.js";
import { RULES, STEP, leftOf, other } from "./rules.js";

// every: 何秒戦うごとに止めるか（始まる時にも1回止める）／ think: 命令を出すまでの制限時間（秒）／ read: 読みの文字数
// auto: AI と練習プログラムの側が、命令を出すまでの秒数 ／ show: 観戦の画面を、試合より何秒遅らせるか。この間、止まった戦場の上に、両方の読みを見せる
export const COUNCIL = { every: 20, think: 30, read: 60, auto: 5, show: 5 };
export const TIMES = Math.ceil(RULES.timeLimit / COUNCIL.every); // 1試合の作戦タイムの回数（時間いっぱいまで戦った時）

export const ORDERS = {
  attack: { name: "攻める", text: "間合いを詰めて撃ち合う" },
  flank: { name: "回り込む", text: "2人が左右の端から敵の横へ" },
  defend: { name: "守る", text: "土のうを積み、物陰で迎え撃つ" },
  retreat: { name: "引く", text: "全員が自分の側の物陰へ戻る" },
};
export const isOrder = (v) => typeof v === "string" && Object.hasOwn(ORDERS, v);
export const FIRST = "defend"; // 1回目から時間切れの時の命令。2回目からは、前の命令を続ける

// 戦った秒数を、刻みの数から出す。battle.time は 0.05 を足し続けるので、40秒の所で 39.999… になり、そのまま比べると「40秒たったら」が1回（20秒）遅れる
const clockOf = (battle) => Math.round(battle.time / STEP) / Math.round(1 / STEP);

// 人が命令する側の、細かい動き。両軍とも同じ。byOrder は、命令に合わせて土のうと煙幕を使ってよい印（commander.js の useTold）
export const COUNCIL_PLAN = {
  ...DEFAULT_PLAN, summary: "作戦タイムの命令に従う", byOrder: true,
  rules: [
    { when: "enemy_cluster", value: 2, do: "frag", times: 2 },
    { when: "enemy_dug_in", value: 0, do: "frag", times: 1 },
    { when: "under_fire", value: 0, do: "smoke", times: 1 },
  ],
};

// 読みの文。改行や見えない文字を除き、長すぎる分は切る
export const tidyRead = (v) => (typeof v === "string" ? [...v.replace(/[\p{Cc}\p{Cf}\s]+/gu, " ").trim()].slice(0, COUNCIL.read).join("").trim() : "");

/* ---------- 戦況の文 ---------- */
const ITEM = { frag: "手榴弾", smoke: "煙幕", wall: "土のう" }, CAUSE = { frag: "手榴弾", snipe: "狙い撃ち", shot: "銃" };
// 画面の向きは端末で変わるので、左右ではなく「自陣・中間・敵陣」と「端・内側」で言う
const zoneOf = (u, side) => { const home = u.z > LINE.blue ? "blue" : u.z < LINE.orange ? "orange" : null; return `${!home ? "中間" : home === side ? "自陣" : "敵陣"}の${Math.abs(u.x) > 0.34 ? "端" : "内側"}`; };

// side の人に見せる、いまの戦況 [見出し, 文] の一覧。使うのは、両方の画面に出ていることと、自分の前の命令だけ。
// seen は、前の作戦タイムまでに倒れた人数（battle.falls の長さ）。時刻で分けると、区切りちょうどに倒れた兵士を、時計の誤差で2回伝えてしまう
export function report(battle, side, { no, order = null, seen = 0 }) {
  const foe = other(side), name = (s) => (s === side ? "自軍" : "敵軍"), alive = { [side]: battle.alive(side), [foe]: battle.alive(foe) };
  const hp = (s) => alive[s].reduce((n, u) => n + u.hp, 0), items = (s) => Object.keys(ITEM).map((k) => `${ITEM[k]}${battle.team[s].items[k]}`).join("・");
  const cover = (u) => { const n = alive[other(u.side)].filter((f) => battle.field.covered(u.x, u.z, f)).length; return n === alive[other(u.side)].length ? "物陰" : n ? "一部の敵から丸見え" : "丸見え"; };
  const men = (s) => battle.units.filter((u) => u.side === s).map((u) => `${u.number}番 ${u.dead ? "倒れた" : `体力${u.hp}・${zoneOf(u, side)}・${cover(u)}`}`).join("、");
  const fell = battle.falls.slice(seen).map((f) => `${name(f.side)}の${f.number}番が倒れた（${CAUSE[f.cause] ?? "爆発"}）`);
  const now = clockOf(battle), rest = (closeAt) => Math.max(0, Math.ceil(Math.round(leftOf({ t: now, closeAt }) * 1000) / 1000)); // 画面の上の時計（hud.js）と同じ数になるように切り上げる
  return [
    ["残り時間", battle.closeAt // にらみ合いの秒読みの間。秒読みは COUNCIL.every より短いので、続けば、次の作戦タイムより先に決着する
      ? `${rest(battle.closeAt)}秒で、にらみ合いの決着（人数、同じなら残りの体力の多い方の勝ち）。だれかが撃つか手榴弾を投げると取り消しになり、残りは${rest(0)}秒に戻る。取り消しにならなければ、作戦タイムは今回が最後`
      : `${rest(0)}秒。作戦タイムは、今回を入れてあと${Math.max(1, TIMES - no + 1)}回`],
    ["人数", `自軍${alive[side].length}人（体力の合計${hp(side)}） 対 敵軍${alive[foe].length}人（体力の合計${hp(foe)}）`],
    ["自軍", men(side)], ["敵軍", men(foe)],
    ["道具", `自軍は ${items(side)}、敵軍は ${items(foe)}`],
    [`この${COUNCIL.every}秒`, no === 1 ? "これから始まる" : fell.join("、") || "だれも倒れていない"],
    ["前の命令", order ? ORDERS[order].name : "まだ出していない"],
  ];
}

/* ---------- 自動の側（AI に任せた側と練習プログラム） ---------- */
const READS = {
  attack: ["相手が前へ出てきている。このまま攻めてくる", "人数で勝る相手は、一気に攻めてくる"],
  flank: ["端に敵がいる。横から回り込んでくる"],
  defend: ["人数で負けている相手は、守りを固める"],
  wait: ["相手は、こちらの出方を見てくる"],
};
// 相手の次の動きの見込み。盤面に見えていることだけから決める。相手がもう出した命令は、ここへは渡さない
function guessOf({ side, mine, foes, foesCome }) {
  const out = (f) => (side === "blue" ? f.z > LINE.orange : f.z < LINE.blue);
  if (foes.some((f) => Math.abs(f.x) > 0.38 && out(f))) return ["flank", 0];
  if (foesCome) return ["attack", 0];
  if (foes.length > mine.length) return ["attack", 1];
  return foes.length < mine.length ? ["defend", 0] : ["wait", 0];
}

// 時刻の決まりが動く時刻（秒）。時刻の決まりでなければ null
const momentOf = ({ when, value }) => (when === "start" ? 0 : when === "time_after" ? value : when === "time_left" ? RULES.timeLimit - value : null);

// この作戦タイムで新しく動く、作戦の決まりの番号（無ければ -1）。動いた決まりは、ここで1回使ったと数える。
// 時刻の決まりは1回だけ。前の区切りからの間に2つ以上の時刻を過ぎていれば、書いた順番ではなく、時刻の一番遅い物にする（早い方は、もう済んだことなので、後からは動かない）。
// 盤面の決まり（「負けている時」など）と重なったら、書いた順番によらず、時刻の決まりを先に使う。盤面の決まりは使ったと数えず、次の作戦タイムでまだ当てはまれば、そこで動く
function nextRule(c, no, now) {
  const due = [...c.rules.entries()].filter(([i, r]) => isOrder(r.do) && r.left > 0 && i !== c.kept && (r.when === "start" ? no === 1 : c.holds(r, now))), timed = due.filter(([, r]) => momentOf(r) !== null);
  if (timed.length) {
    const latest = Math.max(...timed.map(([, r]) => momentOf(r)));
    for (const [, r] of timed) r.left = 0;
    return timed.findLast(([, r]) => momentOf(r) === latest)[0];
  }
  const found = due.at(-1);
  if (!found) return -1;
  found[1].left--;
  return found[0];
}

// c は、その側の Commander。no は何回目の作戦タイムか。決まりの回数を数えるので、1回の作戦タイムに1度だけ呼ぶ。
// rule は、この回に新しく動いた作戦の決まり（無ければ undefined）。一度動いた決まりの命令は、次の決まりが動くまで続ける
export function autoOrder(c, no) {
  const { plan, mine, foes } = c, now = clockOf(c.battle), late = RULES.timeLimit - now <= 45, gap = mine.length - foes.length, [guess, n] = guessOf(c);
  const rule = nextRule(c, no, now), guards = plan.stance === "defend" || plan.stance === "camp";
  if (rule >= 0) c.kept = rule;
  const order = c.kept >= 0 ? plan.rules[c.kept].do // 作戦文に「〜の時は攻める」などとあれば、それが先
    : late && gap <= 0 ? "attack" // 時間切れでは勝てない
    : gap <= -2 && plan.stance !== "attack" ? "retreat"
    : plan.formation === "flank" && no % 2 ? "flank"
    : plan.stance === "attack" ? "attack"
    : guards ? "defend"
    : { attack: "defend", flank: "attack", defend: "flank", wait: no % 2 ? "attack" : "flank" }[guess];
  return { order, read: READS[guess][n], ...(rule >= 0 && { rule }) };
}
