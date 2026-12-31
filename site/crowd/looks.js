// 観客のスマホのページ（/crowd/<ゲーム>/<部屋>）の、ゲームごとの見た目。色と書体だけを、そのゲームの画面にそろえる。
//   css   … /crowd.css の後に読む CSS。この site/crowd/ に <ゲームの id>.css の名前で置く
//   theme … スマホの上の帯の色（#rrggbb）
// ゲームが game.js に crowd を書いていれば、そちらを使う（書いたら、ここの行は消す。残すと、ゲームのページを丸ごと観客席にした時に、ここの CSS も読み込まれる）。どちらも無いゲームは、共通の見た目のまま。
// scripts/assemble.js（ページを作る）・worker/router.js（返すページを選ぶ）・site/crowd.js が読む
export const LOOKS = {
  "agent-cypher": { css: "/crowd/agent-cypher.css", theme: "#15161b" },
  "liars-dice": { css: "/crowd/liars-dice.css", theme: "#070b18" },
};
export const lookOf = (game) => (game.crowd ? { css: `/games/${game.id}/${game.crowd.css}`, theme: game.crowd.theme } : LOOKS[game.id] ?? null);
