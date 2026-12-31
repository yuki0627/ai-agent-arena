// 「いま1試合見る」。練習プログラムどうしの試合を始めてもらい、観戦画面へ移る。部屋を作って始めるのはサーバー（src/server.js の createDemo）。
import { api, h } from "./util.js";
import { BASE } from "./base.js";

export async function watch(root, go = (url) => location.replace(url)) {
  root.replaceChildren(h("main", { class: "glass lost" }, h("h1", {}, "試合を用意しています…")));
  try {
    go((await api(`${BASE}/api/watch`, {})).url); // 履歴に残さないので、「戻る」で一覧へ戻れる
  } catch (err) {
    root.replaceChildren(h("main", { class: "glass lost" }, h("h1", {}, "試合を始められませんでした"), h("p", {}, err.message), h("a", { class: "btn gold", href: `${BASE}/` }, "最初の画面へ")));
  }
}
