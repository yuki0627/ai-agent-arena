// ゲームの一覧。ここに足したゲームだけが、一覧ページ・静的ファイルの配信・サーバーの振り分けに載る。
// 並び順がそのまま一覧ページの順番になる。足し方は CONTRIBUTING.md を参照。
import liarsDice from "./liars-dice/game.js";
import agentCypher from "./agent-cypher/game.js";
import kijo from "./kijo/game.js";

export const GAMES = [liarsDice, agentCypher, kijo];

// ゲームの置き場所（URL）。/games/<id>/ で固定
export const baseOf = (game) => `/games/${game.id}`;
