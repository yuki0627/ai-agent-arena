// 対戦する人の画面で、自分の指示が効いた事を、その場で見せる。引っぱって動かした兵士だけを見て、何を出すかを決める（描くのは stage.js）。
// 使うのは、いま届いている場面と知らせだけ。敵の場所は、もともと画面に出ている物しか使わない
import { dist } from "./shared/battlefield.js";

export const SAFE = 0.66; // 敵のうち、これより多くから守られていれば「物の陰」。引っぱっている時の緑の輪と同じ
export const LIFE = { cover: 1.3, block: 0.9 }; // 印を出しておく長さ（秒）
const SPAN = 10, MOST = 3, BLOCKS = 2, GAP = 1.2, SAME = 5; // SPAN 秒に MOST 回まで。そのうち「防いだ」は BLOCKS 回まで ／ GAP: 印と印の間 ／ SAME: 同じ兵士の「防いだ」の間（秒）
const FRESH = 12, SENT = 1.5; // 動かした先からの一発と言える長さと、動き出すのを待つ長さ（秒）
const SIDE = Math.PI / 3, BACK = (Math.PI * 2) / 3; // 敵の向きと、撃った兵士のいる向きの差。これより大きければ、横・後ろ

const within = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
// foe は、倒れる前の向き（yaw）で渡す
export function angleOf(by, foe) { const off = within(Math.atan2(by.x - foe.x, by.z - foe.z), foe.yaw); return off > BACK ? "後ろ" : off > SIDE ? "横" : null; }

// 敵の弾が p の物に当たった時、その物が守った兵士。撃った兵士から見て、すぐ後ろにいる一番近い兵士
export function guarded(shooter, p, men) {
  const far = dist(shooter, p) || 1, dx = (p.x - shooter.x) / far, dz = (p.z - shooter.z) / far;
  const behind = men.map((u) => { const x = u.x - p.x, z = u.z - p.z; return { u, deep: x * dx + z * dz, off: Math.abs(x * dz - z * dx) }; }).filter((q) => q.deep > 0 && q.deep < 0.22 && q.off < 0.06);
  return behind.sort((a, b) => a.deep - b.deep)[0]?.u ?? null;
}

export class Proof {
  constructor() { this.moved = new Map(); this.shown = []; } // moved: 自分が動かした兵士 → { step: sent（受け付けた）・going（走っている）・there（着いた）, t, to } ／ shown: 出した印
  // 移動の命令を、サーバーが受け付けた。t は、いまの試合の時刻
  order(id, t) { this.moved.set(id, { step: "sent", t, to: null }); }

  // 出しすぎない。場面が続いても、読める数だけにする
  room(kind, id, t) {
    this.shown = this.shown.filter((s) => t - s.t < SPAN);
    if (this.shown.length >= MOST || this.shown.some((s) => t - s.t < GAP)) return false;
    if (kind === "block" && (this.shown.filter((s) => s.kind === "block").length >= BLOCKS || this.shown.some((s) => s.kind === "block" && s.id === id && t - s.t < SAME))) return false;
    this.shown.push({ kind, id, t }); return true;
  }

  // 1つの場面を描いた後に呼ぶ。物の陰に着いた兵士を返す
  frame(t, units, foes, goals, field) {
    const out = [];
    for (const [id, m] of this.moved) {
      const u = units.get(id);
      if (!u || u.dead) { this.moved.delete(id); continue; }
      if (u.st === "move" && m.step === "there") { this.moved.delete(id); continue; } // 自分の指示ではない動き
      if (u.st === "move") { m.step = "going"; m.to = goals.get(id) ?? m.to; continue; }
      if (m.step === "sent" && t - m.t > SENT) this.moved.delete(id);
      if (m.step !== "going") continue;
      if (u.st === "throw" || !m.to || dist(m.to, u.to) > 0.08) { this.moved.delete(id); continue; } // 途中で止められた
      Object.assign(m, { step: "there", t });
      const safe = foes.length && foes.filter((f) => field.covered(u.to.x, u.to.z, f)).length / foes.length > SAFE;
      if (safe && this.room("cover", id, t)) out.push(u);
    }
    return out;
  }

  // 敵の弾が物に当たった。動かした兵士が守られていれば、その兵士を返す
  block(t, shooter, p, men) {
    const u = guarded(shooter, p, men.filter((v) => this.moved.get(v.id)?.step === "there"));
    return u && this.room("block", u.id, t) ? u : null;
  }

  // 動かした兵士が、銃か狙い撃ちで敵を倒した。言うことが無ければ null
  kill(t, by, foe) {
    const m = by && this.moved.get(by.id);
    if (m?.step !== "there") return null;
    const angle = angleOf(by, foe);
    return angle ? `${angle}から撃った！` : t - m.t < FRESH ? "動かした先から！" : null;
  }
}
