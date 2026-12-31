// 参加者の画面（スマホが中心）。
import { createArena, createReplay, robot } from "./arena.js";
import { closePractice, createEditor, usedView } from "./editor.js";
import { advice, championView, countdown, feat, groupsView, guessBox, lineup, nominees, resultTable, tableView, who } from "./parts.js";
import { ruleText } from "./rules.js";
import { soundPanel } from "./sound.js";
import { howItWent, lastBlow } from "./story.js";
import { qrCanvas } from "./qr.js";
import { BASE } from "./base.js";
import { createVoice } from "./voice.js";
import { button, h, joinRoom, pageUrl, toast } from "./util.js";
import { lost } from "./stage.js";

export const roster = (v) => v.match.players.map((id) => who(v, id));

export function enterPlayer(root, room, token) {
  let fix = null; // 結果の画面から、直しに行く行の文
  let key = "", update = null, arena = null, voice = null, sounds = null;
  const api = joinRoom(room, token, (v) => {
    // 会場の大会では、参加者のスマホは最初は鳴らさない。1人や友達と遊ぶ部屋では、部屋を作った人の画面だけ最初から鳴らす
    if (!voice) { const loud = v.mode === "battle" && v.me.owner; voice = createVoice({ room, token, audience: loud }); sounds = soundPanel(loud); }
    sounds.scene(v);
    const k = `${v.phase}|${v.step}`; document.body.classList.toggle("cupday", v.mode === "cup");
    if (k === key) return update?.(v);
    if (!(key.startsWith("battle|") && v.phase === "result")) voice.hush();
    key = k; arena?.stop(); if (closePractice()) toast("本番の場面が変わったので、練習を終わりました"); arena = null; update = null;
    const head = h("header", { class: "bar" }, h("strong", {}, v.me.name), h("span", {}, v.mode === "cup" ? "大会" : "対戦"), h("div", { class: "audio" }, voice.el, sounds.el));
    const main = h("main", { class: "phone" }); root.replaceChildren(head, main); scrollTo(0, 0); update = screens[v.phase](main, v) ?? null; update?.(v);
  }, (why, hint) => { closePractice(); arena?.stop(); voice?.hush(); sounds?.end(); root.replaceChildren(lost(why, hint)); }, ({ lines, cut }) => voice?.play(lines, { cut }));

  const share = (v) => { const url = location.origin + pageUrl("join", room, v.joinToken); return h("details", { class: "share" }, h("summary", {}, "友達を呼ぶ（自分を入れて4人まで）"), qrCanvas(url), button("参加用のURLをコピー", "", async () => { await navigator.clipboard.writeText(url); toast("コピーしました"); }), h("small", {}, "空いた席には練習機が入ります。")); };
  const wait = (t) => h("p", { class: "waiting" }, t), sendGuess = (id) => api.post("guess", { id });

  const screens = {
    lobby(main, v) {
      const people = h("ul", { class: "people" }), go = h("div", { class: "dock" });
      const editor = createEditor({ api, me: v.me, locked: false, room, solo: v.me.owner }), cup = v.mode === "cup", total = h("summary", {});
      main.append(h("h2", {}, "作戦を教える"), cup ? h("p", { class: "note" }, "型と能力を決め、作戦を書いて保存します。全員がそろうと、司会者が受付を締め切り、組み分けへ進みます。") : people, editor, ...(cup ? [h("details", {}, total, people)] : [])); if (fix) { editor.point(fix); fix = null; }
      if (v.me.owner) { main.append(share(v), go); go.append(button("保存して対戦を始める", "go big", async () => { if (await editor.ready()) await api.run("start"); })); }
      return (n) => {
        people.replaceChildren(...n.entrants.map((e) => h("li", { class: e.id === n.me.id ? "mine" : "" }, robot(e.type), h("span", {}, e.name), h("small", {}, e.saved ? "保存済み" : "作戦を準備中"))));
        total.textContent = `いまの参加者 ${n.count}人`; if (!n.me.owner) go.remove();
      };
    },
    draw(main, v) { const g = v.cup.groups.findIndex((x) => x.includes(v.me.id)); main.append(h("h2", {}, `あなたは予選${"ABCDE"[g]}組`), lineup(v, v.cup.groups[g]), v.me.loadout ? "" : h("p", { class: "missed" }, "作戦が保存される前に受付が終わったので、標準機（能力はすべて20）で出場します。作戦の文は、修正の時間に書けます。"), wait("能力と型は、ここで決まりました。作戦の文だけは、決められた時間に直せます。"), h("details", {}, h("summary", {}, "全部の組を見る"), groupsView(v))); },
    ready(main, v) { const guess = h("div", {}), drawGuess = (n) => guess.replaceChildren(guessBox(n, sendGuess) ?? ""); const mine = v.match.players.includes(v.me.id); main.append(h("h2", {}, v.match.label), h("p", { class: `callout${mine ? " me" : ""}` }, mine ? "あなたの出番です！" : "この戦いは観戦です"), mine ? lineup(v) : guess, wait("司会者の合図で始まります。")); return drawGuess; },
    battle(main, v) {
      let gone = false; const me = v.match.players.indexOf(v.me.id), box = h("div", {}, wait("戦いの記録を読み込んでいます…")); main.classList.add("wide"); main.append(box);
      const get = async (n = 0) => { try { return await api.record(v.match.no); } catch (e) { if (n > 4) throw e; await new Promise((r) => setTimeout(r, 700)); return get(n + 1); } };
      get().then((rec) => { if (key !== `${v.phase}|${v.step}`) return; const crew = roster(v); if (me >= 0 && v.me.loadout) crew[me] = { ...crew[me], rules: v.me.loadout.rules.map(ruleText) }; arena = createArena({ rec, roster: crew, me, title: v.match.label, elapsed: () => api.now() - v.match.startsAt }); box.replaceChildren(arena.root); }).catch((e) => { if (!gone) box.replaceChildren(wait(e.message)); });
      if (me < 0) main.append(guessBox(v) ?? "");
      if (v.me.owner) main.append(h("div", { class: "row quit" }, button("結果へ進む", "ghost", () => { gone = true; return api.run("skip"); })));
    },
    result(main, v) {
      const title = h("h2"), guess = h("div", {}), story = h("div", { class: "story" }), me = v.match.players.indexOf(v.me.id); main.append(title, guess);
      // どう勝ったか・なぜ負けたか。記録が届かなくても、順位の表は出す
      if (v.me.used) { main.append(story); api.record(v.match.no).then((rec) => {
        const blow = lastBlow(rec, me), row = blow?.who === me ? v.me.used.rules[blow.row] : null; if (blow) story.before(createReplay({ rec, roster: roster(v), me, blow }));
        story.replaceChildren(...howItWent(rec, me, roster(v).map((r) => r.name), v.me.used.rules.map(ruleText)).map((x) => h("p", {}, x)));
        if (row && v.canRun) story.append(button(`${blow.row + 1}行目を直す`, "small", () => { fix = row.source; return api.run("again", { edit: true }); }));
      }).catch(() => story.remove()); } const list = h("div", {}), tip = h("p", { class: "tip" }); main.append(list);
      if (v.me.used) main.append(tip, usedView(v.me.used.rules, v.me.used.ticks));
      if (v.canRun) main.append(h("div", { class: "dock two fixed" }, button("作戦を直す", "", () => api.run("again", { edit: true })), button("もう一度戦う", "go", () => api.run("again")))); else main.append(wait(v.cup ? "司会者が次へ進めます。" : "部屋を作った人が「作戦を直す」を押すと、作戦を書き直せます。"));
      // 反則で順位が変わることがあるので、見出しも毎回作り直す
      return (n) => { const r = n.match.rows.find((x) => x.id === n.me.id); title.className = r?.rank === 1 && !r.dq ? "won" : ""; title.textContent = !r ? `${n.match.label} の結果` : r.dq ? "反則" : r.rank === 1 ? "勝った！" : `${r.rank}位`; list.replaceChildren(resultTable(n)); const hint = r?.dq ? "司会者が反則にしたので、この戦いは0点で、一番下の順位になりました。次の戦いには、いつも通り出られます。" : advice(r, n.me.used); tip.replaceChildren(h("b", {}, r?.dq ? "反則とは" : "次に試すなら"), hint ?? ""); tip.hidden = !hint; guess.replaceChildren(guessBox(n, sendGuess) ?? ""); };
    },
    edit(main, v) {
      const mine = v.edit.who.includes(v.me.id); main.append(h("div", { class: "editbar" }, h("span", {}, mine ? "作戦を直せます。残り" : "作戦の修正中。残り"), countdown(v.edit.until, api.now), h("span", {}, "秒"), mine && h("small", {}, "保存しなければ、前の作戦のまま出場します")));
      main.append(mine ? createEditor({ api, me: v.me, locked: true, room }) : h("p", { class: "note" }, "いまは、次の戦いに出る人が作戦を直しています。")); if (mine) return;
      const guess = h("div", {}); main.append(guess, v.cup.guess ? "" : lineup(v, v.edit.who)); return (n) => guess.replaceChildren(guessBox(n, sendGuess) ?? "");
    },
    table(main, v) { main.append(...tableView(v), wait("司会者が次へ進めます。")); },
    vote(main, v) {
      const list = h("div", { class: "votes" }); main.append(h("h2", {}, "人気賞に投票"), h("p", {}, "一番おもしろかった機体を1つ選んでください。終わるまで選び直せます。"), list);
      return (n) => list.replaceChildren(...nominees(n, n.me.id).map((e) => { const b = button("", "votebtn", () => api.post("vote", { id: e.id })); b.append(robot(e.type), h("span", {}, e.name, h("small", {}, feat(n, e.id)))); b.setAttribute("aria-pressed", String(n.me.vote === e.id)); return b; }));
    },
    champion(main, v) { main.append(championView(v, api.now), h("div", { class: "row" }, h("a", { class: "btn", href: `${BASE}/` }, "ゲームの入口へ"))); },
  };
}
