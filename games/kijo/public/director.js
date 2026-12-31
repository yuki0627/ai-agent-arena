// カメラ係。対戦する人の画面では、いつも同じ位置から机を見下ろす。
// 観戦の画面では、戦っている所を追い、倒れた・爆発した瞬間に寄る。試合の始まりと決着は、どちらの画面でも動く。
import * as T from "./vendor/three.module.min.js";
import { facing } from "./ending.js";
import { BEFORE, Reel } from "./reel.js";
import { FRAG, SIDES } from "./shared/rules.js";
import { FOCAL } from "./shared/view.js";

const DEG = 180 / Math.PI, HOME = { eye: [0, 1, 0], at: [0, 0, -0.9], fov: 2 * Math.atan(0.5 / FOCAL) * DEG }; // 操作する画面の位置
const ease = (k) => k * k * (3 - 2 * k), mix = (a, b, k) => a + (b - a) * k;
const MIDDLE = { x: 0, z: -1.05 }, TILTS = [0.42, 0.7, 1.05, 1.7, 2.8]; // TILTS = 見下ろす角度（高さ÷横の距離）の候補
const BIG = 0.27; // 倒れる兵士の背の高さが、画面の高さのこれより小さくなるなら、撃った兵士は一緒に入れない
export const CHEER = 3.8; // 旗の場面の長さ（秒）
const SHUT = 0.19, PULLS = [1, 1.3, 1.7], TALLEST = 0.8, NET = 150; // NET: 高さの控えの、縦横の升目の数（2cm おき） ／ 物が画面のこの割合より多くをふさぐ構図は、避ける（寄っていく分を見込んで、実際の映像で25%を超えない値） ／ ふさがる時に、どれだけ引いてみるか（決着の1人は、大きく見せたいので、2つ目まで） ／ 机の上の、いちばん高い物より上
const LOOK = 0.12; // 寄っている間、物がふさいでいないかを見直す間（秒）
const AROUND =FRAG.radius * 1.5; // 手榴弾の場面で、一緒に入れる兵士の範囲
const HOLD = 1.2; // 追いつめられた兵士に寄ったら、少なくともこの秒数は、離れない。寄ってすぐ戻ると、ちらついて見える
const HERO = 0.7, GLIMPSE = 0.5, LAID = 0.4, FACE = 0.13; // 決着の一発で、撃った兵士を先に見せる長さ（秒） ／ これより短くしか見せられない時は、見せない ／ 前に倒れた兵士を、これだけは見せてから替える ／ 撃った兵士の背の高さが、画面の高さのこれより大きく写っていれば、先に見せなくてよい
const ROWS = [0.5, 0.35, 0.19, 0.04, -0.12, -0.27, -0.43, -0.58], FEET = [-0.74, -0.92]; // 物がふさいでいないかを見る高さ（画面の中央が 0、上の端が 1）。中ほど ／ 下の端。下の端の手前の物は、同じくらいの構図の中で避けるだけにする
const SWAP = 3.5; //青が右、橙が左に写る構図を、どれだけ避けるか。物にふさがれる・足もとが隠れる・手前の兵士と重なる、を避ける方が先
const LEAD = 0.7, STAY = 0.5, ENOUGH = 0.8; // 物が落ちる何秒前から何秒後まで映すか（救助・倒れる瞬間と重なる時）／ 残りがこの秒数より短ければ、もう寄らない
// いちばん離れている2人。この2人が入れば、間の全員が入る
function ends(list) {
  let best = [list[0], list[0]], far = 0.01;
  for (const a of list) for (const b of list) { const d = Math.hypot(a.x - b.x, a.z - b.z); if (d > far) { far = d; best = [a, b]; } }
  return best;
}
// いちばん近い、敵同士の2人
function closest(units) {
  let best = null, near = 9;
  for (const a of units) if (a.side === "blue") for (const b of units) if (b.side === "orange") { const d = Math.hypot(a.x - b.x, a.z - b.z); if (d < near) { near = d; best = [a, b]; } }
  return best;
}
// 大差がついた後の、追いつめられた側（残り2人以下で、2人以上の差）の、いちばん敵に近い兵士と、その敵。まだ大差でなければ null
function hunted(units) {
  const [low, high] = ["blue", "orange"].map((s) => units.filter((u) => u.side === s)).sort((a, b) => a.length - b.length);
  if (!low.length || low.length > 2 || high.length - low.length < 2) return null;
  const [a, b] = closest(units); return a.side === low[0].side ? [a, b] : [b, a];
}

export class Director {
  // height(x, z) は、その場所に置いてある物の高さ
  // fog() は、いま出ている煙幕の場所の一覧
  constructor(live, height, fog = () => []) { this.live = live; this.height = height; this.fog = fog; this.eye = new T.Vector3(...HOME.eye); this.at = new T.Vector3(...HOME.at); this.fov = HOME.fov; this.mode = live ? "wide" : "home"; this.t = 0; this.turn = 0; this.shot = this.film = null; this.plans = []; this.reel = new Reel(); this.men = []; this.clock = 0; this.calm = matchMedia("(prefers-reduced-motion: reduce)").matches; }

  // 決着の時に、最後の1人の倒れる所をもう映していたら、その向きのまま続ける
  set(mode, info = null) {
    const end = mode === "last" && info?.point(), film = end && this.film?.men.some((p) => Math.hypot(p.x - end.x, p.z - end.z) < 0.01) ? this.film : null;
    this.aside = false; this.mode = mode; this.t = 0; this.info = info && { ...info, film }; this.shot = this.film = null; this.plans = []; this.met = false; if (mode !== "last") this.led = false;
  }
  // 1つの所に寄る。weight が大きい見せ場は、いまの寄りを差し替える。倒れる瞬間の予定（reel.js）がある時は、いつもそちらが先
  cue(point, weight, seconds = 1.5) { this.duel(() => point, null, weight, seconds); }
  // 手榴弾の落ちる所・爆発した所に寄る。まわりの兵士も、近い人から順に、入るだけ一緒に入れる
  burst(spot, seconds) {
    if (!this.free(2)) return;
    const far = (u) => Math.hypot(u.x - spot.x, u.z - spot.z), near = this.men.filter((u) => far(u) < AROUND).sort((a, b) => far(a) - far(b)).map(({ x, z, y, side }) => ({ x, z, y, side }));
    this.duel(() => spot, null, 2, seconds); this.shot.near = near;
  }
  // near: 見どころに寄るか（仕掛け「見どころに寄るカメラ」。stage.js が入れる）
  free(weight) { return this.live && this.near !== false && !this.calm && this.mode === "wide" && !this.reel.busy(this.clock, 1) && !this.holding && !(this.shot && this.shot.t < this.shot.seconds && this.shot.weight >= weight) && !(this.rest > 0 && weight < 3); }
  get holding() { return !!this.shot?.prey && this.shot.t < HOLD; }
  // 2人を、同じ画面に入れて見せる
  duel(a, b, weight, seconds) { if (this.free(weight)) this.shot = { a, b, weight, seconds, t: 0, hidden: 0 }; }

  // 時刻が先に分かっている見せ場（落ちてくる物・ピンセットの救助）を予約する。重なった時は、順に見せる（due）。
  // point: 追う所（up は、机からどれだけ上を見るか）／ to: 行き先。そこが見える向きを選ぶ ／ from: 出発する所 ／ peak: いちばん見せたい時刻 ／ until: 終わる時刻 ／ back(): どれだけ引くか ／ sharp: peak の一瞬を逃すと、もう見られない物
  follow(plan) { this.plans.push(Object.assign(plan, { weight: 5, says: [], t: 0 })); }
  // 題字を、その見せ場が映ってから出す。カメラが寄らない画面では、すぐ出す
  tell(plan, say) { if (this.live && this.near !== false && !this.calm && this.mode === "wide" && this.plans.includes(plan) && this.shot !== plan) plan.says.push(say); else say(); }

  // 予約した見せ場のうち、いま映す物。落ちる瞬間（sharp）を先に決め、残りの時間を救助に使う。すぐ離れることになる時は、寄らない
  due() {
    const now = this.clock, on = this.shot, sharp = this.plans.find((p) => p.sharp), slow = this.plans.find((p) => !p.sharp);
    const over = (p) => now > (p.sharp && slow ? p.peak + STAY : p.until);
    for (const p of this.plans) if (over(p)) p.says.splice(0).at(-1)?.(); else if (p.sharp && now > p.peak - LEAD + 0.1) for (const say of p.says.splice(0)) say(); // 映せないまま過ぎた時も、題字は出す
    this.plans = this.plans.filter((p) => !over(p));
    const wait = sharp && this.plans.includes(sharp) ? sharp : null, rest = slow && this.plans.includes(slow) ? slow : null;
    if (wait && (!rest || now > wait.peak - LEAD || (on === wait && wait.peak - now < 2))) return wait;
    return rest && (on === rest || Math.min(rest.until, wait ? wait.peak - LEAD : Infinity) - now > ENOUGH) ? rest : wait;
  }

  // 目から p までの間に、物がないか
  sees([ex, ey, ez], p, y = 0.06) {
    for (let i = 0; i < 26; i++) { const k = i / 27; if (this.height(mix(ex, p.x, k), mix(ez, p.z, k)) > mix(ey, (p.y ?? 0) + y, k)) return false; }
    return true;
  }

  // 画面の中ほど（上の表示と下の字幕を除いた所）のうち、list の人より手前か、すぐ横にある物がふさぐ割合（0〜1）。見せたい所は見えていても、カップが画面の3割を隠すことがある。
  // 画面を縦横に割った点ごとに、目から線を伸ばし、list の人の奥行きまでに物に当たるかを見る。足もとの低い物は数えない
  // tops: 高さの控え。1回の構図選びの間に、同じ所を何度も調べない。配列は使い回す（毎回作ると、弱い端末で引っかかる）
  blank() { return (this.tops ??= new Float32Array(NET * NET)).fill(-1); }
  cover({ eye: [ex, ey, ez], at: [ax, ay, az], fov }, list, aspect, tops = this.blank(), rows = ROWS) {
    const fx = ax - ex, fy = ay - ey, fz = az - ez, long = Math.hypot(fx, fy, fz) || 1, flat = Math.hypot(fx, fz) || 1, high = Math.tan(fov / 2 / DEG), low = Math.min(...list.map((p) => p.y ?? 0)) + 0.045;
    const far = 1.1 * Math.max(...list.map((p) => ((p.x - ex) * fx + ((p.y ?? 0) + 0.05 - ey) * fy + (p.z - ez) * fz) / long));
    const top = (x, z) => { const i = Math.round((x + 1.5) / 0.02), j = Math.round((z + 2.6) / 0.02); if (i < 0 || j < 0 || i >= NET || j >= NET) return this.height(x, z); const k = j * NET + i; return tops[k] < 0 ? (tops[k] = this.height(i * 0.02 - 1.5, j * 0.02 - 2.6)) : tops[k]; };
    let shut = 0;
    for (const v of rows) for (let i = 0; i < 20; i++) {
      const u = ((i + 0.5) / 10 - 1) * aspect * high, w = v * high, dx = fx / long - (fz / flat) * u - ((fx * fy) / (flat * long)) * w, dy = fy / long + (flat / long) * w, dz = fz / long + (fx / flat) * u - ((fz * fy) / (flat * long)) * w;
      for (let k = Math.max(0.04, dy < 0 ? (ey - TALLEST) / -dy : 0); k < far; k += 0.02) { const y = ey + dy * k, h = y > 0 ? top(ex + dx * k, ez + dz * k) : 9; if (h > y) { if (y > 0 && h > low) shut++; break; } }
    }
    return shut / (rows.length * 20);
  }
  // p の兵士が、上の表示と下の字幕を除いた、見やすい枠に入るか
  framed({ eye: [ex, ey, ez], at: [ax, ay, az], fov }, p, aspect, edge = 0.76) {
    const fx = ax - ex, fy = ay - ey, fz = az - ez, long = Math.hypot(fx, fy, fz) || 1, flat = Math.hypot(fx, fz) || 1, dx = p.x - ex, dy = (p.y ?? 0) + 0.07 - ey, dz = p.z - ez;
    const deep = (dx * fx + dy * fy + dz * fz) / long, right = (dz * fx - dx * fz) / flat, up = (dy * flat - ((dx * fx + dz * fz) / flat) * fy) / long, tall = deep * Math.tan(fov / 2 / DEG);
    return deep > 0 && Math.abs(right) < tall * aspect * edge && up < tall * 0.36 && up > -tall * 0.5;
  }
  // p に立つ兵士の背の高さが、画面の高さのどれだけになるか（0〜1）
  tall({ eye: [ex, ey, ez], at: [ax, ay, az], fov }, p) {
    const fx = ax - ex, fy = ay - ey, fz = az - ez, deep = ((p.x - ex) * fx + ((p.y ?? 0) + 0.07 - ey) * fy + (p.z - ez) * fz) / (Math.hypot(fx, fy, fz) || 1);
    return deep > 0 ? 0.07 / (deep * Math.tan(fov / 2 / DEG)) : 0;
  }
  // 目から p までの間に、生きている兵士が立っているか
  crossed([ex, ey, ez], p) {
    const dx = p.x - ex, dz = p.z - ez, long = dx * dx + dz * dz || 1;
    return this.men.some((u) => { const k = ((u.x - ex) * dx + (u.z - ez) * dz) / long; return k > 0.05 && k < 1 && Math.hypot(u.x - p.x, u.z - p.z) > 0.03 && Math.hypot(ex + dx * k - u.x, ez + dz * k - u.z) < 0.05 && mix(ey, (p.y ?? 0) + 0.05, k) < (u.y ?? 0) + 0.14; });
  }
  // 目から p までの間に、煙幕があるか
  hazy([ex, ey, ez], p) {
    const dx = p.x - ex, dz = p.z - ez, long = dx * dx + dz * dz || 1;
    return this.fog().some((f) => { const k = Math.max(0, Math.min(1, ((f.x - ex) * dx + (f.z - ez) * dz) / long)); return Math.hypot(ex + dx * k - f.x, ez + dz * k - f.z) < 0.15 && mix(ey, 0.06, k) < 0.2; });
  }

  // 青が、橙より右に写るか。上の名札は青が左なので、逆だと、どちらの軍か迷う。list が片方の軍だけの時は、立っている全員の並びで見る
  swapped({ eye: [ex, , ez], at: [ax, , az] }, list) {
    const men = SIDES.every((s) => list.some((p) => p.side === s)) ? list : this.men, mean = (side) => { const own = men.filter((p) => p.side === side); return own.reduce((v, p) => v + p.z * (ax - ex) - p.x * (az - ez), 0) / own.length; };
    return mean("blue") > mean("orange"); // どちらかの軍がいなければ、数にならず、false
  }

  // 決着の一発を撃った兵士だけの構図。man は倒れる兵士、view はその構図。もう大きく一緒に写っている時・撃った兵士が立っていない時は、null
  // 弾が同じ向きに飛んで見えるよう、2人を結ぶ線の、同じ側から映す
  hero(man, view, aspect) {
    const by = man.by?.id === undefined || man.by.id === man.id ? null : this.men.find((u) => u.id === man.by.id), g = this.stand(view.a, view.b, view, aspect);
    if (!by || this.calm || (this.framed(g, by, aspect) && this.sees(g.eye, by) && this.tall(g, by) > FACE * Math.min(1, aspect * 1.6))) return null;
    const line = Math.atan2(man.z - by.z, man.x - by.x), way = Math.sin(view.side - line) < 0 ? -1 : 1, v = this.compose([{ x: by.x, z: by.z, y: by.y, line, way, last: true }], [], aspect, line + way * 1.1, man.by); // 走りながら撃つ兵士もいるので、撃つ所でも見える向きにする
    return v && { id: by.id, side: v.side, tilt: v.tilt, back: v.back, t: 0 };
  }
  // 決着の一発が近づいたら、撃った兵士を先に見せるかを、1回だけ決める。兵士が倒れる時刻は変わらない
  herald(aspect) {
    const { films } = this.reel, i = films.findIndex((f) => f.men.some((p) => p.last)), film = films[i], fall = film?.men[0].t, now = this.clock;
    if (!film || film.told || this.calm || now < Math.max(fall - BEFORE - HERO, i ? films[i - 1].men.at(-1).t + LAID : 0)) return;
    film.told = true; const until = Math.min(fall - 0.3, Math.max(fall - BEFORE, now + HERO));
    if (until - now < GLIMPSE || !(film.view ??= this.frame(film, aspect))) return;
    const hero = this.hero(film.men.find((p) => p.last), film.view, aspect);
    if (hero) { Object.assign(film, { hero, turn: until, from: now }); films.splice(0, i); }
  }
  // 撃った兵士を見せている間の、カメラの位置。見せ終わったら null。決着の場面に入ると時間がゆっくり進むので、実際の秒数でも切り上げる
  leading(hero, over, dt, aspect) {
    const u = hero && !over && (hero.t += dt) < HERO + 0.2 && this.men.find((p) => p.id === hero.id), was = this.led; this.led = !!u;
    return u ? { ...this.stand(u, u, { ...hero, side: hero.side + hero.t * 0.04 }, aspect), quick: 6, free: true, cut: !was } : null;
  }
  // 倒れる瞬間の構図。試合を決める一発（last）は、その兵士を大きく見せる方を選ぶ。一緒に倒れる人も、撃った人も、入れられる時だけ
  frame({ men }, aspect) { const last = men.find((p) => p.last), by = men.map((p) => p.by).filter(Boolean); return last ? this.compose([last], [...men.filter((p) => p !== last), ...by], aspect) : this.compose(men, by, aspect); }

  // must の全員が、物に隠れず、見やすい枠に入る向きと高さを選ぶ。無ければ null。
  // want（撃った兵士など。先に書いた人ほど大事）は、入れても must の全員が大きく写って、足もとまで見える時だけ、一緒に入れる。near に近い向き（ふだんは右の横から。青が左、橙が右）を優先し、低い所から見えなければ、上から見下ろす
  // from（運ばれる兵士が倒れていた所）は、同じ向きから寄った時に、なるべく見えるようにする
  // 物が画面を大きくふさぐ向き（SHUT）は避け、want を減らしても、少し引いてもだめな時だけ、いちばんふさがない向きにする
  compose(must, want, aspect, near = null, from = null, large = BIG) {
    const big = large * Math.min(1, aspect * 1.6), tops = this.blank(); let spare = null; // 細長い画面では、1人だけを映しても小さくなる
    for (let n = want.length; n >= 0; n--) {
      const list = [...must, ...want.slice(0, n)], [a, b] = ends(list), m = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 }, base = near ?? this.around(m), line = Math.atan2(b.z - a.z, b.x - a.x), one = a === b;
      let best = null, least = 1e9;
      for (const pull of must.some((p) => p.last) ? PULLS.slice(0, 2) : PULLS) for (let i = 0; i < 24 && (pull === 1 || !(best?.shut <= SHUT)); i++) for (const tilt of TILTS) { // ふだんの向きに近い順に調べると、残りの多くは、物を調べずに済む
        const side = base + ((i % 2 ? 1 : -1) * Math.ceil(i / 2) * Math.PI) / 12, back = pull * (one && a.blown ? 1.35 : 1), view = this.stand(a, b, { side, tilt, back }, aspect), { eye } = view, off = Math.abs(Math.atan2(Math.sin(side - base), Math.cos(side - base)));
        let cost = off * 0.9 + (one ? 0 : Math.abs(Math.cos(side - line)) * 0.8) + tilt * 1.1, shut = 0;
        if (cost >= least || (n && must.some((p) => this.tall(view, p) < big)) || !list.every((p) => this.framed(view, p, aspect) && this.sees(eye, p, 0.09) && this.sees(eye, p, 0.05))) continue;
        const part = must.some((p) => !this.sees(eye, p, 0.015) || (p.head && !this.sees(eye, { ...p.head, y: p.y }, 0.02))); // 足もとか、倒れた後の頭が、物に隠れる
        if (n && part) continue;
        cost += (part ? 4 : 0) + (from && !this.sees(this.stand(from, from, { side, tilt }, aspect).eye, from, 0.04) ? 4 : 0);
        for (const p of must) cost += (this.crossed(eye, p) ? 3 : 0) + (this.hazy(eye, p) ? 1.5 : 0);
        if (n < want.length && !this.framed(view, want[n], aspect, 0.95)) cost += 2; // 大きくは入れられない兵士も、端に写る向きがあれば、そちらにする
        if (a.way ? Math.sin(side - a.line) * a.way < 0 : this.swapped(view, list)) cost += a.way ? 5 : SWAP;
        if (cost < least) { shut = this.cover(view, list, aspect, tops); cost += shut * 6 + (shut > SHUT ? 6 + shut * 20 : 0); }
        if (cost < least) cost += this.cover(view, list, aspect, tops, FEET) * 4;
        if (cost < least) { least = cost; best = { a, b, side, tilt, back, shut }; }
      }
      if (best?.shut <= SHUT) return best;
      if (best && !(spare?.shut <= best.shut)) spare = best;
    }
    return spare;
  }
  // 手榴弾で倒れる1人は、宙を舞う分だけ引いておく（blown）
  stand(a, b, { side, tilt, back = a === b && a.blown ? 1.35 : 1 }, aspect) {
    const x = (a.x + b.x) / 2, z = (a.z + b.z) / 2, y = Math.max(a.y ?? 0, b.y ?? 0), d = Math.hypot(a.x - b.x, a.z - b.z), turn = Math.abs(Math.sin(side - Math.atan2(b.z - a.z, b.x - a.x)));
    const far = Math.max(aspect < 1 ? 0.62 : d < 0.01 ? 0.5 : 0.36, ((d / 2) * turn + 0.12) / (0.3 * Math.min(aspect, 1.9)) + (d / 2) * (1 - turn)), r = far * back * Math.min(1, 1.45 / Math.hypot(1, tilt)); // 真上に近い時も、離れすぎない
    return { eye: [x + Math.cos(side) * r, y + 0.05 + r * tilt, z + Math.sin(side) * r], at: [x, y + 0.055 + 0.06 * far + (a.up ?? 0), z], fov: 36 }; // 少し上を見て、上の大きな文字に兵士が隠れないようにする
  }

  // 観戦のカメラを置く向き。ゆっくり左右に回る。右の奥には本の山と鉢植えがあるので、奥を見る時ほど手前へ回り込む
  around(p) { return 0.36 + Math.sin(this.turn * 0.11) * 0.28 + Math.max(0, Math.min(0.5, (-1.25 - p.z) * 1.1)); }

  // 観戦の基本の位置。右の横から、左に青、右に橙が来る向きで、生きている兵士が全員入るように引く
  wide(units, dt, aspect) {
    const list = units.length ? units : [MIDDLE];
    let [x0, x1, z0, z1] = [9, -9, 9, -9];
    for (const u of list) { x0 = Math.min(x0, u.x); x1 = Math.max(x1, u.x); z0 = Math.min(z0, u.z); z1 = Math.max(z1, u.z); }
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, span = Math.max(0.42, (z1 - z0) * 0.62, (x1 - x0) * 0.75 * Math.min(aspect, 1.6)), near = 1 - Math.exp(-dt * 0.9);
    this.focus ??= { x: cx, z: cz, span };
    this.focus.x = mix(this.focus.x, cx, near); this.focus.z = mix(this.focus.z, cz, near); this.focus.span = mix(this.focus.span, span, near);
    if (!this.calm) this.turn += dt;
    const f = this.focus, a = this.around(f), back = 0.52 + f.span * (aspect < 1 ? 1.8 : 0.84), up = 0.28 + f.span * 0.5 + Math.sin(this.turn * 0.17) * 0.04;
    return { eye: [f.x + Math.cos(a) * back, up, f.z + Math.sin(a) * back], at: [f.x, 0.045, f.z], fov: 38 };
  }

  // 操作する画面。戦場の横幅（スマホの 9:16 の画面）がいつも入るよう、細長い画面では縦の画角を広げる。横長の画面では、上下の表示に兵士が隠れないよう少し引く
  // 横長の画面では、細長い戦場を横から見て、画面いっぱいに使う（左が青、右が橙。上の名札と同じ並び）
  home(aspect) { return aspect > 1 ? { eye: [1.1, 1.17, -1.15], at: [0.01, 0, -1.15], fov: Math.max(aspect > 1.9 ? 54 : 51, 2 * Math.atan(0.8 / aspect) * DEG) } : { ...HOME, fov: 2 * Math.atan((0.5 / FOCAL) * Math.max(aspect > 0.9 ? 1.25 : 1, 0.595 / aspect)) * DEG }; }

  // 戦場の全体が入る、動かない位置
  still(aspect) { const tall = 1.2 * Math.max(1, 1.78 / aspect); return { eye: [Math.cos(0.3) * 1.35 * tall, 0.7 * tall, -1.1 + Math.sin(0.3) * 1.35 * tall], at: [-0.05, 0.03, -1.1], fov: 40 }; }

  goal(units, dt, aspect) {
    const t = this.calm ? 0 : this.t;
    const wait = this.near !== false && !this.calm && this.mode === "wide" && this.plans.find((p) => p.sharp); if (wait) this.reel.spare(wait.peak - LEAD, wait.peak + STAY);
    if (this.live && this.mode === "wide") this.herald(aspect);
    let film = this.live && this.mode === "wide" ? this.reel.now(this.clock) : null;
    if (this.calm && this.mode === "wide") film ??= this.film; // 結果が届くのが遅れても、寄った絵のまま待つ
    // 端末で「視差効果を減らす」を選んだ人には、カメラを動かさない。決着（stage.js が、試合を決める一発だけを予約する）と勝ち名乗りだけは、別の固定した位置へ、1回ずつ切り替えて見せる
    if (this.calm && this.mode !== "cheer" && this.mode !== "last" && !film) return aspect >= 1 && (this.live || this.mode === "orbit") ? this.still(aspect) : this.home(aspect); // 縦長の画面では、横からだと入りきらないので、操作する画面と同じ所から見せる
    if (this.mode === "intro") { // 青 → 橙 → 全体
      const own = (s) => { const l = units.filter((u) => u.side === s), n = l.length || 1; return { x: l.reduce((v, u) => v + u.x, 0) / n, z: l.reduce((v, u) => v + u.z, 0) / n }; };
      const b = own("blue"), o = own("orange"), k = t / (this.info?.seconds ?? 4);
      const met = units.length > 0 && !this.met; this.met = units.length > 0; // 兵士が届いた瞬間に、切り替える
      if (k < 0.42) return { eye: [b.x + 0.42 - k * 0.5, 0.16 + k * 0.1, b.z - 0.42], at: [b.x, 0.07, b.z], fov: 40, cut: met || t < dt * 1.5 };
      if (k < 0.78) { const j = (k - 0.42) / 0.36; return { eye: [o.x + 0.40 - j * 0.2, 0.15 + j * 0.05, o.z + 0.44], at: [o.x, 0.07, o.z], fov: 40, cut: !this.second && (this.second = true) }; }
      const cut = this.second; this.second = false;
      return { ...(this.live ? this.wide(units, dt, aspect) : this.home(aspect)), quick: 3.2, cut };
    }
    // 決着。ここから3つは finale.js が順に切り替える
    const tall = aspect < 1 ? 1.45 : 1, first = t < dt * 1.5; // 縦長の画面では、少し下がる
    // 倒れる瞬間は、倒れる兵士へゆっくり寄る。もう一度の時は、反対側に回る。どちらも、撃った兵士を一緒に入れる
    if (this.mode === "last" || this.mode === "replay") {
      const again = this.mode === "replay", p = this.info.point() ?? MIDDLE, by = this.info.by ? [this.info.by] : [];
      const v = (this.info.view ??= this.info.film?.view ?? this.compose([{ ...p, last: true }], by, aspect, again ? (this.side ?? this.around(p)) + 2.4 : null) ?? this.above([p], aspect));
      if (!again) this.side = v.side; else if (first && by.length) this.info.hero = this.hero({ ...p, by: by[0] }, v, aspect);
      const { film, hero } = this.info, led = this.led, lead = this.leading(again ? hero : film?.hero, again ? t > HERO : this.clock >= film?.turn, dt, aspect); if (lead) return { ...lead, cut: lead.cut || first && again };
      const g = this.stand(v.a, v.b, v, aspect), body = !this.calm && this.info.body?.();
      if (body && (p.blown || !this.framed(g, { ...body, y: body.y - 0.07 }, aspect))) { // 手榴弾で宙を舞う体と、倒れて画面の端にはみ出す体は、カメラの場所を変えずに、目で追う。手前へ飛んで来た時に大きく振り向かないよう、追う幅には限りがある
        const to = [body.x - g.at[0], body.y + 0.04 - g.at[1], body.z - g.at[2]], k = Math.min(p.blown ? 0.9 : 0.5, (0.45 * Math.hypot(g.eye[0] - g.at[0], g.eye[1] - g.at[1], g.eye[2] - g.at[2])) / (Math.hypot(...to) || 1));
        g.at = g.at.map((q, i) => q + to[i] * k);
      }
      return { ...g, fov: g.fov - Math.min(t, 3) * 1.2, quick: body ? 4 : 2.6, free: true, cut: led || first && (again || this.eye.distanceTo(V.set(...g.eye)) > 0.3) };
    }
    if (this.mode === "cheer") { // 結果の紙が出たら（aside）、紙に隠れない所へ兵士を寄せる
      const { point: p, look: l, flip } = this.info, wide = aspect > 1, a = facing(p, l, flip, ease(Math.min(1, t / CHEER))) + Math.sin(t * 0.13) * 0.06, d = this.aside && !wide ? 1.9 : Math.max(l.far - Math.min(t, 6) * l.push, this.aside ? 0.8 : 0) * tall, right = this.aside && wide ? 0.19 : 0, low = this.aside && !wide ? -0.24 : l.at;
      return { eye: [p.x + Math.cos(a) * d + Math.sin(a) * right, wide ? l.up : this.aside ? 0.42 : l.up * 1.5, p.z + Math.sin(a) * d - Math.cos(a) * right], at: [p.x + Math.sin(a) * right, low, p.z - Math.cos(a) * right], fov: 40, cut: first };
    }
    if (this.mode === "orbit") { const a = 0.3 + (this.calm ? 0 : Math.sin(t * 0.06) * 0.5); return { eye: [Math.cos(a) * 1.35 * tall, 0.55 * tall, -1.1 + Math.sin(a) * 1.35 * tall], at: [-0.05, 0.03, -1.1], fov: 40, cut: first }; }
    if (!this.live) return this.home(aspect);
    const w = this.wide(units, dt, aspect), back = !film && !!this.film, due = this.due(), plan = this.near !== false && !this.calm && this.mode === "wide" ? due : null;
    if (film) { // 倒れる瞬間。切り替えたら、倒れきるまで、向きを変えない
      if (!film.view && !(film.view = this.frame(film, aspect))) { film = this.reel.split(); film.view = this.frame(film, aspect) ?? this.above(film.men, aspect); }
      const led = this.led, cut = film !== this.film || led; this.film = film; this.shot = null; this.rest = 1; this.calmFor = 0;
      const lead = this.leading(film.hero, this.clock >= film.turn, dt, aspect); if (lead) return lead;
      const g = this.stand(film.view.a, film.view.b, film.view, aspect);
      return { ...g, fov: g.fov - (this.calm ? 0 : this.clock - (film.turn ?? film.from)) * 1.2, quick: 6, free: true, cut };
    }
    this.film = null;
    const from = this.shot;
    if (plan && plan !== from && !this.holding && !this.reel.busy(this.clock, 0.6)) this.shot = plan;
    else if (!plan && from?.to) { this.shot = null; this.rest = 2.2; return w; }
    if (back && !this.shot) return { ...w, cut: true };
    const s = this.shot;
    if (!s) { // 何も起きていない間は、全体と、いちばん近い敵同士のいる所とを、交互に見せる
      this.calmFor = (this.calmFor ?? 0) + dt;
      const prey = hunted(units); // 大差がついたら、全体は短くし、追いつめられた兵士を大きく見せる。先が見えた試合でも、「逃げ切れるか」を見られる
      if (this.calmFor > (prey ? 1.4 : 4)) { const pair = prey ?? closest(units); if (pair) { this.duel(() => pair[0], () => pair[1], 1, 4.5); if (prey && this.shot) this.shot.prey = true; } }
      return w;
    }
    this.calmFor = 0; s.t += dt;
    if (s.t > s.seconds) { this.shot = null; this.rest = s.weight > 1 ? 2.2 : 0; return w; }
    if (s.to) { // 運ばれる兵士・落ちてくる物。物の上を越えていくので、行き先が見える向きに決めたら、最後まで追う
      const p = s.point(); for (const say of s.says.splice(0)) say();
      if (!s.view) { const v = this.compose([s.to], [], aspect, null, s.from); s.view = v ? { ...v, back: v.tilt > 1 ? 0.92 : 1 } : this.above([s.to], aspect); } // 引く分は、back() で決まっている。見下ろす時は遠くなるので、少し寄る
      return { ...this.stand(p, p, { ...s.view, side: s.view.side + s.t * 0.03, back: (s.view.back ?? 1) * s.back() }, aspect), quick: 7, free: true, cut: s !== from };
    }
    const fresh = !s.view;
    if (fresh && s.near && (s.view = this.compose([s.a()], s.near, aspect, null, null, 0.13))) { const { a: p, b: q } = s.view; s.a = () => p; s.b = () => q; }
    const men = [s.a(), s.b?.()].filter(Boolean), a = men[0], b = men[1] ?? a;
    const seen = () => this.stand(a, b, { ...s.view, side: s.view.side + s.t * 0.03 }, aspect); // ゆっくり回る分も入れた、実際に映す位置
    // 兵士が走って、手前の物が画面をふさぐようになったら、見える向きへ切り替える。カメラが物の中に入りそうな時は、すぐに
    if (s.view && !(s.t < s.look)) { s.shut = this.cover(seen(), men, aspect); s.look = s.t + LOOK; }
    const shut = s.shut ?? 0, most = Math.max(0.24, (s.view?.shut ?? 0) + 0.02); let turned = false;
    if (shut > most && !this.reel.busy(this.clock, 1) && s.t - (s.since ?? 0) > (shut > 0.5 ? 0.2 : HOLD)) {
      const v = s.prey ? this.compose([a], men.slice(1), aspect) : this.compose(men, [], aspect); s.since = s.t;
      if (v?.shut <= SHUT && !(s.b && v.a === v.b)) { s.view = { ...v, side: v.side - s.t * 0.03 }; turned = true; s.hidden = -0.8; s.shut = v.shut; } // 切り替えてすぐには、離れない
    }
    // 動いて物の陰に入ったか、手前の物が画面をふさいだままか、見える向きが無い時は、無理に寄らず、全体に戻る
    if (s.view) { const now = seen(); s.hidden = turned || (men.every((p) => this.framed(now, p, aspect) && this.sees(now.eye, p)) && shut <= most) ? Math.min(0, s.hidden + dt) : s.hidden + dt; }
    if (fresh && !s.near) s.view = s.prey ? this.compose([a], [b], aspect) : this.compose(men, [], aspect);
    if (fresh && s.prey && s.view && s.view.a === s.view.b) { s.b = null; return { ...this.stand(a, a, s.view, aspect), free: true }; } // 敵が遠い時は、追いつめられた兵士だけを映す
    if (!s.view || (fresh && !s.prey && s.view.shut > 0.25) || (s.hidden > 0.4 && !this.holding)) { this.shot = null; this.rest = 1.5; return { ...w, cut: !fresh }; }
    const g = seen(), [x, y, z] = g.eye; // 遠い時や、行く途中に物がある時は、通り抜けずに切り替える
    return { ...g, quick: 3.8, free: true, cut: turned || (fresh && (Math.hypot(this.eye.x - x, this.eye.z - z) > 0.9 || !this.sees([this.eye.x, this.eye.y, this.eye.z], { x, y, z }, 0))) };
  }
  // どの向きからも一緒に見えない時は、真上に近い所から、全員が枠に入るまで引く
  above(men, aspect) {
    const [a, b] = ends(men), base = this.around({ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 }), view = { a, b, side: base, tilt: 4 };
    for (const back of [1, 1.3, 1.6, 2, 2.5, 3.2, 4]) for (const turn of [0, 1.57, 0.8, -0.8]) {
      const v = { ...view, side: base + turn, back }, eye = this.stand(a, b, v, aspect);
      if (men.every((p) => this.framed(eye, p, aspect))) return v;
    }
    return { ...view, back: 4 };
  }
  // いま見せている兵士が、煙に隠れているか
  get clouded() {
    const men = this.film?.men ?? (this.mode === "last" || this.mode === "replay" ? [this.info.point()].filter(Boolean) : []);
    return men.some((p) => this.hazy([this.eye.x, this.eye.y, this.eye.z], p));
  }

  // 手前の箱や本が、見せたい所をふさぐ時に、カメラを持ち上げる高さ
  lift([ex, ey, ez], [ax, ay, az]) {
    for (let up = 0; up < 0.6; up += 0.05) {
      let clear = true;
      for (let i = 0; i < 24 && clear; i++) { const k = i / 26, y = mix(ey + up, ay + 0.03, k); clear = this.height(mix(ex, ax, k), mix(ez, az, k)) < y - 0.05 * (1 - k); }
      if (clear) return up;
    }
    return 0.6;
  }

  update(cam, dt, units, aspect, shake) {
    this.men = units; this.t += dt; this.rest = Math.max(0, (this.rest ?? 0) - dt);
    const g = this.goal(units, dt, aspect), shot = this.shot?.view ? this.shot : null;
    if (shot !== this.held) { this.held = shot; g.cut ||= this.mode === "wide" && V.copy(this.at).sub(this.eye).angleTo(W.set(...g.at).sub(U.set(...g.eye))) > 0.6; } // 寄る時と離れる時に、向きが大きく変わるなら、振り回さずに切り替える
    const k = g.cut || this.calm || this.mode === "home" ? 1 : 1 - Math.exp(-dt * (g.quick ?? 1.8));
    if (!this.calm && this.mode !== "home" && this.mode !== "cheer" && !g.free) g.eye[1] += this.lift(g.eye, g.at);
    this.eye.lerp(V.set(...g.eye), k); this.at.lerp(V.set(...g.at), k); this.fov = mix(this.fov, g.fov, k);
    cam.position.copy(this.eye);
    if (shake > 0.01 && !this.calm) { const n = performance.now() / 1000, s = shake * 0.012 * this.eye.distanceTo(this.at); cam.position.x += Math.sin(n * 71) * s; cam.position.y += Math.sin(n * 83 + 1) * s; cam.position.z += Math.sin(n * 67 + 2) * s; }
    this.kick = this.calm ? 0 : Math.max(0, (this.kick ?? 0) - dt * 3); // 狙い撃ちが当たった瞬間の寄り
    cam.up.set(0, 1, 0); cam.lookAt(this.at); cam.fov = this.fov * (1 - ease(this.kick) * 0.06); cam.aspect = aspect; cam.updateProjectionMatrix(); cam.updateMatrixWorld(true);
    return this.eye.distanceTo(this.at);
  }
}
const V = new T.Vector3(), W = new T.Vector3(), U = new T.Vector3();
