// みんなで見る画面（プロジェクターが中心）。司会者の画面は、同じ内容に進行のボタンが付く。
import { createArena, robot } from "./arena.js";
import { BASE } from "./base.js";
import { championView, countdown, groupsView, howto, lineup, resultTable, tableView, who } from "./parts.js";
import { qrCanvas } from "./qr.js";
import { soundButton } from "./sound.js";
import { createVoice } from "./voice.js";
import { button, h, joinRoom, pageUrl, toast } from "./util.js";

export const lost = (why, hint = "もらったURLを最後まで開いているか確かめてください。") => h("main", { class: "lost" }, h("h1", {}, why), h("p", {}, hint), h("a", { class: "btn go", href: `${BASE}/` }, "ゲームの入口へ"));

export function enterStage(root, room, token) {
  document.body.classList.add("stagepage");
  let key = "", update = null, arena = null; const voice = createVoice({ room, token, audience: location.pathname.startsWith(`${BASE}/watch/`) });
  const api = joinRoom(room, token, (v) => {
    const k = `${v.phase}|${v.step}`; if (k === key) return update?.(v);
    if (!(key.startsWith("battle|") && v.phase === "result")) voice.hush(); // 前の場面の実況を止める。決着の声だけは、結果の画面でも読み終える
    key = k; arena?.stop(); arena = null; const main = h("main", { class: `hall ${v.phase}` });
    root.replaceChildren(main, h("footer", { class: "desk" }, h("span", { class: "pos" }, v.cup ? (["draw", "vote", "champion"].includes(v.phase) ? "" : `全${v.cup.matchTotal}戦の ${v.cup.matchNo}戦目`) : ""), h("div", { class: "row" }, v.role === "host" ? controls(v) : null), voice.el, soundButton()));
    update = screens[v.phase](main, v) ?? null; update?.(v);
  }, (why, hint) => { arena?.stop(); voice.hush(); root.replaceChildren(lost(why, hint)); }, ({ lines, cut }) => voice.play(lines, { cut }));

  function controls(v) {
    const run = (label, action, cls = "go", body) => button(label, cls, () => api.run(action, body));
    const sure = (label, text, action) => button(label, "ghost", async () => { if (confirm(text)) await api.run(action); });
    const watch = button("観戦用のURLをコピー", "ghost", async () => { await navigator.clipboard.writeText(location.origin + pageUrl("watch", room, v.watchToken)); toast("コピーしました。プロジェクターの画面で開いてください"); });
    const next = { group: v.cup?.table?.group === 4 ? "準決勝の進出者を見る" : "次の組へ", qualified: "準決勝の前の作戦修正へ", finalists: "決勝の前の作戦修正へ", final: "人気賞の投票へ" };
    return {
      lobby: () => [watch, v.mode === "cup" ? run("受付を締め切って組み分け", "start") : run("対戦を始める", "start")],
      draw: () => [watch, run("最初の戦いへ", "next")], ready: () => [watch, run("戦闘開始", "start", "go big")],
      battle: () => [sure("結果へ進む", "再生を終わらせて、結果を表示します。", "skip")],
      result: () => (v.cup ? [sure("無効にして再試合", "この戦いを無効にして、同じスタート位置・同じ作戦でもう一度戦います。", "redo"), run(v.match.stage === "決勝" && v.match.id.endsWith("-2") ? "決勝の合計を見る" : v.match.id.endsWith("-0") && v.match.stage !== "準決勝" || v.match.stage === "決勝" ? "作戦の修正（60秒）へ" : "次へ", "next")] : [run("作戦を直す", "again", "", { edit: true }), run("もう一度戦う", "again")]),
      edit: () => [sure("修正を締め切る", "残り時間を待たずに、作戦の修正を終わらせます。", "next")],
      table: () => [run(next[v.cup.table.kind], "next")], vote: () => [run("投票を締め切って表彰へ", "next")], champion: () => [h("a", { class: "btn", href: `${BASE}/` }, "ゲームの入口へ")],
    }[v.phase]();
  }

  const screens = {
    lobby(main, v) {
      const people = h("ul", { class: "people" }), n = h("b", {}), url = location.origin + pageUrl("join", room, v.joinToken);
      main.append(h("div", { class: "gate" }, h("div", {}, h("h1", { class: "logo" }, "AGENT CYPHER"), howto()), h("div", { class: "entrance" }, qrCanvas(url), h("p", {}, "スマホで読み取って参加"), h("p", { class: "seats" }, n, ` / ${v.capacity}人`), v.role === "host" && button("参加用のURLをコピー", "", async () => { await navigator.clipboard.writeText(url); toast("コピーしました"); }))), people);
      return (w) => { n.textContent = w.count; people.replaceChildren(...w.entrants.map((e) => h("li", { class: e.saved ? "ok" : "" }, robot(e.type), h("span", {}, e.name), h("small", {}, e.saved ? "保存済み" : "準備中"), w.role === "host" && h("button", { type: "button", class: "mini", "aria-label": `${e.name}の参加を取り消す`, onclick: () => { if (confirm(`${e.name} の参加を取り消しますか。`)) api.run("remove", { id: e.id }).catch((x) => toast(x.message)); } }, "×")))); };
    },
    draw(main, v) { main.append(h("h2", {}, "予選の組み分け"), groupsView(v), h("p", { class: "note" }, "各組2戦。1位の5人と、2位の上位3人が準決勝へ進みます。")); },
    ready(main, v) { main.append(h("h2", { class: "huge" }, v.match.label), lineup(v), v.cup.final.length ? h("p", { class: "note" }, `ここまでの順位点　${v.cup.final.map((r) => `${who(v, r.id).name} ${r.points}`).join("　")}`) : ""); },
    battle(main, v) {
      const get = async (n = 0) => { try { return await api.record(v.match.no); } catch (e) { if (n > 4) throw e; await new Promise((r) => setTimeout(r, 700)); return get(n + 1); } };
      get().then((rec) => { if (key !== `${v.phase}|${v.step}`) return; arena = createArena({ rec, roster: v.match.players.map((id) => who(v, id)), stage: true, title: v.match.label, elapsed: () => api.now() - v.match.startsAt }); main.replaceChildren(arena.root); }).catch((e) => main.replaceChildren(h("p", { class: "waiting" }, e.message)));
    },
    result(main, v) { const box = h("div", {}); main.append(h("h2", {}, `${v.match.label} の結果`), box); return (n) => box.replaceChildren(resultTable(n, n.role === "host" && n.cup ? (id, dq) => { if (confirm(dq ? "反則にしますか。この機体は0点になり、ほかの機体の順位が繰り上がります。" : "反則を取り消しますか。順位と点は元に戻ります。")) api.run("dq", { id, dq }).catch((e) => toast(e.message)); } : null)); },
    edit(main, v) { main.append(h("h2", {}, "作戦の修正タイム"), h("div", { class: "hugetimer" }, countdown(v.edit.until, api.now), h("span", {}, "秒")), lineup(v, v.edit.who), h("p", { class: "note" }, "スマホの画面で、作戦の文だけを直せます。保存しなければ、前の作戦のまま出場します。")); },
    table(main, v) { main.append(...tableView(v)); },
    vote(main, v) { const n = h("b", {}); main.append(h("h2", {}, "人気賞に投票してください"), h("p", { class: "note" }, "スマホの画面で、一番おもしろかった機体を1つ選べます。"), h("div", { class: "hugetimer" }, n, h("span", {}, "票")), h("div", { class: "everyone" }, v.entrants.map((e) => h("div", {}, robot(e.type), h("b", {}, e.name))))); return (w) => { n.textContent = w.cup.voted; }; },
    champion(main, v) { main.append(championView(v)); },
  };
}
