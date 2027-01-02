// みんなで見る画面（プロジェクターが中心）。司会者の画面は、同じ内容に進行のボタンが付く。
import { crowdBoard } from "/crowd.js";
import { createArena, prepare, robot } from "./arena.js";
import { BASE } from "./base.js";
import { LETTER, championView, contenders, countdown, feat, fieldCard, foulBox, groupsView, crowdNews, guessCount, guessRace, hallResult, howto, lineup, nominees, tableView, tint, who } from "./parts.js";
import { cupShape } from "./presets.js";
import { qrCanvas } from "./qr.js";
import { GIFTS, SHOWS, cheerId, giftOf } from "./shows.js";
import { silent, soundPanel } from "./sound.js";
import { button, calm, h, joinRoom, pageUrl, toast } from "./util.js";

export const lost = (why, hint = "もらったURLを最後まで開いているか確かめてください。") => h("main", { class: "lost" }, h("h1", {}, why), h("p", {}, hint), h("a", { class: "btn go", href: `${BASE}/` }, "ゲームの入口へ"));

function wipe() { if (calm()) return; const el = h("div", { class: "wipe", "aria-hidden": "true" }, h("i"), h("i"), h("i"), h("i")); document.body.append(el); setTimeout(() => el.remove(), 900); }
const spare = (v, players) => v.entrants.some((e) => !e.bot && !players.includes(e.id)); // 出番でない人が、1人でもいるか
// 司会者に、いま何をする時かを伝える
const NOW = { battle: "対戦中。終わると、結果の画面に自動で変わります", gift: "観客が投票中。時間が来ると、自動で始まります", edit: "修正中。時間が来ると、自動で進みます", vote: "投票中。集まったら、右のボタンで表彰へ" };

export function enterStage(root, room, token) {
  document.body.classList.add("stagepage");
  const audience = location.pathname.startsWith(`${BASE}/watch/`), sounds = soundPanel({ room, token, loud: audience }), { voice } = sounds;
  let key = "", update = null, arena = null, board = null, early = null; // early は、戦闘の記録を読み込んでいる間に届いた、作戦の文
  // 実況の字幕。会場がうるさい時や、声を切っている時も、何が起きたかを文で読める。観戦の画面だけに出す
  const caption = audience && h("p", { class: "caption" }); let hush = 0;
  const captions = (lines) => { if (!caption) return; caption.textContent = lines.map((l) => l.text).join(" "); clearTimeout(hush); hush = setTimeout(() => { caption.textContent = ""; }, 1500 + [...caption.textContent].length * 130); };
  // ブラウザは、画面が一度押されるまで音を出させない。押し忘れて会場が無音のまま進まないよう、観戦画面では大きく出す
  if (audience && silent()) { const ask = h("button", { type: "button", class: "asksound" }, h("b", {}, "押すと、音と実況が始まります"), h("small", {}, "会場に映す画面で、始める前に1回だけ")); document.body.append(ask); addEventListener("click", () => ask.remove(), { once: true }); }
  // 場面の変わり目は、4色の帯を1回だけ通す。画面を覆った時に、下の場面を入れ替える（先に入れ替えると、次の場面が見えた後で帯が通ってしまう）
  // bout は、いま映している戦闘の番号と出場者。通信が切れて戻ると、次に届く様子（v）は別の戦いのことがあるので、声援は必ずこちらで数える
  let bout = null, loudest = null; // loudest は、前に映した戦いで、声援を一番集めた機体
  let turning = 0, next = null, held = []; // held は、その戦闘の画面ができる前に届いた声援
  const cheerOn = ({ option, n, word }) => arena.cheer(bout.players.indexOf(option), n, word);
  const turn = (v) => {
    if (turning) { if (v.step !== next.step || v.phase !== next.phase) { voice.hush(); if (caption) caption.textContent = ""; } next = v; return; } // 覆う間に、さらに次の場面へ進んだ時は、飛ばした場面の実況を残さない
    if (`${v.phase}|${v.step}` === key) return draw(v);
    if (!(key.startsWith("battle|") && v.phase === "result")) voice.hush(); // 前の場面の実況を止める。決着の声だけは、結果の画面でも読み終える
    if (!key || calm()) return draw(v);
    next = v; wipe(); root.inert = true; // 覆うまでの間に、前の場面のボタンを二度押しできないようにする
    turning = setTimeout(() => { turning = 0; root.inert = false; draw(next); }, 485); // 485 は、style.css の wipe で4本とも画面を覆っている時刻
  };
  const draw = (v) => {
    sounds.scene(v); document.body.dataset.phase = v.phase;
    if (v.crowd?.key && !board) { board = crowdBoard({ game: "agent-cypher", room, key: v.crowd.key, oncheer: (c) => { const id = board.view()?.cheer?.id; if (arena && id === cheerId(bout.no)) cheerOn(c); else held.push({ id, c }); } }); document.querySelector(".desk .audience")?.append(board.seats); } // 観客席の鍵は、受付を締め切った後に届く
    const k = `${v.phase}|${v.step}`; if (k === key) return update?.(v);
    key = k; if (arena) { const all = arena.voices(), n = Math.max(...all); loudest = n ? { no: bout.no, ids: bout.players.filter((_, i) => all[i] === n), n } : null; } // 声援は、この画面に届いた分を数えている
    arena?.stop(); arena = null; const main = h("main", { class: `hall ${v.phase}` }), rule = v.phase === "battle" && giftOf(v.match.gift);
    root.replaceChildren(main, h("footer", { class: "desk" }, h("span", { class: "pos" }, v.cup ? (["lobby", "draw", "vote", "champion"].includes(v.phase) ? "" : [`全${v.cup.matchTotal}戦の ${v.cup.matchNo}戦目`, h("i", { class: "pips", "aria-hidden": "true" }, Array.from({ length: v.cup.matchTotal }, (_, i) => h("i", { class: i + 1 < v.cup.matchNo ? "done" : i + 1 === v.cup.matchNo ? "now" : "" })))]) : "", v.role === "host" && NOW[v.phase] && h("small", {}, NOW[v.phase])), rule && h("b", { class: "rule" }, `${rule.icon} ${rule.name}`), caption, h("div", { class: "audience" }, board?.seats), h("div", { class: "row" }, v.role === "host" ? controls(v) : null), sounds.el));
    update = screens[v.phase](main, v) ?? null; update?.(v); snug.disconnect(); if (audience && v.phase !== "battle") { snug.observe(main); for (const x of main.children) snug.observe(x); more.observe(main, { childList: true, subtree: true }); } else more.disconnect(); fit();
  };
  // 会場に映す画面はスクロールできない。中身が下の帯まで届く時は、全体を縮めて1画面に入れる
  const fit = () => {
    const main = root.querySelector("main.hall:not(.battle)"), desk = root.querySelector(".desk"); if (!audience || !main || !desk) return; main.style.zoom = ""; if (innerWidth < 900) return; const room = innerHeight - desk.offsetHeight;
    for (let k = 0, z = 1; k < 4; k++) { const over = main.getBoundingClientRect().height / room; if (over <= 1.003 || z <= 0.55) break; z = Math.max(0.55, (z / over) * 0.99); main.style.zoom = z; }
  };
  let queued = 0; const soon = () => { queued ||= requestAnimationFrame(() => { queued = 0; fit(); snug.takeRecords?.(); }); }, snug = new ResizeObserver(soon), more = new MutationObserver(soon); addEventListener("resize", soon);
  const api = joinRoom(room, token, turn, (why, hint) => { clearTimeout(turning); turning = 0; root.inert = false; key = ""; arena?.stop(); board?.close(); sounds.end(); root.replaceChildren(lost(why, hint)); }, ({ lines, cut }) => { voice.play(lines, { cut }); captions(lines); }, (w) => { if (arena && !turning) arena.speak(w, api.now() - w.at); else early = { key: `${api.view.phase}|${api.view.step}`, w }; });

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
      gift: () => [v.gift.picked ? run("戦闘を始める", "skip") : sure("投票を締め切る", "残り時間を待たずに、投票を締め切ります。", "skip")],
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
      const late = h("div", { class: "late" }), n = v.cup.groups.length; setTimeout(() => main.append(late)); const door = () => { if (board && !late.firstChild) late.append(h("p", {}, "受付の後に来た人は、ここから応援できます"), board.join); };
      if (n === 1) { main.append(h("h2", {}, "決勝に出る4機"), lineup(v, v.cup.groups[0]), h("p", { class: "note" }, "全3戦。順位点の合計が一番高い機体が優勝です。1戦ごとに、作戦を直せます。")); return door; }
      main.append(h("h2", {}, "予選の組み分け"), groupsView(v), h("p", { class: "note" }, n === 2 ? "各組2戦。それぞれの上位2人が決勝へ進みます。" : "各組2戦。1位の5人と、2位の上位3人が準決勝へ進みます。"));
      return door;
    },
    gift(main, v) {
      const cards = GIFTS.map((g) => h("div", { class: "offer", "data-id": g.id, vars: { c: g.color } }, h("i", {}, g.icon), h("b", {}, g.name), h("small", {}, g.note), h("em", {}))), head = h("h2", { class: "huge" }), clock = h("div", { class: "hugetimer" }), box = h("div", { class: "ballots" });
      main.append(head, h("div", { class: "offers" }, cards), clock, box); let open = null;
      return (n) => { const { picked, until, votes } = n.gift; if (board && !box.firstChild) box.append(board.el); if (open === !picked) return; open = !picked;
        box.hidden = !!picked; if (picked && n.role === "host") document.querySelector(".desk .row")?.replaceChildren(...controls(n)); for (const c of cards) c.lastChild.textContent = picked ? `${votes?.[c.dataset.id] ?? 0}票` : ""; /* 数えた票だけを出す */
 const most = Math.max(0, ...Object.values(votes ?? {})), even = Object.values(votes ?? {}).filter((x) => x === most).length > 1;
        head.textContent = picked ? (even ? "同じ票数なので、抽選で決まりました" : "差し入れが決まりました") : "観客の差し入れ。スマホで選んでください"; clock.replaceChildren(...(picked ? [] : [countdown(until, api.now), h("span", {}, "秒")])); for (const c of cards) c.className = `offer${picked ? (c.dataset.id === picked ? " picked" : " passed") : ""}`; };
    },
    ready(main, v) { const crowd = h("div", {}), can = contenders(v); prepare(v.match.players.map((id) => who(v, id)), v.match.arena); main.append(h("div", { class: "headrow" }, h("h2", { class: "huge" }, v.match.label), fieldCard(v.match.arena, v.match.slots)), lineup(v), crowd, can.length ? h("p", { class: "chance" }, can.length > 1 ? `優勝の可能性があるのは　${can.map((id) => who(v, id).name).join("・")}` : `優勝は${who(v, can[0]).name}でほぼ決まり。残りの順位をかけた最後の1戦`) : "",v.cup.final.length ? h("p", { class: "note" }, `ここまでの順位点　${v.cup.final.map((r) => `${who(v, r.id).name} ${r.points}`).join("　")}`) : spare(v, v.match.players) ? h("p", { class: "note" }, "出番でない人は、スマホで勝者を予想できます。") : ""); return (n) => crowd.replaceChildren(guessCount(n)); },
    battle(main, v) {
      main.append(h("div", { class: "waitroom" }, h("h2", { class: "huge" }, v.match.label), lineup(v))); // 記録を読み込むまでの間も、出場する機体を見せる
      const get = async (n = 0) => { try { return await api.record(v.match.no); } catch (e) { if (n > 4 || key !== `${v.phase}|${v.step}`) throw e; await new Promise((r) => setTimeout(r, 700)); return get(n + 1); } };
      const drawn = Promise.race([prepare(v.match.players.map((id) => who(v, id)), v.match.arena), new Promise((done) => setTimeout(done, 2500))]); // 絵がそろってから始める。遅い時は待ちすぎない
      get().then(async (rec) => { await drawn; if (key !== `${v.phase}|${v.step}`) return; bout = { no: v.match.no, players: v.match.players }; arena = createArena({ rec, roster: v.match.players.map((id) => who(v, id)), stage: true, final: v.match.stage === "決勝", title: v.match.label, elapsed: () => api.now() - v.match.startsAt }); main.replaceChildren(arena.root); if (early?.key === key) arena.speak(early.w, api.now() - early.w.at); early = null; for (const { id, c } of held.splice(0)) if (id === cheerId(bout.no)) cheerOn(c); count(api.view); }).catch((e) => main.replaceChildren(h("p", { class: "waiting" }, e.message)));
      // 掛け声と、最終対決の予想の割れ方。記録を読み込む間に届いた様子（api.view）は別の戦いのことがあるので、同じ戦いの分だけを映す
      const count = (n) => { if (!arena || n.phase !== "battle" || n.match.no !== v.match.no) return; arena.roars(n.match.roars?.list ?? []); if (arena.duel) arena.votes(n.match.duel?.count ?? null, !!n.cup && n.entrants.some((e) => !e.bot && !arena.duel.includes(n.match.players.indexOf(e.id)))); }; return count;
    },
    result(main, v) {
      const box = h("div", {}), foul = h("div", {}); main.append(h("h2", {}, `${v.match.label} の結果`), box, foul); let open = false;
      const onDq = (id, dq) => { if (confirm(dq ? "反則にしますか。この機体は0点になり、ほかの機体の順位が繰り上がります。" : "反則を取り消しますか。順位と点は元に戻ります。")) api.run("dq", { id, dq }).catch((e) => toast(e.message)); };
      const redo = () => { if (confirm("この戦いを無効にして、同じスタート位置・同じ作戦でもう一度戦います。戦う前の紹介の画面に戻ります。")) api.run("redo").catch((e) => toast(e.message)); };
      return (n) => { box.replaceChildren(hallResult(n), crowdNews(n, loudest?.no === n.match.no ? loudest : null)); if (n.role !== "host" || !n.cup) return; open = foul.firstChild?.open ?? open; const d = foulBox(n, onDq); d.open = open; d.append(h("button", { type: "button", class: "mini", onclick: redo }, "この戦いを無効にして再試合")); foul.replaceChildren(d); };
    },
    edit(main, v) { const crowd = h("div", {}); main.append(h("h2", {}, "作戦の修正タイム"), h("div", { class: "headrow" }, h("div", { class: "hugetimer" }, countdown(v.edit.until, api.now), h("span", {}, "秒")), fieldCard(v.edit.arena, null, "次の戦いは")), lineup(v, v.edit.who), crowd, h("p", { class: "note" }, "出場する人は、スマホの画面で作戦の文だけを直せます。保存しなければ、前の作戦のまま出場します。", v.cup.guess && spare(v, v.edit.who) ? "ほかの人は、スマホで次の勝者を予想できます。" : "")); return (n) => crowd.replaceChildren(guessCount(n)); },
    table(main, v) { main.append(...tableView(v), guessRace(v)); },
    vote(main, v) { const n = h("b", {}); main.append(h("h2", {}, "人気賞に投票してください"), h("p", { class: "note" }, "スマホの画面で、一番おもしろかった機体を1つ選べます。優勝の発表は、このあとです。", v.cup.qual.some((rows) => rows.length) ? "成績は、決勝より前の分です。" : ""), h("div", { class: "hugetimer" }, n, h("span", {}, `票 / ${v.count}人`)), h("div", { class: "everyone" }, nominees(v).map((e) => h("div", { vars: { c: tint(v, e.id) } }, robot(e.type, tint(v, e.id)), h("b", {}, e.name), h("small", {}, feat(v, e.id)))))); return (w) => { n.textContent = w.cup.voted; }; },
    champion(main, v) { const c = championView(v, api.now); main.append(c.el); return c.update; },
  };
}
