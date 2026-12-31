// 観客が机に落とす物（消しゴム・角砂糖・赤えんぴつ）。影が濃くなり、上から落ちて、はずんで、ほこりが立つ。
// 大きさは shared/rules.js の DROP。落ちた後は、机の物と同じ隠れ場所になる。
import * as T from "./vendor/three.module.min.js";
import { DROP } from "./shared/rules.js";

const FALL = 0.42, HIGH = 1.5; // 落ちて見える長さ（秒）と、落ち始める高さ
const clamp = (v) => Math.max(0, Math.min(1, v));

function picture(w, h, draw) {
  const c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d"), w, h);
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; return t;
}
const plain = (color, roughness, more = {}) => new T.MeshStandardMaterial({ color, roughness, ...more });
// 角を丸めた箱
function block(w, h, d, r, map = null) {
  const s = new T.Shape(), a = w / 2 - r, b = d / 2 - r; s.absarc(a, b, r, 0, Math.PI / 2); s.absarc(-a, b, r, Math.PI / 2, Math.PI); s.absarc(-a, -b, r, Math.PI, Math.PI * 1.5); s.absarc(a, -b, r, Math.PI * 1.5, Math.PI * 2);
  const g = new T.ExtrudeGeometry(s, { depth: h - r, bevelEnabled: true, bevelThickness: r / 2, bevelSize: r / 2, bevelOffset: -r / 2, bevelSegments: 3, curveSegments: 6 }); g.rotateX(-Math.PI / 2); g.translate(0, r / 2, 0);
  if (map) { const p = g.attributes.position, uv = g.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / w + 0.5, p.getY(i) / h * 0.6 + (p.getZ(i) / d) * 0.4 + 0.2); }
  return g;
}
const make = {
  // 白いゴムに、紺と白のしま模様の紙ケース
  eraser([w, d, h]) {
    const sleeve = picture(256, 128, (g) => { g.fillStyle = "#1c3f8f"; g.fillRect(0, 0, 256, 128); g.fillStyle = "#f4f1ea"; g.fillRect(0, 0, 58, 128); g.fillStyle = "#1d1f24"; g.fillRect(58, 0, 40, 128); for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(255,255,255,${Math.random() * 0.05})`; g.fillRect(Math.random() * 256, Math.random() * 128, 3, 1); } });
    const rubber = new T.Mesh(block(w, h * 0.94, d * 0.94, 0.012), plain(0xf1efe8, 0.75)), cover = new T.Mesh(block(w * 0.68, h, d, 0.005, sleeve), plain(0xffffff, 0.6, { map: sleeve }));
    rubber.position.y = h * 0.02; cover.position.x = -w * 0.14; return [rubber, cover];
  },
  sugar([w, d, h]) {
    const grain = picture(256, 256, (g) => { g.fillStyle = "#f3eee2"; g.fillRect(0, 0, 256, 256); for (let i = 0; i < 9000; i++) { const v = 205 + Math.random() * 50; g.fillStyle = `rgb(${v},${v - 4},${v - 14})`; g.fillRect(Math.random() * 256, Math.random() * 256, 2, 2); } });
    return [new T.Mesh(block(w, h, d, 0.006, grain), plain(0xffffff, 0.85, { map: grain, bumpMap: grain, bumpScale: 1.5 }))];
  },
  // 六角の軸、削った木、芯、金の帯と、うしろの端
  pencil([w, d, h]) {
    const r = h / 2 / Math.cos(Math.PI / 6), body = w * 0.76, tip = w * 0.17, lay = (g, x) => { g.rotateX(Math.PI / 6); g.rotateZ(-Math.PI / 2); g.translate(x, h / 2, 0); return g; };
    const parts = [[new T.CylinderGeometry(r, r, body, 6), -w * 0.12, plain(0x9c1a16, 0.42)], [new T.CylinderGeometry(r * 0.34, r * 0.98, tip, 24), body / 2 - w * 0.12 + tip / 2, plain(0xd9ab72, 0.8)], [new T.CylinderGeometry(0.001, r * 0.34, w * 0.07, 16), body / 2 - w * 0.12 + tip + w * 0.035, plain(0xb01713, 0.5)], [new T.CylinderGeometry(r * 1.01, r * 1.01, w * 0.03, 6), -w * 0.42, plain(0xd8a84a, 0.3, { metalness: 0.6 })]];
    return parts.map(([g, x, m]) => { const flat = g.toNonIndexed(); if (g.parameters.radialSegments === 6) flat.computeVertexNormals(); g.dispose(); return new T.Mesh(lay(flat, x), m); });
  },
};

export class Drops {
  constructor(stage) {
    this.stage = stage; this.items = new Map();
    this.blot = picture(128, 128, (g) => { const r = g.createRadialGradient(64, 64, 6, 64, 64, 62); r.addColorStop(0, "#000"); r.addColorStop(0.55, "#000c"); r.addColorStop(1, "#0000"); g.fillStyle = r; g.fillRect(0, 0, 128, 128); });
  }

  // 届いた場面に合わせる。row は [番号, 種類, x, z, 向き, 落ちるまでの秒数]
  set(rows = [], now) {
    const s = this.stage, seen = new Set(); let changed = false;
    for (const [id, kind, x, z, yaw, left] of rows) {
      seen.add(id); let q = this.items.get(id);
      if (!q) {
        const { size } = DROP.things[kind], root = new T.Group(), shade = new T.Mesh(new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ map: this.blot, color: 0, transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }));
        // 影だけだと、暗い机で見えにくい。落ちる所のまわりに、机に引いたチョークのような明るい線を出す
        const [w, d] = size, edge = new T.Shape(), a = w / 2 + 0.03, b = d / 2 + 0.03, hole = new T.Path(); for (const [p, k] of [[edge, 0.009], [hole, 0]]) { p.moveTo(-a - k, -b - k); p.lineTo(a + k, -b - k); p.lineTo(a + k, b + k); p.lineTo(-a - k, b + k); p.closePath(); }
        edge.holes.push(hole); const line = new T.Mesh(new T.ShapeGeometry(edge).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: s.field.desk === "breakfast" ? 0xc8240c : 0xffd34d, transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 })); 
        // 皿や紙の上に落ちる時は、その上に出す（机の高さに置くと、皿の下に隠れて、落ちる所が見えない）
        const under = s.field.dropCells(x, z, yaw, [w + 0.08, d + 0.08, size[2]]).map((c) => s.field.base.H[c]).filter((y) => y <= 0.02), floor = Math.max(0, ...under);
        line.position.set(x, floor + 0.004, z); line.rotation.y = yaw; line.renderOrder = 6; line.visible = false; s.scene.add(line);
        root.add(...make[kind](size)); for (const m of root.children) { m.castShadow = true; m.receiveShadow = true; }
        root.position.set(x, 0, z); root.rotation.y = yaw; root.visible = false; shade.position.set(x, floor + 0.003, z); shade.rotation.y = yaw; shade.renderOrder = 5; s.scene.add(root, shade);
        this.items.set(id, (q = { kind, x, z, yaw, size, root, shade, line, at: now + left, down: !left, still: !left, cells: s.field.dropCells(x, z, yaw, size), h: size[2] })); changed ||= !left;
      }
      if (left) { if (q.down) { q.down = q.still = false; changed = true; } q.at = now + left; } else if (!q.down) { q.down = true; q.at = Math.min(q.at, now); changed = true; }
    }
    for (const [id, q] of this.items) if (!seen.has(id)) { this.remove(q); this.items.delete(id); changed ||= q.down; }
    const coming = [...this.items.values()].filter((q) => !q.down).flatMap((q) => q.cells); s.field.kept = coming.length ? coming : null; // サーバーと同じく、落ちてくる所には土のうを置けない（battle.js の drop）
    if (changed) { s.field.drops = [...this.items.values()].filter((q) => q.down); s.field.remap(); s.plan = null; }
  }

  update(now) {
    for (const q of this.items.values()) {
      if (q.away) { q.root.visible = q.shade.visible = false; continue; }
      const left = q.at - now, [w, d] = q.size, near = clamp(1 - left / DROP.warn), k = 1.9 - near * 0.75;
      q.shade.visible = left > -0.1; q.shade.scale.set(w * k, 1, d * k * 1.25); q.shade.material.opacity = 0.45 + 0.45 * near;
      q.line.visible = left > 0; q.line.material.opacity = 0.35 + 0.6 * near; // 点滅はさせず、近づくほど濃くする
      if (left > FALL) { q.root.visible = false; q.still = false; continue; }
      q.root.visible = true;
      if (q.still) continue;
      const t = -left, tilt = q.kind === "sugar" ? 0.5 : 0.22, calm = this.stage.director.calm;
      if (left > 0) { const f = left / FALL; q.root.position.y = calm ? 0 : HIGH * (1 - (1 - f) ** 2); q.root.rotation.z = calm ? 0 : tilt * f; continue; }
      if (!q.hit) { q.hit = true; this.land(q); }
      q.root.position.y = calm || t > 0.42 ? 0 : t < 0.26 ? 0.06 * Math.sin((t / 0.26) * Math.PI) : 0.014 * Math.sin(((t - 0.26) / 0.16) * Math.PI);
      q.root.rotation.z = calm || t > 0.42 ? 0 : 0.05 * Math.sin((t / 0.42) * Math.PI * 2) * (1 - t / 0.42);
      if (t > 0.42) q.still = true;
    }
  }

  // 机に当たった時の、ほこりと揺れ
  land(q) {
    const s = this.stage, [w, d] = q.size, c = Math.cos(q.yaw), n = Math.sin(q.yaw);
    if (s.quietly) return;
    for (let i = 0; i < 30; i++) {
      const a = (i / 30) * Math.PI * 2, x = (Math.cos(a) * w) / 2, z = (Math.sin(a) * d) / 2, out = 0.28 + Math.random() * 0.22;
      s.fx.puff({ x: q.x + x * c + z * n, y: 0.012, z: q.z - x * n + z * c, vx: Math.cos(a - q.yaw) * out, vy: 0.05 + Math.random() * 0.06, vz: Math.sin(a - q.yaw) * out, s: 0.018, gs: 0.1, a: 0.5, life: 0.6 + Math.random() * 0.5, c: [0.8, 0.75, 0.68], dr: 4 });
    }
    if (!s.director.calm) s.fx.shake = 0.8;
    s.sounds.play("fall", { pan: s.fx.pan(q) }); s.fx.A.tick?.("wall", 0.5, s.fx.pan(q));
  }

  // 勝ち名乗りの旗のまわりに落ちている物だけを隠す。兵士の足元に重なるため
  tidy(at, r) { for (const q of this.items.values()) if (Math.hypot(q.x - at.x, q.z - at.z) < r + q.size[0] / 2) q.away = true; }

  remove(q) { q.root.removeFromParent(); for (const m of [q.shade, q.line]) { m.removeFromParent(); m.geometry.dispose(); m.material.dispose(); } for (const m of q.root.children) { m.geometry.dispose(); m.material.map?.dispose(); m.material.dispose(); } }
  clear() { for (const q of this.items.values()) this.remove(q); this.items.clear(); this.stage.field.drops = []; this.stage.field.kept = null; }
}
