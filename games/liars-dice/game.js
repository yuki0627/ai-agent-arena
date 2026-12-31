// 一覧ページと振り分けに使う、このゲームの情報。
export default {
  id: "liars-dice", // フォルダ名と同じ。URL は /games/liars-dice/ になる
  title: "ライアーズダイス",
  catch: "あなたの作戦で、AIがウソをつく。",
  description: "サイコロを隠して宣言し、相手のウソを見破る1対1の心理戦。自分で戦うことも、作戦を書いてAIに任せることもできる。",
  facts: ["2人で対戦", "サイコロ3個ずつ", "人・AI・練習プログラム"],
  art: "card.svg", // public/ の中の絵。横1200×縦750
  watch: "?watch", // 開くとすぐに、練習プログラムどうしの試合が始まる場所
  server: true, // games/servers.js に登録したサーバー側の処理を使う
  durableObjects: [{ binding: "LIARS_DICE_ROOM", className: "LiarsDiceRoom" }], // wrangler.jsonc と worker/index.js にも書く
};
