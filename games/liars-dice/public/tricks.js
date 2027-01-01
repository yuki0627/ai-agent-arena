// このゲームの仕掛け。サーバー（src/config.js）と画面の両方が読む。オン・オフの部品は site/tricks.js
export const TRICKS = [
  { id: "cups", name: "カップを1つずつ開ける", note: "ダウトの後、カップを1つずつ開けて数えます。ウソか本当かが決まる1個は、なるべく最後に開けます。", on: true },
  { id: "crowd", name: "みんなで見破る", note: "ダウトの後、開ける前に、観客がスマホで「ウソ」「本当」を5秒で選びます。当てた人に点が入ります。", on: true },
  { id: "tower", name: "ウソの塔", note: "宣言のたびにブロックが1個積まれ、無理な宣言ほど大きく揺れます。ウソだと、ついた人の方へ崩れます。", on: true },
  { id: "edge", name: "崖っぷちの変身", note: "あと1回負けると終わりの側が、姿を変えます。両方なら最終決戦です。", on: true },
  { id: "shadow", name: "ウソをつくと影が笑う", note: "ウソの宣言をすると、影が笑います。AI か練習プログラムどうしの試合だけで働きます。", on: false, not: ["cups", "crowd"] },
  { id: "fate", name: "運命のサイコロ", note: "両方があと1敗の最後のラウンドは、卓の真ん中にサイコロがもう1個入ります。開けるまで、だれにも見えません。", on: false, rule: true },
];
// いまのルールの印（方式と、ルールの変わる仕掛け）。画面で見たルールと、部屋のルールが同じかを比べるために使う
export const rulesOf = (mode, tricks) => [mode, ...TRICKS.filter((x) => x.rule && tricks?.[x.id]).map((x) => x.id)].join(" ");
