// 編集中の設定。どの項目を自分が変えたかを覚え、変えた項目だけを送る。
// 触っていない項目はサーバーの値に合わせるので、別の画面での変更を古い値で上書きしない。画面の部品には触れない。
export function draft(initial) {
  const now = { ...initial }, dirty = new Set();
  let sent = [];
  return {
    now,
    edit(patch) { for (const [k, x] of Object.entries(patch)) { now[k] = x; dirty.add(k); } },
    // 送る分を取り出す。結果が分かるまで（settle まで）は、サーバーの古い値で戻さない
    take(skip = () => false) {
      const patch = Object.fromEntries([...dirty].filter((k) => !skip(k)).map((k) => [k, now[k]]));
      dirty.clear(); sent = Object.keys(patch); return patch;
    },
    settle(ok) { if (!ok) for (const k of sent) dirty.add(k); sent = []; },
    // skip(項目名) が true の項目（いま入力している欄など）には反映しない
    merge(latest, skip = () => false) { for (const k of Object.keys(now)) if (latest[k] !== undefined && !skip(k) && !dirty.has(k) && !sent.includes(k)) now[k] = latest[k]; },
  };
}
