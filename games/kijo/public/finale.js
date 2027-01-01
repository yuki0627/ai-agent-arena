// 決着の見せ方。最後の1人が倒れる所をゆっくり見せる → 別の向きからもう一度 → 勝った兵士が本の上に旗を立てる → 結果の紙。
// 画面のどこかを押すと、結果の紙まで飛ばせる。
import * as T from "./vendor/three.module.min.js";

import { CHEER } from "./director.js";
import { LOOKS, facing } from "./ending.js";
import { DESKS } from "./shared/desks.js";
import { FRAG, SIDES } from "./shared/rules.js";
import { PAINT } from "./toy.js";

const some = () => 1.5 + Math.random() * 1.2, BEATS = { // しぐさごとの、[最初に腕を振り上げるまでの秒数（i は並び順。0 が決めた兵士）, 次までの秒数]
  line: [() => 0.5, () => 1.5], alone: [() => 0.8, () => 2.2], wave: [(i) => 0.3 + i * 0.24, () => 0.9 + Math.random() * 0.5],
  throw: [(i) => (i ? 1.1 + i * 0.3 : 0.35), some], aim: [(i) => (i ? 1.6 + i * 0.25 : 2), some], guard: [() => 2.3, () => 99], free: [(i) => 0.5 + i * 0.3, some],
};
const AGAIN = 1.5, SLOW = 0.55; // もう一度見せる長さ（倒れる瞬間までの、試合の中の秒数）と、流す速さ

export const REACH = FRAG.radius + 0.05; // 爆発からこれより近くで倒れた兵士は、宙を舞う
export const blown = (frame, p) => frame.events.some(([name, , x, z]) => name === "boom" && Math.hypot(x - p.x, z - p.z) < REACH);

// at: 旗を立てる台（shared/desks.js の flag）。旗と兵士は、カメラが回る真ん中の向きに正面を合わせる
export const place = (at, look, flip, [right, near]) => { const a = facing(at, look, flip, 0.5); return { x: at.x + Math.cos(a) * near + Math.sin(a) * right, z: at.z + Math.sin(a) * near - Math.cos(a) * right }; };

// 旗の柄。軍の色の地に、白い帯とマグカップ
function banner(side) {
  const c = document.createElement("canvas"); c.width = 336; c.height = 200;
  const g = c.getContext("2d"); g.fillStyle = `#${PAINT[side].toString(16).padStart(6, "0")}`; g.fillRect(0, 0, 336, 200);
  g.fillStyle = g.strokeStyle = "#f4eedf"; g.fillRect(0, 12, 336, 10); g.fillRect(0, 178, 336, 10);
  g.beginPath(); g.moveTo(112, 58); g.lineTo(196, 58); g.lineTo(196, 128); g.quadraticCurveTo(196, 152, 172, 152); g.lineTo(136, 152); g.quadraticCurveTo(112, 152, 112, 128); g.fill();
  g.lineWidth = 13; g.beginPath(); g.arc(200, 98, 24, -1.5, 1.5); g.stroke();
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; return t;
}

// 風になびく旗
class Flag {
  constructor(side, at, face) {
    this.root = new T.Group(); this.root.position.set(at.x, at.top, at.z); this.root.rotation.y = Math.PI / 2 - face;
    this.pole = new T.Mesh(new T.CylinderGeometry(0.0035, 0.0045, 0.36, 10), new T.MeshStandardMaterial({ color: 0xd8c9a0, roughness: 0.5 })); this.tip = new T.Mesh(new T.SphereGeometry(0.008, 14, 10), new T.MeshStandardMaterial({ color: 0xe0b050, roughness: 0.25, metalness: 0.6 }));
    this.pole.position.y = 0.18; this.tip.position.y = 0.364;
    this.shape = new T.PlaneGeometry(0.21, 0.125, 18, 8); this.base = this.shape.attributes.position.array.slice();
    this.cloth = new T.Mesh(this.shape, new T.MeshStandardMaterial({ map: banner(side), roughness: 0.7, side: T.DoubleSide, emissive: 0xffffff, emissiveIntensity: 0.32 })); this.cloth.material.emissiveMap = this.cloth.material.map;
    this.cloth.position.y = 0.29; this.cloth.frustumCulled = false; this.pole.castShadow = this.cloth.castShadow = true;
    this.root.add(this.pole, this.tip, this.cloth); this.t = 0;
  }
  update(dt) {
    this.t += dt;
    const up = 1 - Math.pow(1 - Math.min(1, this.t / 0.55), 3), a = this.shape.attributes.position.array;
    this.root.scale.set(1, Math.max(0.02, up), 1);
    for (let i = 0; i < a.length; i += 3) {
      const u = (this.base[i] + 0.105) / 0.21;
      a[i] = 0.004 + u * 0.205; a[i + 1] = this.base[i + 1] - u * u * 0.012 + Math.sin(u * 5 - this.t * 6) * 0.004 * u; a[i + 2] = Math.sin(u * 7 - this.t * 7.5) * 0.017 * u;
    }
    this.shape.attributes.position.needsUpdate = true; this.shape.computeVertexNormals();
  }
  dispose() { for (const m of [this.pole, this.tip, this.cloth]) { m.geometry.dispose(); m.material.map?.dispose(); m.material.dispose(); } }
}

export class Finale {
  // say(場面の名前) は大きな文字と音を出す側、done は結果の紙を出す時に呼ばれる。short は、開き直した時など、いきなり結果を出す場合
  // again は、最後の一発をもう一度見せるか（仕掛けの設定）。wiped は、全員を倒して決着したか。時間切れには最後の一発が無いので、勝ち名乗りから始める
  // ending は、勝ち方ごとの見せ方（ending.js の endingOf）
  constructor(stage, { winner, say, done, short, again = true, wiped = true, ending }) {
    const { look = "plain", star, flip = 1 } = ending ?? {};
    Object.assign(this, { stage, winner, say, done, repeat: again, t: 0, step: 0, men: [], star, flip, look: LOOKS[look], calm: stage.director.calm, at: DESKS[stage.field.desk].flag });
    this.history = stage.history.slice(); this.point = () => this.fall ?? stage.fell;
    // 最後に倒れた兵士と、倒した兵士の場所。絵が追いつく前に、届いている場面から先に調べておく
    // 同じ時に勝った側の兵士も倒れることがあるので、負けた側の兵士を選ぶ
    const decisive = (f) => f.events.findLast((e) => e[0] === "die" && (!winner || SIDES[f.units.find((u) => u[0] === e[1])?.[1]] !== winner)), frame = this.history.findLast(decisive), die = frame && decisive(frame), spot = (id) => { const r = frame.units.find((u) => u[0] === id) ?? stage.units.get(id); return !r ? null : Array.isArray(r) ? { id, side: SIDES[r[1]], x: r[2], z: r[3], y: r[4] } : { id, side: r.side, x: r.x, z: r.z, y: r.y }; };
    if (die) { this.fall = spot(die[1]); if (this.fall) this.fall.blown = !this.calm && blown(frame, this.fall); this.by = die[3] ? spot(die[3]) : null; }
    this.body = () => { const u = die && stage.units.get(die[1]); return u?.dead ? u : null; }; // 倒れた後の体。手榴弾で宙を舞うと、倒れた所から離れていく
    if (short || !this.history.length) { this.step = 3; stage.settleAll(); if (winner && stage.ready && !stage.units.size) stage.stand(winner, ending?.up ?? []); if (winner && stage.list(winner).length) this.gather(); this.salute(); stage.director.aside = true; done(); return; } // 兵士が届いていれば（答え合わせの後）、旗の場面に戻る
    if (!wiped) return void this.cheer();
    stage.rate = this.calm ? 1 : 0.32;
    stage.director.set("last", { point: this.point, by: this.by, body: this.body });
    say("decided");
  }

  // 場面を順に進める。時間は、見ている人の秒数
  update(dt) {
    this.t += dt; this.flag?.update(dt);
    for (const [i, u] of this.men.entries()) { // 勝った兵士は、腕を振り上げてはねる。いつ始めるかは、勝ち方で違う
      if (u.st === "throw" && !u.one) u.st = "hold";
      if (u.shots?.[0] > (u.cheer -= dt)) { u.shots.shift(); u.kick = 1; } // 決めた兵士が、撃ってみせる
      if (u.cheer < 0) { u.cheer = this.beat[1](); u.st = "throw"; u.post = "stand"; u.yaw = this.yaw + (i % 2 ? -0.2 : 0.2); u.hop = 0; this.stage.fx.anim(u, "throw"); }
      u.hop = (u.hop ?? 9) + dt; u.y = this.at.top + (this.calm || u.hop > 0.84 ? 0 : Math.abs(Math.sin((u.hop / 0.42) * Math.PI)) * (this.look.act === "wave" ? 0.03 : 0.016)); // 人形らしく、2回はねる
    }
    const after = this.t - (this.step === 1 ? AGAIN / SLOW : 0); // 弾が当たってからの秒数
    if (this.step < 2 && !this.calm && after > 0) this.stage.rate = after < (this.step ? 0.5 : 1) ? 0.32 : 0.9; // 当たる瞬間はゆっくり、その後は、倒れきるまでを見せる
    if (this.step === 0 && this.t > 2.4) { if (this.calm || !this.repeat || this.history.length < 8) this.cheer(); else this.again(); }
    else if (this.step === 1 && after > 1.9) this.cheer();
    else if (this.step === 2 && this.t > CHEER) this.finish();
  }

  again() {
    const s = this.stage;
    this.fall ??= s.fell; // 流し直すと前に倒れた兵士の分も届くので、最後の1人の場所を控えておく
    this.step = 1; this.t = 0;
    s.replay(this.history, AGAIN, SLOW); s.cutTo(); s.director.set("replay", { point: this.point, by: this.by, body: this.body });
    this.say("replay");
  }

  cheer() {
    const s = this.stage;
    this.step = 2; this.t = 0;
    s.settleAll(); s.cutTo(); s.rate = 1;
    if (this.winner) { this.gather(); s.drops.tidy(this.at, 0.26); }
    this.salute();
    this.say("winner");
  }
  salute() { this.stage.director.set(this.men.length ? "cheer" : "orbit", { point: this.at, look: this.look, flip: this.flip }); }

  // 生き残った兵士を、本の上の旗のまわりに集める
  gather() {
    const s = this.stage, { places, act = "free" } = this.look, face = facing(this.at, this.look, this.flip, 0.5);
    this.men = s.list(this.winner).sort((a, b) => (b.number === this.star) - (a.number === this.star)); this.flag = new Flag(this.winner, this.at, face); s.scene.add(this.flag.root);
    this.yaw = Math.PI / 2 - face; this.beat = BEATS[act];
    this.men.forEach((u, i) => {
      const p = place(this.at, this.look, this.flip, places[i % places.length]), hero = act === "aim" && !i;
      Object.assign(u, p, { y: this.at.top, st: "hold", post: act === "wave" || hero || (act === "guard" && i % 2) ? "kneel" : "stand", to: null, kick: 0, hop: 9, cheer: this.beat[0](i), shots: hero ? [1.4, 0.8] : null, // shots: 腕を振り上げるまでの残りが、この秒数になったら撃つ
        yaw: act === "guard" ? Math.atan2(p.x - this.at.x, p.z - this.at.z) : this.yaw + (hero ? this.flip * 0.8 : i % 2 ? -0.2 : 0.2) });
    });
  }

  finish() { if (this.step === 3) return; if (this.step < 2) this.cheer(); this.step = 3; this.stage.director.aside = true; this.done(); }
  dispose() { if (this.flag) { this.stage.scene.remove(this.flag.root); this.flag.dispose(); this.flag = null; } this.men = []; this.step = 3; }
}
