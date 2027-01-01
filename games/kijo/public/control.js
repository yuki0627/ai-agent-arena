// 指・マウス・キーボードの操作を、兵士への命令に変える。できるかどうかの最後の判断はサーバーがする。
//  ・自分の兵士を引っぱって離す（または、押して選んでから場所を押す）→ 動く
//  ・敵を押す → 狙う。もう一度どこかを押す → 撃つ
//  ・道具のボタン（1・2・3 のキー）→ 場所を押す。土のうは、横に引いて向きを決められる
import { dist } from "./shared/battlefield.js";
import { FRAG, SMOKE, WALL, other } from "./shared/rules.js";
import { targets } from "./shared/sight.js";

const FINGER = 7; // 指先は見た目より少し下に当たるので、その分を上へ直す
const REACH = { frag: FRAG.reach, smoke: SMOKE.reach };

export class Control {
  // send(命令), onarm(持っている道具), stock() → 残りの数, onmiss(訳) は、兵士のいない所を押した時と、道具を使えない所を押した時
  constructor(stage, { send, onarm, stock, onmiss }) {
    Object.assign(this, { stage, send, onarm, stock, onmiss, tool: null, unit: null, drag: null, enabled: false });
    const c = stage.over;
    // 引っぱっている間は、始めた指だけを見る。2本目の指が触れても、行き先は決まらない
    const same = (e) => !this.drag || this.drag.finger === e.pointerId;
    c.addEventListener("pointerdown", (e) => this.down(e));
    c.addEventListener("pointermove", (e) => { if (same(e)) this.move(e); });
    c.addEventListener("pointerup", (e) => { if (same(e)) this.up(e); });
    c.addEventListener("pointercancel", (e) => { if (same(e)) this.clear(); });
    document.addEventListener("visibilitychange", () => { if (document.hidden) this.clear(); });
    c.addEventListener("contextmenu", (e) => { e.preventDefault(); this.cancel(); });
    // 指を止めている間も兵士は動くので、届くかどうか・安全かどうかの見込みを出し直す
    stage.ontick = () => { if (stage.guide && this.at && performance.now() - this.drawn > 150) this.preview(...this.at); };
    addEventListener("keydown", (e) => this.key(e));
  }

  enable(on) { this.enabled = on; if (!on) this.clear(); }
  clear() { this.tool = this.stage.armed = null; this.unit = null; this.drag = null; this.at = null; this.stage.guide = null; this.onarm(null); }
  cancel() { if (this.stage.aim?.foe) this.send({ type: "cancel" }); this.clear(); }
  arm(tool) {
    if (!this.enabled) return;
    const next = this.tool === tool || !this.stock()[tool] ? null : tool;
    if (this.stage.aim?.foe) this.send({ type: "cancel" });
    this.clear(); this.tool = this.stage.armed = next; this.onarm(next);
  }
  key(e) {
    if (!this.enabled || e.repeat || e.target.closest?.("input, textarea")) return;
    const tool = { 1: "frag", 2: "smoke", 3: "wall" }[e.key];
    if (tool) this.arm(tool);
    else if (e.key === "Escape") this.cancel();
    else if (e.code === "Space" && this.stage.aim?.foe) { e.preventDefault(); this.fire(); }
  }
  fire() { this.send({ type: "fire" }); }

  point(e) { const r = this.stage.over.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }

  // 押した所から一番近い兵士。体のどこを押しても選べる
  pick(side, x, y, reach) {
    let best = null, score = reach;
    for (const u of this.stage.list(side)) {
      const a = this.stage.screen(u.x, u.y, u.z), b = this.stage.screen(u.x, u.y + this.stage.tall * 1.2, u.z);
      if (!a || !b) continue;
      const X = b[0] - a[0], Y = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * X + (y - FINGER - a[1]) * Y) / (X * X + Y * Y || 1)));
      const d = Math.hypot(a[0] + X * t - x, a[1] + Y * t - y + FINGER);
      if (d < score) { score = d; best = u; }
    }
    return [best, score];
  }

  down(e) {
    if (!this.enabled || this.drag || e.button > 0) return;
    e.preventDefault();
    const [x, y] = this.point(e), me = this.stage.me, finger = e.pointerId;
    this.stage.over.setPointerCapture(e.pointerId);
    if (this.tool) { this.drag = { finger, tool: this.tool, x0: x, y0: y }; this.preview(x, y); return; }
    const reach = Math.max(34, this.stage.W * 0.07), [mine, dm] = this.pick(me, x, y, reach), [foe, df] = this.pick(other(me), x, y, reach);
    if (this.stage.aim?.foe) { // 狙っている間は、別の敵を押した時だけ狙い直し、ほかはどこを押しても撃つ
      if (foe && foe.id !== this.stage.aim.foe && df < 20) this.send({ type: "aim", id: foe.id });
      else if (mine && dm < 20 && !(foe && df < dm)) this.drag = { finger, unit: mine, x0: x, y0: y, moved: false, aiming: true }; // 自分の兵士の上だけは、引っぱれば移動、押しただけなら射撃
      else this.fire();
      return;
    }
    if (foe && df < dm) { this.unit = null; this.stage.guide = null; this.send({ type: "aim", id: foe.id }); return; }
    if (mine) { this.at = null; this.unit = mine; this.drag = { finger, unit: mine, x0: x, y0: y, moved: false }; this.stage.guide = { kind: "select", unit: mine }; return; }
    if (this.unit) { this.drag = { finger, unit: this.unit, x0: x, y0: y, moved: true }; this.preview(x, y); return; }
    const [far] = this.pick(other(me), x, y, reach * 1.6); // 奥の敵は小さいので、近くに自分の兵士がいない時は、広めに拾う
    if (far) this.send({ type: "aim", id: far.id }); else this.onmiss();
  }

  move(e) {
    if (!this.enabled) return;
    const [x, y] = this.point(e);
    if (this.drag?.unit && !this.drag.moved && Math.hypot(x - this.drag.x0, y - this.drag.y0) > 10) { this.drag.moved = true; if (this.drag.aiming) this.send({ type: "cancel" }); }
    if (this.drag ? this.drag.tool || this.drag.moved : this.tool) this.preview(x, y);
  }

  up(e) {
    const d = this.drag;
    this.drag = null;
    if (!d || !this.enabled) return;
    const [x, y] = this.point(e);
    if (d.unit) {
      if (!d.moved) { if (d.aiming) this.fire(); return; } // 選んだだけ。次に押した場所へ動く
      this.drag = d; const q = this.preview(x, y); this.drag = null;
      if (q?.to && !d.unit.dead) this.send({ type: "move", id: d.unit.id, x: q.to.x, z: q.to.z });
      this.unit = null; this.stage.guide = null;
      return;
    }
    this.drag = d; const q = this.preview(x, y); this.drag = null;
    if (!q?.ok) { this.at = null; this.stage.guide = null; if (q?.why) this.onmiss(q.why); return; } // 届かない・置けない時は、訳を下に出して輪を消す。道具は持ったまま、選び直せる
    if (d.tool === "wall") this.send({ type: "wall", ax: q.a.x, az: q.a.z, bx: q.b.x, bz: q.b.z }); else this.send({ type: d.tool, x: q.at.x, z: q.at.z });
    this.clear();
  }

  // いま離したら何が起きるかを、絵で見せる
  preview(x, y) {
    this.at = [x, y]; this.drawn = performance.now();
    const s = this.stage, mine = s.list(s.me);
    if (this.drag?.unit) {
      const unit = this.drag.unit, p = s.ground(x, y);
      let to = p && s.field.spots.filter((q) => !mine.some((u) => u !== unit && dist(s.goals.get(u.id) ?? u, q) < 0.045)).map((q) => [q, dist(q, p)]).filter((q) => q[1] < 0.085).sort((a, b) => a[1] - b[1])[0]?.[0];
      to ??= p && s.field.near(p.x, p.z, 0.16);
      const smokes = (s.last?.smokes ?? []).map(([x, z]) => ({ x, z })); // サーバーで、いま出ている煙。画面の煙の粒（fx）は、晴れた後も少し残るので使わない
      return (s.guide = { kind: "move", unit, to, path: to && s.field.path(unit, to), hits: to && targets(s.field, smokes, to, s.list(other(s.me))), x, y });
    }
    const tool = this.drag?.tool ?? this.tool, at = s.ground(x, y);
    if (!at) return null;
    if (tool === "wall") return (s.guide = this.wallAt(x, y, at));
    const why = !s.inside(at) ? "机の線の中へ" : !mine.some((u) => dist(u, at) <= REACH[tool]) ? "遠すぎる。もっと近くへ" : null;
    return (s.guide = { kind: tool, at, ok: !why, why, own: tool === "frag" && mine.some((u) => s.field.blast(at, u) > 0) });
  }

  wallAt(x, y, at) {
    const s = this.stage, from = this.drag && s.ground(this.drag.x0, this.drag.y0);
    let a, b;
    if (from && dist(from, at) >= WALL.min) { const k = Math.min(1, WALL.max / dist(from, at)); a = { x: from.x, z: from.z }; b = { x: from.x + (at.x - from.x) * k, z: from.z + (at.z - from.z) * k }; }
    else { const c = from ?? at; a = { x: c.x - 0.09, z: c.z }; b = { x: c.x + 0.09, z: c.z }; }
    const middle = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
    const why = !s.field.wallCells(a, b) ? (s.inside(a) && s.inside(b) ? "物に重なっている" : "机の線の中へ") : !s.list(s.me).some((u) => dist(u, middle) <= WALL.reach) ? "味方の近くに置く" : null;
    return { kind: "wall", a, b, ok: !why, why };
  }
}
