// 煙と火の粒の見た目。粒の動きは 1人用（solo/kijo/fx.js）のまま、絵と光の当たり方だけを差し替える。
// 絵には、もくもくした形の向き（どちらへふくらんでいるか）も入れておき、戦場の光の側を明るく、反対側を暗くする。
import * as T from "./vendor/three.module.min.js";

const TILE = 256; // 4種類の形を、2×2に並べる
function clouds() {
  const N = Float32Array.from({ length: 4096 }, () => Math.random()), data = new Uint8Array(TILE * TILE * 16), F = new Float32Array(TILE * TILE);
  const soft = (x, y) => { // なめらかな乱数
    const i = Math.floor(x), j = Math.floor(y), f = x - i, h = y - j, a = f * f * (3 - 2 * f), b = h * h * (3 - 2 * h), q = (p, r) => N[(p & 63) + (r & 63) * 64];
    return (q(i, j) * (1 - a) + q(i + 1, j) * a) * (1 - b) + (q(i, j + 1) * (1 - a) + q(i + 1, j + 1) * a) * b;
  };
  for (let t = 0; t < 4; t++) {
    for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) { // こぶの高さ。山を丸く、谷を細くすると、煙らしくなる
      let sum = 0, a = 0.6, s = 4.4; for (let o = 0; o < 4; o++) { const w = soft((x / TILE) * s + t * 17, (y / TILE) * s + t * 9) * 2 - 1; sum += a * Math.sqrt(Math.sqrt(w * w + 0.02)); a *= 0.42; s *= 2.03; } F[y * TILE + x] = sum;
    }
    for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) {
      const u = (x + 0.5) / (TILE / 2) - 1, v = (y + 0.5) / (TILE / 2) - 1, r = Math.hypot(u, v), f = F[y * TILE + x];
      const right = F[y * TILE + Math.min(TILE - 1, x + 4)], down = F[Math.min(TILE - 1, y + 4) * TILE + x], edge = Math.min(1, Math.max(0, (1.02 - r - (0.72 - f) * 0.75) * 1.9));
      const k = ((y + (t >> 1) * TILE) * TILE * 2 + x + (t & 1) * TILE) * 4, put = (n) => Math.round(Math.max(0, Math.min(1, n)) * 255);
      data[k] = put(0.42 + f * 0.75); data[k + 1] = put(0.5 + u * 0.4 + (f - right) * 1.5); data[k + 2] = put(0.5 + v * 0.4 + (f - down) * 1.5);
      data[k + 3] = put(edge * edge * (3 - 2 * edge) * Math.min(1, (1 - r) * 4));
    }
  }
  const map = new T.DataTexture(data, TILE * 2, TILE * 2); map.minFilter = T.LinearMipmapLinearFilter; map.magFilter = T.LinearFilter; map.generateMipmaps = true; map.needsUpdate = true; return map;
}

// material を差し替え、戦場の光の色（tint）と、光のある場所（lamp）を入れる所を返す
export function puffLook(material) {
  const tint = { value: new T.Vector3(1, 1, 1) }, lamp = { value: new T.Vector3(0, 1, 0) }, thin = { value: 1 }; // thin: 煙の濃さ
  material.uniforms.t.value.dispose(); material.uniforms.t.value = clouds(); Object.assign(material.uniforms, { tint, lamp, thin });
  material.vertexShader = material.vertexShader
    .replace("varying float vA;", "varying float vA; varying vec2 vR; varying vec3 vL; uniform vec3 lamp;")
    .replace("vec2 q=mat2", "vR=vec2(c,s); vL=normalize((viewMatrix*vec4(normalize(lamp-aP.xyz),0.)).xyz); vec2 q=mat2");
  material.fragmentShader = `uniform sampler2D t; uniform vec3 tint; uniform float thin; varying vec4 vC; varying vec2 vU, vR; varying float vA; varying vec3 vL;
    void main() {
      vec4 q = texture2D(t, vU); float a = q.a * vC.a * mix(thin, 1., vA); vec2 n = q.gb * 2. - 1.; n = mat2(vR.x, vR.y, -vR.y, vR.x) * n;
      float lit = dot(normalize(vec3(n, .75)), vL) * .5 + .5; // 裏側にも、少し光が回り込む
      vec3 haze = vC.rgb * tint * q.r * mix(.30, 1.45, lit * lit);
      vec3 fire = vC.rgb * mix(vec3(.9, .62, .1), vec3(1.15, 1.2, 1.3), smoothstep(.25, 1., q.a * q.r)); // 火は、芯が白く、ふちが赤い
      fire = vec3(fire.r, max(fire.g, fire.r * .34), fire.b * smoothstep(.25, .8, vC.g / vC.r)); // 消えかけの火が、桃色に転ばないようにする
      gl_FragColor = vec4(mix(haze, fire, vA) * a, a * (1. - vA));
    }`;
  material.needsUpdate = true; return { tint, lamp, thin };
}
