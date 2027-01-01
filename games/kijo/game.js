// 一覧ページと振り分けに使う、このゲームの情報。
export default {
  id: "kijo", // フォルダ名と同じ。URL は /games/kijo/ になる
  title: "机上作戦",
  catch: "机の上が、戦場になる。",
  description: "ティッシュ箱やマグカップの陰で、小さな兵士5人ずつが撃ち合うリアルタイム戦。指で動かして戦うことも、作戦を書いてAIに任せることもできる。",
  facts: ["2人で対戦", "1試合2分", "カメラで1人用も"],
  art: "card.jpg", // public/ の中の絵。横1200×縦750
  crowd: { css: "seat.css", theme: "#0c1013" }, // 観客のスマホの見た目
  server: true, // games/servers.js に登録したサーバー側の処理を使う
  durableObjects: [{ binding: "KIJO_ROOM", className: "KijoRoom" }], // wrangler.jsonc と worker/index.js にも書く
};
