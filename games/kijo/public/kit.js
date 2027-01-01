// 兵士の背中の荷物と銃。元の人形（solo/soldier.bin）では角ばった箱なので、同じ場所と大きさで、ふくらんだ布袋・巻いた毛布・丸みのある銃に作り替える。
// 元の形は、体の後ろに箱が15個（背のう3・アンテナ1・銃11、1つ24点）並ぶ。順番は tools/soldier.py の box() のとおり。
import * as T from "./vendor/three.module.min.js";

const BOX = 24, BOXES = 15, CLOTH = [0.651, 0.825], DARK = [0.496, 0.496]; // 絵の中の、布の色と黒の場所
const pow = (v, k) => Math.sign(v) * Math.abs(v) ** k;

// 角の丸いかたまり。k が小さいほど四角く、sag は下側のふくらみ
function lump([x, y, z], [w, h, d], { k = 0.45, sag = 0, seg = 14, turn = 0 } = {}) {
  const g = new T.SphereGeometry(1, seg, Math.ceil(seg * 0.7)), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const a = pow(p.getX(i), k), b = pow(p.getY(i), k), c = pow(p.getZ(i), k), fat = 1 + sag * (0.5 - b * 0.5);
    p.setXYZ(i, (a * w * fat) / 2, (b * h) / 2, (c * d * fat) / 2);
  }
  g.computeVertexNormals(); g.rotateX(turn); g.translate(x, y, z); return g;
}
const rod = ([x, y, z], r, length, axis, seg = 10, tip = r) => {
  const g = new T.CylinderGeometry(tip, r, length, seg); if (axis === "x") g.rotateZ(Math.PI / 2); if (axis === "z") g.rotateX(Math.PI / 2);
  g.translate(x, y, z); return g;
};

// [形, 絵の場所, 骨, 軍の色の濃さ]
const PARTS = () => [
  // 背のう: 本体・かぶせ・下と左右の小袋
  [lump([0, 1.3, -0.238], [0.31, 0.38, 0.17], { sag: 0.1 }), CLOTH, "Spine2"],
  [lump([0, 1.452, -0.245], [0.315, 0.1, 0.19], { k: 0.55 }), CLOTH, "Spine2"],
  [lump([0, 1.225, -0.335], [0.2, 0.17, 0.075], { sag: 0.12 }), CLOTH, "Spine2"],
  [lump([0, 1.305, -0.343], [0.205, 0.045, 0.07], { k: 0.6, seg: 10 }), CLOTH, "Spine2"],
  [lump([0.178, 1.24, -0.225], [0.07, 0.19, 0.12], { sag: 0.1, seg: 10 }), CLOTH, "Spine2"],
  [lump([-0.178, 1.24, -0.225], [0.07, 0.19, 0.12], { sag: 0.1, seg: 10 }), CLOTH, "Spine2"],
  // 締めひも
  ...[-0.082, 0.082].flatMap((x) => [[lump([x, 1.35, -0.332], [0.022, 0.27, 0.014], { k: 0.4, seg: 8 }), DARK, "Spine2"], [lump([x, 1.33, -0.342], [0.034, 0.024, 0.012], { k: 0.3, seg: 8 }), DARK, "Spine2"]]),
  // 巻いた毛布と、それを留める帯
  [rod([0, 1.548, -0.232], 0.058, 0.36, "x", 18), CLOTH, "Spine2"],
  [lump([0.18, 1.548, -0.232], [0.03, 0.1, 0.1], { k: 0.8, seg: 10 }), CLOTH, "Spine2"], [lump([-0.18, 1.548, -0.232], [0.03, 0.1, 0.1], { k: 0.8, seg: 10 }), CLOTH, "Spine2"],
  [rod([0.1, 1.548, -0.232], 0.062, 0.022, "x", 18), DARK, "Spine2"], [rod([-0.1, 1.548, -0.232], 0.062, 0.022, "x", 18), DARK, "Spine2"],
  // アンテナ
  [rod([-0.13, 1.71, -0.25], 0.007, 0.48, "y", 6, 0.003), DARK, "Spine2"], [lump([-0.13, 1.952, -0.25], [0.018, 0.018, 0.018], { k: 1, seg: 6 }), DARK, "Spine2"],
];
const GUN = () => [
  [lump([0, 0, 0.02], [0.046, 0.076, 0.25], { k: 0.25 }), DARK, "Gun"], // 機関部
  [rod([0, 0.012, 0.25], 0.03, 0.26, "z", 12), DARK, "Gun"], [rod([0, 0.02, 0.47], 0.0105, 0.2, "z", 8), DARK, "Gun"], [rod([0, 0.02, 0.585], 0.017, 0.06, "z", 10), DARK, "Gun"], // 銃身
  [lump([0, -0.02, -0.2], [0.04, 0.1, 0.2], { k: 0.35 }), DARK, "Gun"], [lump([0, 0, -0.1], [0.03, 0.036, 0.12], { k: 0.4, seg: 8 }), DARK, "Gun"], // 肩当て
  [rod([0, 0.098, 0.03], 0.022, 0.13, "z", 12), DARK, "Gun"], [rod([0, 0.098, 0.1], 0.027, 0.03, "z", 12), DARK, "Gun"], [lump([0, 0.062, 0.03], [0.02, 0.03, 0.07], { k: 0.3, seg: 8 }), DARK, "Gun"], [lump([0, 0.05, 0.36], [0.01, 0.05, 0.014], { k: 0.4, seg: 6 }), DARK, "Gun"], // 照準器
  [lump([0, -0.085, -0.045], [0.034, 0.12, 0.046], { k: 0.4, seg: 8, turn: -0.3 }), DARK, "Gun"], [lump([0, -0.13, 0.085], [0.028, 0.18, 0.058], { k: 0.3, seg: 8, turn: 0.22 }), DARK, "Gun"], // にぎりと弾倉
];

// 兵士の形 geometry の、箱の所だけを差し替えた形を返す。元の形は 1人用でも使うので、書き換えない
export function dress(geometry, bones) {
  const parts = [...PARTS(), ...GUN()], body = geometry.attributes.position.count - BOX * BOXES, count = parts.reduce((n, [g]) => n + g.attributes.position.count, body), out = new T.BufferGeometry();
  const index = [...geometry.index.array].filter((i) => i < body), arrays = {};
  for (const [name, a] of Object.entries(geometry.attributes)) { const to = new a.array.constructor(count * a.itemSize); to.set(a.array.subarray(0, body * a.itemSize)); arrays[name] = to; out.setAttribute(name, new T.BufferAttribute(to, a.itemSize, a.normalized)); }
  let at = body;
  for (const [g, uv, bone] of parts) {
    const n = g.attributes.position.count, b = bones.findIndex((x) => x.name === bone);
    arrays.position.set(g.attributes.position.array, at * 3);
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 3; k++) arrays.normal[(at + i) * 3 + k] = Math.round(g.attributes.normal.array[i * 3 + k] * 127);
      arrays.uv.set(uv, (at + i) * 2); arrays.skinIndex[(at + i) * 4] = b; arrays.skinWeight[(at + i) * 4] = 255;
    }
    for (const i of g.index.array) index.push(at + i);
    at += n; g.dispose();
  }
  out.setIndex(index); out.boundingSphere = geometry.boundingSphere; return out;
}
