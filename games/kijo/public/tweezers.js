// 仕掛け「ピンセットの救助」の絵。上から下りる → つまむ → 持ち上げて運ぶ → 置く → 上へ去る。
// いまの姿は、場面に付いている記録 [兵士, 始まった時刻, 置く所] と時刻だけから決める。途中から開いた画面でも、過去の場面を流す時でも、同じ絵になるように
import * as T from "./vendor/three.module.min.js";
import { paint } from "./toy.js";
import { cellIndex } from "./shared/battlefield.js";
import { RESCUE, SOLDIER } from "./shared/rules.js";

// 始まってからの秒数。seen: 上から見え始める ／ told: 知らせる・カメラを向ける ／ down: 体に届く ／ grip: つまみ終わる ／ carry: 横へ動き始める ／ over: 置く所の真上に着く
const AT = { seen: 0.45, told: 0.9, down: 1.4, grip: 1.7, carry: 1.95, over: RESCUE.delay - 0.65, put: RESCUE.delay - 0.05, open: RESCUE.delay + 0.3, gone: RESCUE.delay + RESCUE.leave };
const LONG = 0.62, SKY = 1.15, SHUT = 0.021, OPEN = 0.062, CHEST = SOLDIER.height * 0.7; // SHUT・OPEN: 先と先の間
const ease = (k) => { k = Math.max(0, Math.min(1, k)); return k * k * (3 - 2 * k); }, part = (e, a, b) => ease((e - a) / (b - a)), mix = (a, b, k) => a + (b - a) * k;
const V = new T.Vector3(), UP = new T.Vector3(0, 1, 0), LEAN = new T.Vector3(-0.1, 1, -0.34).normalize(); // 奥へ少し傾ける。操作する画面は手前の上から見下ろすので、まっすぐだと棒に見えない

// 1本の腕。先が細く、真ん中がふくらんだ、薄い金属の板
function arm() {
  const g = new T.BoxGeometry(1, 1, 1, 1, 28, 1), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const k = p.getY(i) + 0.5, wide = mix(0.008, 0.036, ease(k * 1.9)), bow = Math.sin(Math.PI * Math.min(1, k * 1.02)) * 0.02 + 0.003, thick = mix(0.004, 0.0075, k);
    p.setXYZ(i, bow + p.getX(i) * thick, k * LONG, p.getZ(i) * wide);
  }
  g.computeVertexNormals(); return g;
}

export class Tweezers {
  constructor(stage) {
    this.stage = stage; this.rec = null; this.held = null; this.away = null; this.tip = new T.Vector3(); this.to = null;
    const metal = (this.metal = new T.MeshStandardMaterial({ color: 0xb4b8bc, roughness: 0.34, metalness: 0.25, emissive: 0x8a857a, emissiveIntensity: 0.22 })), dark = new T.MeshStandardMaterial({ color: 0x4a545e, roughness: 0.6 });
    this.root = new T.Group(); this.root.visible = false;
    const shape = arm(), groove = new T.BoxGeometry(0.0016, 0.005, 0.031);
    this.arms = [1, -1].map((side) => {
      const hinge = new T.Group(), half = new T.Group(), blade = new T.Mesh(shape, metal); hinge.position.y = LONG; blade.position.y = -LONG; blade.castShadow = true; blade.frustumCulled = false; // 上の端を軸に、開いて閉じる
      for (let i = 0; i < 6; i++) { const line = new T.Mesh(groove, dark), k = 0.44 + i * 0.022; line.position.set(Math.sin(Math.PI * k * 1.02) * 0.02 + 0.0062, (k - 1) * LONG, 0); half.add(line); } // 指をかける所のみぞ
      if (side < 0) half.rotation.y = Math.PI;
      half.add(blade); hinge.add(half); this.root.add(hinge); return { hinge, side };
    });
    this.root.quaternion.setFromUnitVectors(UP, LEAN).multiply(new T.Quaternion().setFromAxisAngle(UP, Math.PI / 4)); // 横から見る観戦と、手前から見る対戦の、どちらからも2本に見える向き
    stage.scene.add(this.root);
  }

  // 机に合わせる。白い机（朝の食卓）では、銀色だと溶けて見えるので、黒く染めた鋼にする
  suit(desk) { const pale = desk === "breakfast"; this.metal.color.set(pale ? 0x2b3138 : 0xb4b8bc); this.metal.emissiveIntensity = pale ? 0 : 0.22; }

  // 場面が届くたびに呼ぶ
  set(row) {
    if (row) { const [id, from, x, z] = row; if (this.rec?.from !== from) { this.clear(); this.rec = { id, from }; } Object.assign(this.rec, { x, z }); return; }
    if (this.rec && !this.rec.done && this.at < AT.open) this.letGo(); // 助ける前に決着した。戻った後の「去る所」は、記録が無くても続ける
  }
  get at() { return (this.stage.now ?? 0) - this.rec.from; }

  // 助けられなかった。つまんだ兵士を落として、上へ戻る
  letGo() {
    if (!this.root.visible) return this.clear(); // まだ見えていない
    const { stage, held } = this, u = stage.units.get(this.rec.id);
    if (held && u?.skin) {
      const p = u.skin.root.position; u.skin.root.rotation.set(0, u.yaw, 0); u.skin.play("dieB", 0.15); paint(u);
      const i = cellIndex(p.x, p.z); Object.assign(u, { x: p.x, z: p.z });
      if (stage.director.calm || stage.quietly) u.y = i < 0 ? 0 : stage.field.floor(p.x, p.z); else { u.y = p.y; u.fly = { vx: 0, vz: 0, vy: 0, spin: 0 }; }
    }
    this.away = { t: 0, y: this.tip.y }; this.rec = null; this.held = null;
  }
  // 兵士が戻った。ここからは、ふつうの兵士として描く
  release(u) { if (this.rec?.id !== u.id) return; this.held = null; this.rec.done = true; }
  // つまんでいた兵士を、演出なしで倒れた姿に戻す
  lay() {
    const u = this.held && this.stage.units.get(this.rec.id); this.held = null;
    if (u?.skin) { u.skin.root.rotation.set(0, u.yaw, 0); if (u.dead) { u.skin.play("dieB", 0); u.skin.t = 9; paint(u); } }
  }
  // 片付ける。場面を最初から描き直す時と、決着の後
  clear() {
    this.lay(); this.rec = this.held = this.away = this.to = null; this.root.visible = false;
  }

  // 兵士を描いた後に、毎フレーム呼ぶ
  update(dt) {
    if (this.away) { // 助けられずに、上へ戻る
      this.away.t += dt; this.pose(this.tip.x, this.away.y + part(this.away.t, 0.1, 1) * SKY, this.tip.z, OPEN);
      if (this.away.t > 1) { this.away = null; this.root.visible = false; }
      return;
    }
    if (!this.rec) return;
    const e = this.at, u = this.stage.units.get(this.rec.id);
    if (!u?.skin || e > AT.gone) { this.clear(); return; }
    if (e < AT.seen) { this.root.visible = false; return; }
    if (e >= AT.told && !this.rec.told) { this.rec.told = true; if (e < AT.grip) this.stage.lifting(u); }
    // 置く所は、運ぶ間に変わることがある。絵は、なめらかに追いかける
    const near = this.to ? 1 - Math.exp(-dt * 9) : 1; this.to ??= { x: this.rec.x, z: this.rec.z }; this.to.x = mix(this.to.x, this.rec.x, near); this.to.z = mix(this.to.z, this.rec.z, near);

    if (this.rec.done || !u.dead || e > AT.open) { // もう戻っている。開いて、上へ去る。戻ってすぐにまた倒れても、つまみ直さない
      this.lay();
      const y = this.stage.field.floor(this.rec.x, this.rec.z) + CHEST;
      return this.pose(this.rec.x, y + part(e, AT.open - 0.1, AT.gone) * SKY, this.rec.z, mix(SHUT, OPEN, part(e, RESCUE.delay, AT.open)));
    }
    const { root } = u.skin;
    if (e >= AT.grip && !this.held) { // つまむ。倒れた姿から、ぶら下がった姿へ
      u.fly = null; root.updateMatrixWorld(true); this.held = { from: this.chest(u).clone(), yaw: u.yaw }; u.skin.play("stand", 0.5); paint({ ...u, dead: 0 });
      this.held.top = this.clearance(this.held.from, this.to);
    }
    if (!this.held) { root.updateMatrixWorld(true); const c = this.chest(u); return this.pose(c.x, Math.max(0.016, c.y) + (1 - part(e, AT.seen, AT.down)) * SKY, c.z, mix(OPEN, SHUT, part(e, AT.down, AT.grip))); }

    const { from, top, yaw } = this.held, face = u.side === "blue" ? Math.PI : 0, swing = this.stage.director.calm ? 0 : Math.sin((e - AT.grip) * 8) * 0.2 * part(e, AT.grip, AT.carry) * (1 - part(e, AT.over, AT.put));
    u.yaw = yaw + Math.atan2(Math.sin(face - yaw), Math.cos(face - yaw)) * part(e, AT.carry, AT.over); // 敵の方を向けて置く
    root.rotation.set(swing * 0.5, u.yaw, swing); root.updateMatrixWorld(true);
    const hang = this.chest(u).sub(root.position), side = part(e, AT.carry, AT.over), low = this.stage.field.floor(this.to.x, this.to.z) + hang.y;
    const x = mix(from.x, this.to.x + hang.x, side), z = mix(from.z, this.to.z + hang.z, side), y = mix(mix(from.y, top, part(e, AT.grip, AT.carry + 0.35)), low, part(e, AT.over, AT.put));
    root.position.set(x - hang.x, y - hang.y, z - hang.z);
    this.pose(x, y, z, SHUT);
  }

  // カメラの予定（director.js の follow）。下りてくる間は腕まで入るよう引き、つまんだら、助けられる兵士を大きく見せる
  plan() {
    const { from, x, z } = this.rec; let at = { x, z };
    return { to: at, peak: from + AT.put, until: from + AT.gone + 0.4, back: () => mix(2.1, 1.35, part((this.stage.now ?? 0) - from, AT.down, AT.grip)), point: () => (at = this.rec ? this.look() : at) };
  }
  look() { return { x: this.tip.x, z: this.tip.z, y: this.held ? Math.max(0, this.tip.y - CHEST) : 0, up: 0.05 }; }
  chest(u) { return u.skin.b[u.skin.sp2].getWorldPosition(V); }
  // 途中にある本や箱に、足が当たらない高さ
  clearance(a, b) {
    let tall = 0;
    for (let i = 0; i <= 30; i++) { const c = cellIndex(mix(a.x, b.x, i / 30), mix(a.z, b.z, i / 30)); if (c >= 0) tall = Math.max(tall, this.stage.field.H[c]); }
    return Math.max(0.26, tall + CHEST + 0.05);
  }
  // 先が (x, y, z) に来るように置く。gap は、先と先の間
  pose(x, y, z, gap) {
    this.root.visible = true; this.tip.set(x, y, z); this.root.position.copy(this.tip).addScaledVector(LEAN, -0.008);
    for (const { hinge, side } of this.arms) hinge.rotation.z = side * (gap / 2) / LONG;
  }
}
