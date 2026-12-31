// 戦場の机。tools/desk3d.py が作った形と、光を焼き込んだ絵を読み、つや・兵士の影・爆発の照り返しだけをその場で足す。
// 戦場ごとの光の数字は shared/desks.js の look にある。
import * as T from "./vendor/three.module.min.js";

const RANGE = 6, FLASHES = 3;

// 見せたい兵士（seen の xyz、w は強さ）とカメラの間にある物を、丸く透かす。机の面は残す
const CLEAR = `uniform vec4 seen[2]; uniform vec3 eye;
void clearWay(vec3 p){
  if (p.y < .012) return;
  for (int i = 0; i < 2; i++) {
    vec3 to = seen[i].xyz - eye; float t = dot(p - eye, to) / dot(to, to);
    if (seen[i].w < .01 || t > .9 || t < 0.) continue;
    float wide = .15 * t * seen[i].w, off = distance(p, eye + to * t);
    if (off < wide * mix(.72, 1., fract(sin(dot(floor(gl_FragCoord.xy), vec2(12.98, 78.2))) * 43758.5))) discard;
  }
}`;

const VERT = `attribute float gloss; varying vec2 vUv2; varying vec3 vP, vN; varying float vG;
void main(){ vUv2 = uv; vP = position; vN = normal; vG = gloss; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }`;
const FRAG = `${CLEAR}
uniform sampler2D baked, night; uniform vec3 lamp, shine; uniform vec4 flashes[${FLASHES}]; uniform float wood, mirror;
varying vec2 vUv2; varying vec3 vP, vN; varying float vG;
void main(){
  clearWay(vP);
  vec3 c = pow(texture2D(baked, vUv2).rgb, vec3(2.4)) * ${RANGE}.;
  vec3 n = normalize(vN), v = normalize(eye - vP), l = normalize(lamp - vP), h = normalize(l + v), r = reflect(-v, n);
  float lit = clamp(dot(c, vec3(.33)) * 3., 0., 1.), edge = pow(1. - max(dot(n, v), 0.), 4.);
  // 電球のつやと、背景の映り込み。焼き込んだ絵が暗い所（影の中）では、電球のつやを出さない
  c += shine * pow(max(dot(n, h), 0.), mix(60., 260., vG)) * vG * vG * 3.2 * lit;
  c += shine * pow(max(dot(n, h), 0.), 22.) * wood * lit;
  c += texture2D(night, vec2(atan(r.x, -r.z) * .48 + .5, clamp(r.y * .8 + .25, 0., 1.)), 4.5).rgb * (edge * .7 + .03) * vG * .8 * mirror;
  // 爆発と銃口の光
  for (int i = 0; i < ${FLASHES}; i++) { vec3 d = flashes[i].xyz - vP; float q = dot(d, d); c += (c * 1.6 + vec3(.05, .035, .02)) * vec3(1., .58, .24) * flashes[i].w * max(dot(n, normalize(d)), 0.) / (q * 22. + .06); }
  gl_FragColor = vec4(c, 1.);
}`;

const image = async (url) => { const t = await new T.TextureLoader().loadAsync(url); t.colorSpace = T.NoColorSpace; t.anisotropy = 8; return t; };

// base: 素材の置き場所、look: 光の数字。返り値の root を場面に置き、update(カメラ) を毎フレーム呼び、flash(場所, 強さ) で光らせる。使い終わったら dispose()
export async function loadTable(base, look) {
  const root = new T.Group();
  const [buffer, desk, props, night] = await Promise.all([fetch(`${base}desk.bin`).then((r) => { if (!r.ok) throw new Error("desk"); return r.arrayBuffer(); }), image(`${base}desk.jpg`), image(`${base}props.jpg`), image(`${base}night.jpg`)]);
  night.wrapS = T.MirroredRepeatWrapping;
  const size = new DataView(buffer).getUint32(0, true), parts = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, size)));
  const shared = { night: { value: night }, lamp: { value: new T.Vector3(...look.lamp) }, shine: { value: new T.Vector3(...look.shine) }, mirror: { value: look.mirror }, sky: { value: new T.Vector2(look.sky[0], look.sky[1]) }, dim: { value: new T.Vector3(...look.sky[2]) }, eye: { value: new T.Vector3() }, seen: { value: [new T.Vector4(), new T.Vector4()] }, flashes: { value: Array.from({ length: FLASHES }, () => new T.Vector4()) } };
  let at = 4 + size;
  const take = (Type, n) => { const a = new Type(buffer, at, n); at += Math.ceil((n * Type.BYTES_PER_ELEMENT) / 4) * 4; return a; };
  for (const { name, verts, index } of parts) {
    const shape = new T.BufferGeometry();
    shape.setAttribute("position", new T.BufferAttribute(take(Float32Array, verts * 3), 3));
    shape.setIndex(new T.BufferAttribute(take(Uint32Array, index), 1));
    shape.setAttribute("uv", new T.BufferAttribute(take(Uint16Array, verts * 2), 2, true));
    shape.setAttribute("normal", new T.BufferAttribute(take(Int8Array, verts * 3), 3, true));
    shape.setAttribute("gloss", new T.BufferAttribute(take(Uint8Array, verts), 1, true));
    const mesh = new T.Mesh(shape, new T.ShaderMaterial({ uniforms: { ...shared, baked: { value: name === "desk" ? desk : props }, wood: { value: name === "desk" ? look.wood : 0 } }, vertexShader: VERT, fragmentShader: FRAG, side: T.DoubleSide }));
    // 兵士の影だけを受ける、同じ形の重ね
    const shade = new T.Mesh(shape, new T.ShadowMaterial({ opacity: look.shade, color: 0x050308, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }));
    shade.material.onBeforeCompile = (s) => { // 透かした所には、影も落とさない
      Object.assign(s.uniforms, { seen: shared.seen, eye: shared.eye });
      s.vertexShader = `varying vec3 vP;\n${s.vertexShader}`.replace("void main() {", "void main() {\nvP = position;");
      s.fragmentShader = `varying vec3 vP;\n${CLEAR}\n${s.fragmentShader}`.replace("void main() {", "void main() {\nclearWay(vP);");
    };
    shade.receiveShadow = true; shade.renderOrder = 1;
    root.add(mesh, shade);
  }
  // 部屋の奥。背景の絵を、大きな筒の内側に貼る
  const room = new T.Mesh(new T.CylinderGeometry(6, 6, 7, 48, 1, true), new T.ShaderMaterial({ side: T.BackSide, depthWrite: false, uniforms: shared,
    vertexShader: "varying vec2 u; void main(){ u = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
    fragmentShader: "uniform sampler2D night; uniform vec2 sky; uniform vec3 dim; varying vec2 u; void main(){ vec3 c = texture2D(night, vec2(u.x * 4., u.y), 2.).rgb; gl_FragColor = vec4(pow(c, vec3(sky.x)) * sky.y * smoothstep(.02, .4, u.y) + dim, 1.); }" }));
  room.position.set(0, 1.4, -1.2); room.renderOrder = -100; root.add(room);
  let next = 0;
  return {
    root,
    dispose() { root.removeFromParent(); root.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); }); for (const t of [desk, props, night]) t.dispose(); },
    flash(p, power) { shared.flashes.value[next = (next + 1) % FLASHES].set(p.x, Math.max(0.03, p.y ?? 0.05), p.z, power); },
    // list: 見せたい兵士の場所（2人まで）。替わった時は、いったん閉じてから開く
    clear(list, dt) {
      shared.seen.value.forEach((v, i) => {
        const p = list[i], far = p && Math.hypot(p.x - v.x, p.z - v.z) > 0.15;
        if (p && (!far || v.w < 0.05)) { v.x = p.x; v.y = (p.y ?? 0) + 0.07; v.z = p.z; v.w = Math.min(1, v.w + dt * 5); } else v.w = Math.max(0, v.w - dt * 9);
      });
    },
    update(cam, dt) { shared.eye.value.copy(cam.position); for (const f of shared.flashes.value) f.w = f.w < 0.01 ? 0 : f.w * Math.exp(-dt * 11); },
  };
}

// 戦場の境目。兵士が出られない所を、机に貼ったマスキングテープで見せる
export function tapeEdge(field, lampAt, { CELL, NX, NZ, X0, Z0 }) {
  const lines = [], inside = (c, r) => c >= 0 && r >= 0 && c < NX && r < NZ && field.play[r * NX + c];
  // 遊べる範囲は台形なので、各行の左右の端と、上下の行の端を結べば足りる
  const rows = [];
  for (let r = 0; r < NZ; r++) { let a = -1, b = -1; for (let c = 0; c < NX; c++) if (inside(c, r)) { if (a < 0) a = c; b = c; } if (a >= 0) rows.push([r, a, b]); }
  const at = (c, r) => [X0 + c * CELL, Z0 + r * CELL], [first, last] = [rows[0], rows.at(-1)];
  // 途中の行から、左右の辺の傾きを求める（端の行は、手前の角が欠けることがあるため）
  const [m, n] = [rows[Math.floor(rows.length * 0.1)], rows[Math.floor(rows.length * 0.75)]];
  const side = (k, r) => { const t = (r - m[0]) / (n[0] - m[0]); return m[k] + (n[k] - m[k]) * t + (k === 2 ? 1 : 0); };
  const corners = [at(side(1, first[0]), first[0]), at(side(2, first[0]), first[0]), at(side(2, last[0] + 1), last[0] + 1), at(side(1, last[0] + 1), last[0] + 1)];
  corners.forEach((p, i) => lines.push([p, corners[(i + 1) % 4]]));
  const shape = new T.BufferGeometry(), points = [], uv = [];
  for (const [a, b] of lines) {
    const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz), w = 0.011, px = (-dz / l) * w, pz = (dx / l) * w, e = 0.02 / l;
    const p = [[a[0] - dx * e - px, a[1] - dz * e - pz], [b[0] + dx * e - px, b[1] + dz * e - pz], [b[0] + dx * e + px, b[1] + dz * e + pz], [a[0] - dx * e + px, a[1] - dz * e + pz]], q = [[0, 0], [l, 0], [l, 1], [0, 1]];
    for (const i of [0, 2, 1, 0, 3, 2]) { points.push(p[i][0], 0.0012, p[i][1]); uv.push(...q[i]); }
  }
  shape.setAttribute("position", new T.Float32BufferAttribute(points, 3)); shape.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  return new T.Mesh(shape, new T.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, side: T.DoubleSide, uniforms: { lamp: { value: new T.Vector3(...lampAt) } },
    vertexShader: "varying vec2 u; varying vec3 p; void main(){ u = uv; p = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
    fragmentShader: "uniform vec3 lamp; varying vec2 u; varying vec3 p; float h(vec2 v){ return fract(sin(dot(v, vec2(12.98, 78.2))) * 43758.5); } void main(){ float d = distance(p, lamp), n = h(floor(u * vec2(420., 9.))); gl_FragColor = vec4(vec3(.95, .80, .52) * (.05 + 1.5 / (1. + d * d * 2.2)) * (.72 + n * .16), .62 * smoothstep(0., .1, u.y) * smoothstep(1., .9, u.y)); }" }));
}
