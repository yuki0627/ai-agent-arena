// 2人対戦のルールと強さの数字。遊びの手ざわりを変えたい時は、まずここを直す。
// 長さの単位は「カメラの高さ = 1」。兵士の背は 0.14。青と橙に、同じ数字が使われる。
export const SIDES = ["blue", "orange"];
export const other = (side) => (side === "blue" ? "orange" : "blue");

export const RULES = {
  timeLimit: 120, // 試合の長さ（秒）
  soldiers: 5,
  hp: 3,
  items: { frag: 3, smoke: 2, wall: 3 }, // 手榴弾・煙幕・土のうの数
};

export const SOLDIER = {
  height: 0.14,
  runSpeed: 0.3, // 1秒に進む距離
  hitRate: 0.05, // 立っている相手への、1発の基本の当たりやすさ
  burst: [3, 5], // 1回に続けて撃つ弾の数（最小・最大）
  shotGap: 0.115, // 弾と弾の間（秒）
};

export const FRAG = { radius: 0.21, near: 0.1, middle: 0.16, fuse: 0.8, reach: 1.15 }; // fuse: 落ちてから爆発するまでの秒数。短いと、赤い輪を見てから兵士を逃がせない
export const SMOKE = { radius: 0.17, seconds: 7.5, reach: 1.15 };
export const WALL = { min: 0.09, max: 0.26, reach: 0.75, heights: [0, 0.028, 0.052, 0.073], bulletDamage: 0.45, fragDamage: 75 };

// 狙い撃ち。照準の輪は close 秒で閉じ、閉じてから perfect 秒以内に撃つと「ぴったり」
export const SNIPE = { close: 0.8, perfect: 0.35, cooldown: 8, damage: 1, perfectDamage: 2, giveUp: 4, again: 1 }; // again: 物の陰に隠れられて撃てなかった時に、待つ秒数

// にらみ合い。両軍合わせて men 人以下で、wait 秒のあいだ1発も撃たれなければ、count 秒の秒読みをして、その時の人数で決める。差が無い間は、始めない
export const CALM = { men: 4, wait: 8, count: 10 };
export const leftOf = ({ t, closeAt }) => Math.min(RULES.timeLimit, closeAt || Infinity) - t; // 残り時間。にらみ合いの秒読みの間は、その残り

// 仕掛け「ピンセットの救助」。人数の差が gap になってから delay 秒後に、負けている側の1人が体力 hp で戻る。1試合に1回だけ
// lower: 置く前のこの秒数は、下ろし始めているので置き場所を大きく変えない ／ leave: 置いた後、ピンセットが上へ去るまで
export const RESCUE = { gap: 2, delay: 4, hp: 2, lower: 0.8, leave: 1.4 };

// 仕掛け「観客が机に物を落とす」。quiet 秒だれも倒れないと、観客が vote 秒で投票し、決まった物が warn 秒後に落ちる。1試合に times 回まで
// size は [幅, 奥行き, 高さ]。どれも、しゃがんだ兵士が隠れられる高さ
export const DROP = {
  quiet: 10, vote: 5, warn: 3, times: 2, last: 25, front: 0.16, // last: 残りがこの秒数より短ければ、もう聞かない ／ front: 兵士から、敵の側へこれだけ離れた所に落とす（m）
  // vote が長いと、静かな間に聞き始めても、落ちるまでに撃ち合いが終わる。AI どうしの1920試合で、7秒なら落ちるまでに3人以上倒れたのが27%、5秒なら15%
  things: { eraser: { name: "消しゴム", size: [0.17, 0.075, 0.08] }, sugar: { name: "角砂糖", size: [0.09, 0.09, 0.088] }, pencil: { name: "赤えんぴつ", size: [0.44, 0.058, 0.062] } },
};

export const LINE = { blue: -0.9, orange: -1.4 }; // 自軍側の端の線（z）。守る側は、ふだんここを越えない。あいだが机の真ん中

export const STEP = 0.05; // 計算の刻み（秒）
