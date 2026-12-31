// このゲームの仕掛け。サーバー（src/config.js）と画面の両方が読む。オン・オフの部品は site/tricks.js
export const TRICKS = [
  { id: "cups", name: "カップを1つずつ開ける", note: "ダウトの後、カップを1つずつ開けて数えます。最後の1個まで、ウソか本当か分かりません。", on: true },
  { id: "tower", name: "ウソの塔", note: "宣言のたびにブロックが1個積まれ、無理な宣言ほど大きく揺れます。ウソだと、ついた人の方へ崩れます。", on: true },
];
