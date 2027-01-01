// 会場の画面を盛り上げる演出の一覧。司会者が、受付の間に1つずつ入り切りできる。on は最初の設定。
//   勝ち負けの条件が変わる物は、最初は切っておく。
export const SHOWS = [
  { id: "focus", on: true, name: "殴り合いの所へカメラが寄る", note: "倒れる瞬間は、少しゆっくりになる" },
  { id: "words", on: true, name: "作戦の言葉が大きく出る", note: "見せてよいと答えた人の文だけ。動いた瞬間に1行ずつ" },
  { id: "replay", on: true, name: "決まり手をもう一度見せる", note: "準決勝と決勝だけ。1戦が6秒延びる" },
  { id: "secret", on: true, name: "優勝を最後の最後に発表する", note: "決勝3戦目の点を伏せ、表彰で1人ずつ明かす。2戦目までに優勝が決まった時は伏せない" },
  { id: "cheer", on: true, name: "スマホの声援が会場の画面に届く", note: "出番でない人と、脱落した人が送れる" },
  { id: "roar", on: true, name: "戦っている人が、1戦に1回だけ掛け声を出せる", note: "機体の上に言葉が大きく出る。勝ち負けには影響しない" },
  { id: "gift", on: false, name: "観客の差し入れで条件が変わる", note: "戦いの前に10秒の投票が入る。選ばれた物で、その1戦のルールが変わる。投票できるのは出番でない参加者なので、全員が出る戦いでは投票は無い" },
];
// 差し入れの中身。数字は engine.js の GIFTS。color は、白い文字を載せる濃い色
export const GIFTS = [
  { id: "heal", icon: "💚", name: "大きな回復", note: "回復の量が25から60になる", color: "#1f7a4d" },
  { id: "zone", icon: "🔥", name: "円が早く縮む", note: "30秒ではなく12秒から縮む", color: "#c2341a" },
  { id: "items", icon: "📦", name: "回復が何度も出る", note: "2回だった回復が、10秒ごとに出る", color: "#3a55c4" },
];
// 決勝だけで変わる戦場の呼び名。壁と出発位置は engine.js の ARENAS
export const FIELDS = {
  cross: { name: "夜のスタジアム", note: "四方に分かれて始まる" },
  duel: { name: "氷の港", note: "左右に分かれ、2機ずつ向かい合って始まる" },
  core: { name: "溶鉱炉", note: "4機が、中央のすぐ近くから始まる" },
};
// 一人で遊ぶ時の勝ち抜き。1位になると次の戦場へ進み、4つとも勝つと制覇。null は、いつもの床（大会の予選と同じ）
export const CLIMB = [null, "cross", "duel", "core"], climbName = (i) => FIELDS[CLIMB[i]]?.name ?? "鉄板の訓練場";
// 決勝と、勝ち抜きの2つ目からのルール。中身は engine.js の「最終対決」
export const LAST_NOTE = "円が縮んだ後、残り2機で最終対決。どちらもHPが20回復し（最大100）、電力は満タン、使い切ったミサイルは1発戻る。攻撃が1.5倍で、熱がたまると大技。残り2機からは、「敵を探す」で見えない相手の方へ向かう";
export const giftOf = (id) => GIFTS.find((g) => g.id === id) ?? null;
export const CHEERS = ["いけー！", "ナイス！", "負けるな！"];
export const ROARS = ["いくぞー！", "まだまだ！", "見てろよ！"]; // 戦っている人の掛け声
export const cheerId = (no) => `cheer-${no}`; // 観客席に出す声援のボタンの名前。会場の画面は、これで、どの戦いへの声援かを見分ける
export const TEAM = ["#c9360f", "#4460d8", "#946200", "#2b7a50"]; // 出場順の色（util.js の COLORS）を、白い文字が読める濃さにした物
export const showDefaults = () => Object.fromEntries(SHOWS.map((s) => [s.id, s.on]));
