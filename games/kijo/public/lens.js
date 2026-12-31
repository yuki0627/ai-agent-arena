// 画面の仕上げ。明るい所のにじみ、手前と奥のぼけ、色の調子を、描いた絵に重ねる。
import * as T from "./vendor/three.module.min.js";

const VERT = "varying vec2 u; void main(){ u = uv; gl_Position = vec4(position.xy, 0., 1.); }";
const pass = (uniforms, fragmentShader) => new T.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader, depthTest: false, depthWrite: false, blending: T.NoBlending });

export class Lens {
  // light: スマホ向けの軽い仕上げ
  constructor(gl, light) {
    this.gl = gl; this.light = light; this.levels = light ? 4 : 5;
    const make = () => new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType, depthBuffer: false });
    this.main = new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType, samples: light ? 2 : 4 });
    this.main.depthTexture = new T.DepthTexture(4, 4);
    this.down = Array.from({ length: this.levels }, make); this.up = Array.from({ length: this.levels - 1 }, make);
    this.scene = new T.Scene(); this.cam = new T.Camera(); this.quad = new T.Mesh(new T.PlaneGeometry(2, 2)); this.quad.frustumCulled = false; this.scene.add(this.quad);
    this.shrink = pass({ t: { value: null }, px: { value: new T.Vector2() } }, `uniform sampler2D t; uniform vec2 px; varying vec2 u;
      vec3 q(float x, float y){ return min(texture2D(t, u + px * vec2(x, y)).rgb, vec3(24.)); }
      void main(){ gl_FragColor = vec4(q(0.,0.) * .25 + (q(-1.,-1.) + q(1.,-1.) + q(-1.,1.) + q(1.,1.)) * .125 + (q(-2.,0.) + q(2.,0.) + q(0.,-2.) + q(0.,2.)) * .0625, 1.); }`);
    this.grow = pass({ t: { value: null }, big: { value: null }, px: { value: new T.Vector2() } }, `uniform sampler2D t, big; uniform vec2 px; varying vec2 u;
      vec3 q(float x, float y){ return texture2D(big, u + px * vec2(x, y)).rgb; }
      void main(){ vec3 b = q(0.,0.) * .25 + (q(-1.,0.) + q(1.,0.) + q(0.,-1.) + q(0.,1.)) * .125 + (q(-1.,-1.) + q(1.,-1.) + q(-1.,1.) + q(1.,1.)) * .0625; gl_FragColor = vec4(mix(texture2D(t, u).rgb, b, .62), 1.); }`);
    this.finish = pass({ t: { value: null }, depth: { value: null }, soft: { value: null }, softer: { value: null }, glow: { value: null }, focus: { value: 1 }, blur: { value: 0 }, near: { value: 0.02 }, far: { value: 30 }, fade: { value: 0 }, punch: { value: 0 }, time: { value: 0 }, aspect: { value: 1 }, spot: { value: new T.Vector3() } }, `
      uniform sampler2D t, depth, soft, softer, glow; uniform float focus, blur, near, far, fade, punch, time, aspect; uniform vec3 spot; varying vec2 u;
      float dist(vec2 p){ float z = texture2D(depth, p).r * 2. - 1.; return 2. * near * far / (far + near - z * (far - near)); }
      vec3 film(vec3 x){ return clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.); }
      void main(){
        vec2 c = u - .5, p = u - c * dot(c, c) * punch * .5; float d = dist(p), k = clamp(abs(1. / focus - 1. / d) * blur, 0., 1.);
        vec3 a = texture2D(t, p).rgb; a = mix(a, texture2D(soft, p).rgb, smoothstep(.12, .45, k)); a = mix(a, texture2D(softer, p).rgb, smoothstep(.45, 1., k));
        a += max(texture2D(glow, p).rgb - .12, 0.) * .42;
        a = film(a * 1.18); a = pow(a, vec3(1. / 2.2));
        a = mix(a, a * a * (3. - 2. * a), .35); a = mix(vec3(dot(a, vec3(.3, .59, .11))), a, .96); a += vec3(-.006, .0, .014) * (1. - a);
        a *= 1. - dot(c * vec2(min(aspect, 1.4), 1.), c * vec2(min(aspect, 1.4), 1.)) * .75;
        // 狙い撃ちの間は、相手のまわりだけを明るく残す
        float away = smoothstep(.10, .34, length((u - spot.xy) * vec2(min(aspect, 1.), 1. / max(aspect, 1.) * aspect))); a = mix(a, vec3(dot(a, vec3(.3, .59, .11))) * vec3(.30, .34, .44), away * spot.z);
        a += (fract(sin(dot(gl_FragCoord.xy + time, vec2(12.9898, 78.233))) * 43758.5453) - .5) * .022;
        gl_FragColor = vec4(a * (1. - fade), 1.);
      }`);
  }
  resize(w, h) {
    this.main.setSize(w, h); this.finish.uniforms.aspect.value = w / h;
    this.down.forEach((r, i) => r.setSize(Math.max(2, w >> (i + 1)), Math.max(2, h >> (i + 1)))); this.up.forEach((r, i) => r.setSize(Math.max(2, w >> (i + 1)), Math.max(2, h >> (i + 1))));
  }
  draw(material, target) { this.quad.material = material; this.gl.setRenderTarget(target); this.gl.render(this.scene, this.cam); }
  // focus: ピントの合う距離、blur: ぼけの強さ、punch: 爆発の瞬間のゆがみ、fade: 暗転、spot: 狙っている相手の [横, 縦, 強さ]（0〜1）
  render(scene, cam, { focus = 1, blur = 0, punch = 0, fade = 0, spot = null }) {
    if (spot) this.finish.uniforms.spot.value.set(...spot); else this.finish.uniforms.spot.value.z = 0;
    const { gl, main, down, up } = this, f = this.finish.uniforms;
    gl.setRenderTarget(main); gl.render(scene, cam);
    let from = main;
    for (const r of down) { this.shrink.uniforms.t.value = from.texture; this.shrink.uniforms.px.value.set(1 / from.width, 1 / from.height); this.draw(this.shrink, r); from = r; }
    for (let i = up.length - 1; i >= 0; i--) { this.grow.uniforms.t.value = down[i].texture; this.grow.uniforms.big.value = from.texture; this.grow.uniforms.px.value.set(1 / from.width, 1 / from.height); this.draw(this.grow, up[i]); from = up[i]; }
    f.t.value = main.texture; f.depth.value = main.depthTexture; f.soft.value = down[0].texture; f.softer.value = down[2].texture; f.glow.value = up[0].texture;
    Object.assign(f.focus, { value: focus }); f.blur.value = blur; f.punch.value = punch; f.fade.value = fade; f.near.value = cam.near; f.far.value = cam.far; f.time.value = performance.now() % 1000;
    this.draw(this.finish, null);
  }
}
