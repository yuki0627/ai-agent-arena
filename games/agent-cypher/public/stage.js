// みんなで見る画面（プロジェクターが中心）。司会者の画面は、同じ内容に進行のボタンが付く。
import { createArena, robot } from "./arena.js";
import { BASE } from "./base.js";
import { LETTER, championView, countdown, feat, foulBox, groupsView, guessCount, howto, lineup, nominees, resultTable, tableView, who } from "./parts.js";
import { cupShape } from "./presets.js";
import { qrCanvas } from "./qr.js";
import { SHOWS } from "./shows.js";
import { silent, soundPanel } from "./sound.js";
import { button, h, joinRoom, pageUrl, toast } from "./util.js";

export const lost = (why, hint = "もらったURLを最後まで開いているか確かめてください。") => h("main", { class: "lost" }, h("h1", {}, why), h("p", {}, hint), h("a", { class: "btn go", href: `${BASE}/` }, "ゲームの入口へ"));

// 司会者に、いま何をする時かを伝える
const NOW = { battle: "対戦中。終わると、結果の画面に自動で変わります", edit: "修正中。時間が来ると、自動で進みます", vote: "投票中。集まったら、右のボタンで表彰へ" };

export function enterStage(root, room, token) {
  document.body.classList.add("stagepage");
  const audience = location.pathname.startsWith(`${BASE}/watch/`), sounds = soundPanel({ room, token, loud: audience }), { voice } = sounds;
  let key = "", update = null, arena = null;
  // ブラウザは、画面が一度押されるまで音を出させない。押し忘れて会場が無音のまま進まないよう、観戦画面では大きく出す
  if (audience && silent()) { const ask = h("button", { type: "button", class: "asksound" }, h("b", {}, "押すと、音と実況が始まります"), h("small", {}, "会場に映す画面で、始める前に1回だけ")); document.body.append(ask); addEventListener("click", () => ask.remove(), { once: true }); }
  const api = joinRoom(room, token, (v) => {
    sounds.scene(v); document.body.dataset.phase = v.phase;
    const k = `${v.phase}|${v.step}`; if (k === key) return update?.(v);
    if (!(key.startsWith("battle|") && v.phase === "result")) voice.hush(); // 前の場面の実況を止める。決着の声だけは、結果の画面でも読み終える
    key = k; arena?.stop(); arena = null; const main = h("main", { class: `hall ${v.phase}` });
    root.replaceChildren(main, h("footer", { class: "desk" }, h("span", { class: "pos" }, v.cup ? (["lobby", "draw", "vote", "champion"].includes(v.phase) ? "" : `全${v.cup.matchTotal}戦の ${v.cup.matchNo}戦目`) : "", v.role === "host" && NOW[v.phase] && h("small", {}, NOW[v.phase])), h("div", { class: "row" }, v.role === "host" ? controls(v) : null), sounds.el));
    update = screens[v.phase](main, v) ?? null; update?.(v);
  }, (why, hint) => { key = ""; arena?.stop(); sounds.end(); root.replaceChildren(lost(why, hint)); }, ({ lines, cut }) => voice.play(lines, { cut }), (w) => arena?.speak(w));

  function controls(v) {
    const run = (label, action, cls = "go", body) => button(label, cls, () => api.run(action, body));
    const sure = (label, text, action) => button(label, "ghost", async () => { if (confirm(text)) await api.run(action); });
    const watch = button("観戦用のURLをコピー", "ghost", async () => { await navigator.clipboard.writeText(location.origin + pageUrl("watch", room, v.watchToken)); toast("コピーしました。プロジェクターの画面で開いてください"); });
    const next = { group: v.cup?.table?.group === v.cup?.groups.length - 1 ? (v.cup.groups.length > 2 ? "準決勝の進出者を見る" : "決勝の進出者を見る") : `${LETTER[(v.cup?.table?.group ?? 0) + 1]}組の戦いへ`, qualified: "準決勝の前の作戦修正へ", finalists: "決勝の前の作戦修正へ" };
    // 結果の次に何が出るか。押す前に、行き先が分かるようにする
    const after = () => { const { stage, id } = v.match, [, group, round] = id.split("-"); if (stage === "予選") return round === "0" ? "作戦の修正（60秒）へ" : `${LETTER[group]}組の合計を見る`; if (stage === "準決勝") return group === "0" ? "準決勝 B組の戦いへ" : "決勝の進出者を見る"; return round === "2" ? "人気賞の投票へ" : "作戦の修正（60秒）へ"; };
    const close = button("受付を締め切って組み分け", "go", async () => { const late = api.view.entrants.filter((e) => !e.saved); if (!late.length || confirm(`作戦をまだ保存していない人が${late.length}人います（${late.slice(0, 5).map((e) => e.name).join("、")}${late.length > 5 ? " ほか" : ""}）。このまま締め切ると、標準機で出場します。締め切りますか。`)) await api.run("start"); });
    return {
      lobby: () => [watch, v.mode === "cup" ? close : run("対戦を始める", "start")],
      draw: () => [watch, run("最初の戦いへ", "next")], ready: () => [watch, run("戦闘開始", "start", "go big")],
      battle: () => [sure("結果へ進む", "再生を終わらせて、結果を表示します。", "skip")],
      result: () => (v.cup ? [run(after(), "next")] : [run("作戦を直す", "again", "", { edit: true }), run("もう一度戦う", "again")]),
      edit: () => [sure("修正を締め切る", "残り時間を待たずに、作戦の修正を終わらせます。", "next")],
      table: () => [run(next[v.cup.table.kind], "next")], vote: () => [run("投票を締め切って表彰へ", "next")], champion: () => [h("a", { class: "btn", href: `${BASE}/` }, "ゲームの入口へ")],
    }[v.phase]();
  }

  const screens = {
    lobby(main, v) {
      const people = h("ul", { class: "people" }), n = h("b", {}), shape = h("p", { class: "note" }), url = location.origin + pageUrl("join", room, v.joinToken);
      main.append(h("div", { class: "gate" }, h("div", {}, h("h1", { class: "logo" }, "AGENT CYPHER"), howto()), h("div", { class: "entrance" }, qrCanvas(url), h("p", {}, "スマホで読み取って参加"), h("p", { class: "seats" }, n, ` / ${v.capacity}人`), v.mode === "cup" && shape, v.role === "host" && button("参加用のURLをコピー", "", async () => { await navigator.clipboard.writeText(url); toast("コピーしました"); }))), people);
      // 演出の入り切り。開かなくても、最初の設定のまま始められる
      const boxes = {}; if (v.role === "host" && v.show) main.append(h("details", { class: "shows" }, h("summary", {}, "会場の演出を選ぶ"), h("div", {}, SHOWS.map((s) => h("label", {}, boxes[s.id] = h("input", { type: "checkbox", onchange: (e) => api.run("show", { id: s.id, on: e.target.checked }).catch((x) => { e.target.checked = api.view.show[s.id]; toast(x.message); }) }), h("span", {}, h("b", {}, s.name), h("small", {}, s.note)))))));
      return (w) => { for (const [id, box] of Object.entries(boxes)) box.checked = w.show[id]; n.textContent = w.count; shape.textContent = cupShape(w.count); people.replaceChildren(...w.entrants.map((e) => h("li", { class: e.saved ? "ok" : "" }, robot(e.type), h("span", {}, e.name), h("small", {}, e.saved ? "保存済み" : "準備中"), w.role === "host" && h("button", { type: "button", class: "mini", "aria-label": `${e.name}の参加を取り消す`, onclick: () => { if (confirm(`${e.name} の参加を取り消しますか。`)) api.run("remove", { id: e.id }).catch((x) => toast(x.message)); } }, "×")))); };
    },
    draw(main, v) {
      const n = v.cup.groups.length; if (n === 1) return void main.append(h("h2", {}, "決勝に出る4機"), lineup(v, v.cup.groups[0]), h("p", { class: "note" }, "全3戦。順位点の合計が一番高い機体が優勝です。1戦ごとに、作戦を直せます。"));
      main.append(h("h2", {}, "予選の組み分け"), groupsView(v), h("p", { class: "note" }, n === 2 ? "各組2戦。それぞれの上位2人が決勝へ進みます。" : "各組2戦。1位の5人と、2位の上位3人が準決勝へ進みます。"));
    },
    ready(main, v) { const crowd = h("div", {}); main.append(h("h2", { class: "huge" }, v.match.label), lineup(v), crowd, v.cup.final.length ? h("p", { class: "note" }, `ここまでの順位点　${v.cup.final.map((r) => `${who(v, r.id).name} ${r.points}`).join("　")}`) : h("p", { class: "note" }, "出番でない人は、スマホで勝者を予想できます。")); return (n) => crowd.replaceChildren(guessCount(n)); },
    battle(main, v) {
      const get = async (n = 0) => { try { return await api.record(v.match.no); } catch (e) { if (n > 4 || key !== `${v.phase}|${v.step}`) throw e; await new Promise((r) => setTimeout(r, 700)); return get(n + 1); } };
      get().then((rec) => { if (key !== `${v.phase}|${v.step}`) return; arena = createArena({ rec, roster: v.match.players.map((id) => who(v, id)), stage: true, title: v.match.label, elapsed: () => api.now() - v.match.startsAt }); main.replaceChildren(arena.root); }).catch((e) => main.replaceChildren(h("p", { class: "waiting" }, e.message)));
    },
    result(main, v) {
      const box = h("div", {}), foul = h("div", {}); main.append(h("h2", {}, `${v.match.label} の結果`), box, foul); let open = false;
      const onDq = (id, dq) => { if (confirm(dq ? "反則にしますか。この機体は0点になり、ほかの機体の順位が繰り上がります。" : "反則を取り消しますか。順位と点は元に戻ります。")) api.run("dq", { id, dq }).catch((e) => toast(e.message)); };
      const redo = () => { if (confirm("この戦いを無効にして、同じスタート位置・同じ作戦でもう一度戦います。戦う前の紹介の画面に戻ります。")) api.run("redo").catch((e) => toast(e.message)); };
      return (n) => { box.replaceChildren(resultTable(n)); if (n.role !== "host" || !n.cup) return; open = foul.firstChild?.open ?? open; const d = foulBox(n, onDq); d.open = open; d.append(h("button", { type: "button", class: "mini", onclick: redo }, "この戦いを無効にして再試合")); foul.replaceChildren(d); };
    },
    edit(main, v) { const crowd = h("div", {}); main.append(h("h2", {}, "作戦の修正タイム"), h("div", { class: "hugetimer" }, countdown(v.edit.until, api.now), h("span", {}, "秒")), lineup(v, v.edit.who), crowd, h("p", { class: "note" }, "出場する人は、スマホの画面で作戦の文だけを直せます。保存しなければ、前の作戦のまま出場します。", v.cup.guess ? "ほかの人は、スマホで次の勝者を予想できます。" : "")); return (n) => crowd.replaceChildren(guessCount(n)); },
    table(main, v) { main.append(...tableView(v)); },
    vote(main, v) { const n = h("b", {}); main.append(h("h2", {}, "人気賞に投票してください"), h("p", { class: "note" }, "スマホの画面で、一番おもしろかった機体を1つ選べます。優勝の発表は、このあとです。"), h("div", { class: "hugetimer" }, n, h("span", {}, "票")), h("div", { class: "everyone" }, nominees(v).map((e) => h("div", {}, robot(e.type), h("b", {}, e.name), h("small", {}, feat(v, e.id)))))); return (w) => { n.textContent = w.cup.voted; }; },
    champion(main, v) { const c = championView(v, api.now); main.append(c.el); return c.update; },
  };
}
