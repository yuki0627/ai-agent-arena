// 決着の後の見せ方。勝ち方ごとに、旗の場面のカメラ・兵士の立ち方としぐさ・一言を替える。動かすのは finale.js と director.js。
// 一言は、試合の記録（last）にある事実だけを使う。
import { groupsOf } from "./shared/review.js";
import { RULES, SIDES, other } from "./shared/rules.js";
import { SIDE_NAME } from "./util.js";

const RING = [[-0.05, 0.05], [0.07, 0.05], [-0.13, 0.0], [0.15, -0.01], [0.0, -0.09]], FRONT = [[-0.05, 0.08], [0.1, -0.02], [-0.13, -0.03], [0.04, -0.08], [-0.05, -0.08]]; // FRONT は、決めた兵士を手前に出す

// back: 机の反対側から見る ／ turn: その向きから回り込む角度 ／ sweep: 見せている間に回る角度 ／ far: 旗からの距離 ／ up・at: 目の高さと、見る高さ ／ push: 1秒に寄る距離
// places: 旗のまわりの立ち位置（カメラから見て、右・手前） ／ act: 最初のしぐさ（finale.js）
export const LOOKS = {
  plain: { turn: 0.06, sweep: 0.06, far: 0.84, up: 0.28, at: 0.2, push: 0.02, places: RING },
  rout: { back: true, turn: 0.3, sweep: 0, far: 0.84, up: 0.15, at: 0.215, push: 0.015, places: [[0, 0.06], [-0.07, 0.05], [0.07, 0.05], [-0.14, 0.04], [0.14, 0.04]], act: "line" }, // 一列に並び、そろってはねる
  alone: { back: true, turn: 0.5, sweep: -0.1, far: 0.64, up: 0.15, at: 0.232, push: 0.008, places: [[-0.07, 0.06]], act: "alone" }, // 1人だけ。低い所から、ゆっくり寄る
  comeback: { back: true, turn: 0.5, sweep: -1, far: 0.88, up: 0.24, at: 0.2, push: 0.01, places: RING, act: "wave" }, // しゃがんでいた兵士が、1人ずつ高くはね上がる。カメラは大きく回る
  frag: { back: true, turn: -0.4, sweep: 0.06, far: 0.72, up: 0.16, at: 0.215, push: 0.012, places: FRONT, act: "throw" }, // 決めた兵士が前に出て、投げてみせる
  snipe: { turn: 0, sweep: 0.06, far: 0.66, up: 0.34, at: 0.215, push: 0.005, places: FRONT, act: "aim" }, // 決めた兵士が前に出て、撃ってみせる
  time: { turn: 0, sweep: 0.06, far: 0.94, up: 0.5, at: 0.17, push: 0, places: [[-0.06, 0.05], [0.08, 0.04], [-0.13, -0.01], [0.14, -0.03], [0.0, -0.08]], act: "guard" }, // 旗を囲んで、外を見張る。高い所から見下ろす
};
// カメラのいる向き。k は、回り終えた割合（0〜1）
export const facing = (at, look, flip, k) => (look.back ? at.back : at.face) + flip * (look.turn + look.sweep * k);

// 記録から分かる、最後まで残った両軍の兵士（"blue-1" など）と、勝った側から見た、いちばん大きく負けていた時の人数の差
export function trace({ falls, winner, rescue }) {
  const left = { blue: RULES.soldiers, orange: RULES.soldiers }, up = new Set(SIDES.flatMap((s) => Array.from({ length: RULES.soldiers }, (_, i) => `${s}-${i + 1}`))); let behind = 0;
  for (const group of [...groupsOf(falls), ...(rescue ? [[{ ...rescue, back: true }]] : [])].sort(([a], [b]) => a.t - b.t)) {
    for (const e of group) { left[e.side] += e.back ? 1 : -1; up[e.back ? "add" : "delete"](`${e.side}-${e.number}`); }
    behind = Math.max(behind, left[other(winner)] - left[winner]); // 1つの手榴弾で倒れた分は、全員を数え終えてから比べる
  }
  return { behind, up };
}

// { look: LOOKS の名前, line: 一言, star: 前に出す兵士の番号, flip: 回り込む側（1 か -1） }。引き分けなら null。試合ごとに、回り込む側を替える
export function endingOf(last, matchNo) {
  const { winner, reason, left, hp } = last; if (!winner || !Array.isArray(last.falls)) return null;
  const flip = matchNo % 2 ? 1 : -1, n = left[winner], foe = other(winner), army = `${SIDE_NAME[winner]}軍`, both = (v) => SIDES.map((s) => `${SIDE_NAME[s]}軍${v[s]}`).join("・"); // 負けた人の画面にも出るので、どちらの軍のことかを必ず言う
  const { behind, up: all } = trace(last), up = [...all].filter((id) => id.startsWith(winner)).map((id) => Number(id.split("-")[1])); // up: 勝って残った兵士の番号
  if (reason !== "wipeout") return { look: "time", flip, up, line: `${last.early ? "にらみ合いの判定" : "時間切れ"}。${reason === "hp" ? `体力の合計は、${both(hp)}` : `残った人数は、${both(left)}`}` };
  const end = last.falls.findLast((f) => f.side === foe), star = end?.by && !end.own ? end.by.number : undefined, made = (look, line, who = star) => ({ look, line, star: who, flip, up });
  if (n === 1) return made("alone", `最後まで残ったのは、${army}${up[0]}番だけ`, up[0]);
  if (behind > 1 || (behind && n === 2)) return made("comeback", `${army}が、${behind}人差を逆転した`);
  if (n === RULES.soldiers) return made("rout", last.falls.some((f) => f.side === winner) ? `${army}は${n}人とも、最後に立っていた` : `${army}は${n}人とも、倒れずに勝った`);
  if (star && end.cause !== "shot") return made(end.cause, `決めたのは、${army}${star}番の${end.cause === "frag" ? "手榴弾" : "狙い撃ち"}`);
  if (n === RULES.soldiers - 1) return made("rout", `${army}は、${RULES.soldiers}人のうち${n}人が残った`);
  return made("plain", star ? `決めたのは、${army}${star}番の一発` : `${army}が、${n}人を残して勝った`);
}
