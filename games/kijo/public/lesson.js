// 初めての人への手本で、だれを、どこへ引っぱって見せるか
import { dist } from "./shared/battlefield.js";

const RING = 0.036; // 行き先の輪の、内側の点までの長さ
const DOTS = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [Math.cos((i / 8) * 6.283) * RING, Math.sin((i / 8) * 6.283) * RING]);
// カメラ eye から、行き先の真ん中と、輪のほとんど（8か所のうち6か所）が見えるか。物に隠れる所だと、輪が物の上に乗って見え、物の陰に見えない
export function clear(field, s, eye) {
  const sees = ([x, z]) => field.ray(eye.x, eye.y, eye.z, s.x + x, 0.015, s.z + z) > 0.98;
  return sees([0, 0]) && DOTS.filter(sees).length >= 6;
}

// 敵のいちばん多くから守られて、画面でもそう見える所へ、真ん中に近い兵士を、短く引っぱる
export function lessonOf(field, men, foes, eye) {
  const safe = (s) => foes.filter((f) => field.covered(s.x, s.z, f)).length, spots = field.spots.filter((s) => clear(field, s, eye)).map((s) => ({ s, n: safe(s) }));
  const ways = men.flatMap((unit) => spots.filter(({ s }) => dist(s, unit) > 0.16 && dist(s, unit) < 0.75&& men.every((m) => m === unit || dist(m, s) > 0.09)).map(({ s, n }) => ({ unit, to: s, n, cost: dist(s, unit) + Math.abs(unit.x) * 0.3 })));
  return ways.sort((a, b) => b.n - a.n || a.cost - b.cost)[0] ?? null;
}
