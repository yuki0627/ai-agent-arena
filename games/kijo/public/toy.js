// 兵士を、青と橙の1色で成形したプラスチックの人形に見せる。形と動きは 1人用（solo/kijo/soldier.js）と同じ。
import * as T from "./vendor/three.module.min.js";
import { dress } from "./kit.js";

export const PAINT = { blue: 0x2689cc, orange: 0xf0560c }; // 電球の光で紫に寄るので、青は少し緑寄りにしてある
const COLOR = { blue: [PAINT.blue, 0x7fd0ff], orange: [PAINT.orange, 0xffb35c] }; // 地の色と、ふちの光

// 土のう1つ。端をしぼった麻袋の形と、織り目の絵。並べ方は 1人用（solo/kijo/fx.js）と同じ
export function sandbag() {
  const shape = new T.SphereGeometry(1, 28, 16), p = shape.attributes.position, uv = shape.attributes.uv, pow = (v, k) => Math.sign(v) * Math.abs(v) ** k;
  for (let i = 0; i < p.count; i++) {
    const x = pow(p.getX(i), 0.45), end = Math.abs(x) ** 7, y = pow(p.getY(i), 0.7) * (1 - 0.72 * end), z = pow(p.getZ(i), 0.5) * (1 - 0.16 * end);
    p.setXYZ(i, x * 1.02, y * (1 + 0.06 * Math.cos(x * 4)), z); uv.setXY(i, x * 0.5 + 0.5, z * 0.35 + y * 0.15 + 0.5);
  }
  shape.computeVertexNormals();
  const c = document.createElement("canvas"); c.width = 256; c.height = 128;
  const g = c.getContext("2d"); g.fillStyle = "#5f6044"; g.fillRect(0, 0, 256, 128);
  for (let y = 0; y < 128; y += 4) for (let x = 0; x < 256; x += 4) { const up = ((x + y) / 4) % 2, v = Math.random() * 0.12; g.fillStyle = up ? `rgba(255,244,205,${0.10 + v})` : `rgba(30,24,8,${0.16 + v})`; g.fillRect(x, y, up ? 4 : 3, up ? 3 : 4); }
  g.fillStyle = "#26281a"; for (const x of [16, 238]) { g.fillRect(x, 0, 3, 128); for (let y = 2; y < 128; y += 9) g.fillRect(x - 3, y, 9, 3); } // 両端の縫い目
  const map = new T.CanvasTexture(c); map.colorSpace = T.SRGBColorSpace; map.anisotropy = 4;
  return { shape, look: new T.MeshStandardMaterial({ map, roughness: 0.95 }) };
}

const make = (map, base, rim, dead) => {
  const m = new T.MeshStandardMaterial({ map, color: base, roughness: 0.36, metalness: 0 });
  m.onBeforeCompile = (s) => {
    s.uniforms.rim = { value: new T.Color(rim) };
    s.fragmentShader = `uniform vec3 rim;\n${s.fragmentShader}`
      // 服のしわと装備の濃淡だけを残して、色は1色にする
      .replace("#include <map_fragment>", "float tone = dot(texture2D(map, vMapUv).rgb, vec3(.3, .59, .11)); diffuseColor.rgb *= .62 + smoothstep(.0, .55, tone) * .75;")
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>\nfloat edge = pow(1. - abs(dot(normalize(vViewPosition), normal)), 2.6); totalEmissiveRadiance += rim * edge * ${dead ? ".03" : ".20"} + diffuseColor.rgb * ${dead ? ".0" : ".05"};`);
  };
  m.customProgramCacheKey = () => (dead ? "toy-dead" : "toy");
  return m;
};

let made = null, dressed = null;
// 倒れた兵士は、生きている兵士と見分けられるよう、色を沈める
export function paint(unit) {
  const mesh = unit.skin.mesh;
  made ??= Object.fromEntries(Object.entries(COLOR).map(([side, [base, rim]]) => [side, { live: make(mesh.material.map, base, rim, false), dead: make(mesh.material.map, new T.Color(base).lerp(new T.Color(0x2a2c33), 0.72), rim, true) }]));
  if (mesh.geometry !== dressed) mesh.geometry = dressed ??= dress(mesh.geometry, mesh.skeleton.bones);
  mesh.material = made[unit.side][unit.dead ? "dead" : "live"];
}
