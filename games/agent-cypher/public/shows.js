// 会場の画面を盛り上げる演出の一覧。司会者が、受付の間に1つずつ入り切りできる。on は最初の設定。
//   勝ち負けの条件が変わる物は、最初は切っておく。
export const SHOWS = [
  { id: "focus", on: true, name: "殴り合いの所へカメラが寄る", note: "倒れる瞬間は、少しゆっくりになる" },
  { id: "words", on: true, name: "作戦の言葉が大きく出る", note: "見せてよいと答えた人の文だけ。動いた瞬間に1行ずつ" },
  { id: "replay", on: true, name: "決まり手をもう一度見せる", note: "準決勝と決勝だけ。1戦が6秒延びる" },
  { id: "secret", on: true, name: "優勝を最後の最後に発表する", note: "決勝3戦目の点を伏せ、表彰で1人ずつ明かす" },
];
export const showDefaults = () => Object.fromEntries(SHOWS.map((s) => [s.id, s.on]));
