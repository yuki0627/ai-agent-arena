// 一覧ページと振り分けに使う、このゲームの情報。
export default {
  id: "agent-cypher",
  title: "AGENT CYPHER",
  catch: "お前のAI、どこまで戦える？",
  description: "動物型ロボットに日本語で作戦を教え、あとは自動で戦うのを応援する4機のバトルロイヤル。縮む円の中で、最後に残った1機が勝ち。20人の大会もできる。",
  facts: ["1人から20人", "1戦90秒", "作戦は日本語300字"],
  art: "card.webp",
  server: true,
  durableObjects: [{ binding: "AGENT_CYPHER_ROOM", className: "AgentCypherRoom" }], // wrangler.jsonc と worker/index.js にも書く
};
