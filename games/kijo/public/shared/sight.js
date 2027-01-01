// だれから、どの敵が撃てるか。サーバーの撃ち合い（battle.js）と、引っぱっている間の画面の印（../stage.js）が、同じ計算を使う。
import { clamp } from "./battlefield.js";
import { SMOKE } from "./rules.js";

// a から b への間に煙があるか。smokes は、いま出ている煙 { x, z }
export function smoked(smokes, a, b) {
  return smokes.some((s) => {
    const dx = b.x - a.x, dz = b.z - a.z, t = clamp(((s.x - a.x) * dx + (s.z - a.z) * dz) / (dx * dx + dz * dz || 1), 0, 1);
    return Math.hypot(a.x + dx * t - s.x, a.z + dz * t - s.z) < SMOKE.radius * 0.8;
  });
}

// spot に着いた兵士が撃てる敵の番号。敵は撃つたびに物陰から顔を出すので、立ち止まっている敵は、しゃがんで構えた姿で見る
export const targets = (field, smokes, spot, foes) => new Set(foes.filter((f) => !smoked(smokes, spot, f) && peek(field, spot, f, f.state === "move" || f.st === "move" ? f.post : "kneel")).map((f) => f.id));

// home に隠れている兵士が、立つ・しゃがむ・半歩横へ出る のうち、相手が見える構え方を探す。無ければ null。post は、相手の姿勢
export function peek(field, home, foe, post = foe.post) {
  for (const own of ["kneel", "stand"]) {
    const seen = field.visible(home.x, home.z, own, foe, post);
    if (seen > 0.3) return { x: home.x, z: home.z, post: own, seen };
  }
  const dx = foe.x - home.x, dz = foe.z - home.z, l = Math.hypot(dx, dz) || 1;
  let best = null;
  for (const r of [0.045, -0.045, 0.08, -0.08]) {
    const x = home.x - (dz / l) * r, z = home.z + (dx / l) * r;
    if (!field.ok(x, z)) continue;
    const seen = field.visible(x, z, "kneel", foe, post);
    if (seen > (best ? best.seen + 0.2 : 0.3)) best = { x, z, post: "kneel", seen };
  }
  return best;
}
