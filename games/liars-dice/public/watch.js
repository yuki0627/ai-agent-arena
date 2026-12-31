// 「いま1試合見る」。練習プログラムどうしの部屋を作り、試合を始めて、観戦画面へ移る。
// 名前とキャッチコピーは決まったものだけを使うので、読み上げの声は一度作れば使い回される。
import { api, h } from "./util.js";
import { BASE } from "./base.js";
import { PRESETS } from "./presets.js";

export async function watch(root, go = (url) => location.replace(url)) {
  root.replaceChildren(h("main", { class: "glass lost" }, h("h1", {}, "試合を用意しています…")));
  try {
    const first = Math.floor(Math.random() * PRESETS.length), side = (i) => { const p = PRESETS[i % PRESETS.length]; return { name: p.name, kind: "program", strategy: "", intro: p.catch }; };
    const { urls } = await api(`${BASE}/api/rooms`, { mode: "rounds", blue: side(first), red: side(first + 1) });
    const { pathname, hash } = new URL(urls.spectator, "https://arena.invalid"), room = pathname.split("/").at(-2);
    await api(`${BASE}/api/rooms/${room}/start?role=spectator`, {}, hash.slice(1));
    go(urls.spectator); // 履歴に残さないので、「戻る」で一覧へ戻れる
  } catch (err) {
    root.replaceChildren(h("main", { class: "glass lost" }, h("h1", {}, "試合を始められませんでした"), h("p", {}, err.message), h("a", { class: "btn gold", href: `${BASE}/` }, "最初の画面へ")));
  }
}
