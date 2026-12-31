// 2人対戦の効果音。どの場面でどの音を、どれくらいの間隔で鳴らすかを決める。鳴らすのは共通の部品（/sfx.js）。
// 音の説明と大きさは ../sfx.json、音の作り方は ../tools/make-sounds.mjs にある。

// 名前: [続けて鳴らす最短の間隔（ミリ秒）, 同時に鳴る数, 鳴り終わるまで（ミリ秒）, 種類の数]
// 種類の数がある音は「名前-1」「名前-2」… の順に選び、高さも少し揺らす。同じ音のくり返しに聞こえないようにするため
export const MIX = {
  "gun-blue": [95, 3, 200, 3],
  "gun-orange": [95, 3, 200, 3],
  impact: [280, 1, 160, 4],
  hit: [120, 2, 240, 3],
  fall: [200, 2, 520, 2],
  lock: [300, 1, 150],
  snipe: [200, 2, 600],
  crit: [250, 2, 650],
  perfect: [500, 1, 900],
  throw: [200, 2, 450],
  boom: [150, 2, 1600, 2],
  smoke: [300, 2, 1900],
  bag: [180, 2, 300, 2],
  crumble: [250, 2, 650],
  step: [130, 2, 170, 4],
  count: [500, 1, 250],
  start: [1000, 1, 1700],
  alert: [1500, 1, 900],
  hurry: [1500, 1, 1250],
  tick: [800, 1, 150],
  ready: [1000, 1, 500],
  warn: [700, 1, 400],
  rule: [500, 1, 400],
  heart: [900, 1, 450],
  finish: [3000, 1, 1800],
  rise: [2000, 1, 1350],
  win: [2000, 1, 2200],
  lose: [2000, 1, 1800],
  draw: [2000, 1, 1600],
  "ui-ok": [40, 2, 150], "ui-aim": [40, 2, 150], "ui-no": [80, 2, 150],
};
const SHAKE = 0.06; // 高さの揺れ。±6%
const BUSY = 1200; // この間（ミリ秒）に鳴った銃声の数で、次の銃声の大きさを決める

// sfx: 共通の部品（/sfx.js の createSfx が返す物）
export function createSounds(sfx) {
  const last = {}, ends = {}, turn = {};
  let shots = [];
  // delay は秒、pan は左右（-1〜1）。鳴らせたら true
  function play(name, { gain = 1, delay = 0, pan = 0 } = {}) {
    if (!Object.hasOwn(MIX, name)) return false;
    const [every, max, length, kinds] = MIX[name], now = performance.now(), ringing = (ends[name] ?? []).filter((t) => t > now);
    if (now - (last[name] ?? -Infinity) < every || ringing.length >= max) return false;
    const next = ((turn[name] ?? 0) % (kinds ?? 1)) + 1, rate = kinds ? 1 + (Math.random() * 2 - 1) * SHAKE : 1;
    if (!sfx.play(kinds ? `${name}-${next}` : name, { volume: gain, rate, delay, pan })) return false;
    last[name] = now; turn[name] = next; ends[name] = [...ringing, now + delay * 1000 + length / rate];
    return true;
  }
  // 撃ち合いが激しいほど、1発を小さくする。大きな音（爆発・倒れる・実況）が埋もれないようにするため
  const crowd = () => { const now = performance.now(); shots = shots.filter((t) => now - t < BUSY); shots.push(now); return 1 / Math.sqrt(1 + shots.length / 4); };
  return {
    // 1人用と共通の絵の部品（solo/kijo/fx.js）が呼ぶ名前。渡される大きさは使わず、左右の位置だけを使う
    gun: (team, _, pan) => play(team === "b" ? "gun-blue" : "gun-orange", { gain: crowd(), pan }),
    tick: (what, _, pan) => play("impact", { pan }), boom: (_, pan) => play("boom", { pan }), smoke: () => play("smoke"),
    snipe: (hit, pan) => { const ok = play("snipe", { pan }); if (hit) play("crit", { delay: 0.06, pan }); return ok; }, // 当たった時は、銃声のすぐ後に重い一打を足す
    bag: (pan) => play("bag", { pan }), crumble: (pan) => play("crumble", { pan }), step: (pan) => play("step", { pan }),
    ready: () => play("ready"), // 狙い撃ちが、また使えるようになった
    warn: () => play("warn"), // 敵の手榴弾が、自分の兵士の近くに落ちる
    rule: () => play("rule"), // AIに任せた作戦の決まりが動いた
    heart: () => play("heart"), // 最後のひとり。残っている間、何度呼んでも約1秒に1回だけ鳴る
    finish: () => play("finish"), // 決着の瞬間の一打
    rise: () => play("rise"), // 決着から勝ち名乗りへ切り替わる時の盛り上げ。鳴り終わる約1.3秒後に win を続ける
    play,
  };
}
