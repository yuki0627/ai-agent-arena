// 参加者の画面（スマホが中心）。
import { crowdPhone } from "/crowd.js";
import { createArena, createReplay, robot } from "./arena.js";
import { closePractice, createEditor, usedView } from "./editor.js";
import { advice, callBox, callNews, championView, climbView, countdown, feat, fieldCard, groupsView, guessBox, lineup, nominees, resultTable, tableView, tint, who } from "./parts.js";
import { ruleText } from "./rules.js";
import { CLIMB, ROARS, climbName, giftOf } from "./shows.js";
import { INTRO_MS, callTime, fightMs, lastDuel, msAt } from "./timeline.js";
import { soundPanel } from "./sound.js";
import { howItWent, lastBlow } from "./story.js";
import { qrCanvas } from "./qr.js";
import { BASE } from "./base.js";
import { button, h, joinRoom, pageUrl, toast } from "./util.js";
import { lost } from "./stage.js";

export const roster = (v) => v.match.players.map((id) => who(v, id));

export function enterPlayer(root, room, token) {
  let coach = null; // 前の戦いの「次に試すなら」。直す画面でも読めるように覚えておく
  let fix = null; // 結果の画面から、直しに行く行の文
  let seat = null; // 観客席（投票と声援）。鍵は、出番でない間と、脱落した後にだけ届く
  const sit = (box, v) => { if (!v.crowd?.key || seat) return; const el = h("div", {}); box.append(el); seat = crowdPhone({ root: el, game: "agent-cypher", room, key: v.crowd.key, title: false }); }, stand = () => { seat?.close(); seat = null; };
  let early = null; // 戦いの記録を読み込んでいる間に届いた、作戦の文
  let later = 0, key = "", update = null, arena = null, voice = null, sounds = null;
  const api = joinRoom(room, token, (v) => {
    // 会場の大会では、参加者のスマホは最初は鳴らさない。1人や友達と遊ぶ部屋では、部屋を作った人の画面だけ最初から鳴らす
    if (!voice) { const loud = v.mode === "battle" && v.me.owner; sounds = soundPanel({ room, token, loud }); voice = sounds.voice; }
    sounds.scene(v);
    const k = `${v.phase}|${v.step}`; document.body.classList.toggle("cupday", v.mode === "cup");
    if (k === key) return update?.(v);
    if (!(key.startsWith("battle|") && v.phase === "result")) voice.hush();
    key = k; clearTimeout(later); arena?.stop(); stand(); if (closePractice()) toast("本番の場面が変わったので、練習を終わりました"); arena = null; update = null;
    const head = h("header", { class: "bar" }, h("strong", {}, v.me.name), h("span", {}, v.mode === "cup" ? "大会" : "対戦"), h("div", { class: "audio" }, sounds.el));
    const main = h("main", { class: "phone" }); root.replaceChildren(head, main); scrollTo(0, 0); update = screens[v.phase](main, v) ?? null; update?.(v);
  }, (why, hint) => { key = ""; clearTimeout(later); closePractice(); arena?.stop(); stand(); sounds?.end(); root.replaceChildren(lost(why, hint)); }, ({ lines, cut }) => voice?.play(lines, { cut }), (w) => { if (arena) arena.speak(w, api.now() - w.at); else early = { key, w }; });

  const share = (v) => { const url = location.origin + pageUrl("join", room, v.joinToken); return h("details", { class: "share" }, h("summary", {}, "友達を呼ぶ（自分を入れて4人まで）"), qrCanvas(url), button("参加用のURLをコピー", "", async () => { await navigator.clipboard.writeText(url); toast("コピーしました"); }), h("small", {}, "空いた席には練習機が入ります。")); };
  const wait = (t) => h("p", { class: "waiting" }, t), sendGuess = (id) => api.post("guess", { id });

  const screens = {
    lobby(main, v) {
      const people = h("ul", { class: "people" }), climb = h("div", { class: "climbing" }); // 勝ち抜きは、友達が入ると消え、一人に戻ると出る
      const editor = createEditor({ api, me: v.me, locked: false, room, start: v.me.owner ? () => api.run("start") : null, field: () => CLIMB[api.view.climb?.at] ?? null }), cup = v.mode === "cup", total = h("summary", {});
      main.append(h("h2", {}, "作戦を教える"), climb, coach ? h("p", { class: "tip" }, h("b", {}, "前の戦いから。次に試すなら"), coach) : "", cup ? h("p", { class: "note" }, "型と能力を決め、作戦を書いて保存します。全員がそろうと、司会者が受付を締め切り、組み分けへ進みます。") : people, ...(v.me.owner ? [share(v)] : []), editor, ...(cup ? [h("details", {}, total, people)] : [])); if (fix) { editor.point(fix); fix = null; }
      return (n) => {
        climb.replaceChildren(...(n.climb ? [climbView(n.climb), fieldCard(CLIMB[n.climb.at], null, "次の戦いは")] : []));
        people.replaceChildren(...n.entrants.map((e) => h("li", { class: e.id === n.me.id ? "mine" : "" }, robot(e.type), h("span", {}, e.name), h("small", {}, e.saved ? "保存済み" : "作戦を準備中"))));
        total.textContent = `いまの参加者 ${n.count}人`;
      };
    },
    draw(main, v) { const g = v.cup.groups.findIndex((x) => x.includes(v.me.id)); const only = v.cup.groups.length === 1; main.append(h("h2", {}, only ? "4機で決勝を戦います" : `あなたは予選${"ABCDE"[g]}組`), lineup(v, v.cup.groups[g]), v.me.loadout ? "" : h("p", { class: "missed" }, "作戦が保存される前に受付が終わったので、標準機（能力はすべて20）で出場します。作戦の文は、修正の時間に書けます。"), wait("能力と型は、ここで決まりました。作戦の文だけは、決められた時間に直せます。"), only ? "" : h("details", {}, h("summary", {}, "全部の組を見る"), groupsView(v))); },
    ready(main, v) { const guess = h("div", {}), drawGuess = (n) => guess.replaceChildren(guessBox(n, sendGuess) ?? ""); const mine = v.match.players.includes(v.me.id); main.append(h("h2", {}, v.match.label), h("p", { class: `callout${mine ? " me" : ""}` }, mine ? "あなたの出番です！" : "この戦いは観戦です"), mine ? lineup(v) : guess, fieldCard(v.match.arena, v.match.slots), wait("司会者の合図で始まります。")); return drawGuess; },
    gift(main, v) {
      const mine = v.match.players.includes(v.me.id), box = h("div", { class: "seat" }), head = h("h2"); main.append(head, h("p", { class: `callout${mine ? " me" : ""}` }, mine ? "あなたの出番です！ 観客が、この戦いの条件を選んでいます。" : "選ばれた物で、次の戦いの条件が変わります。"), mine ? lineup(v) : box);
      return (n) => { const g = giftOf(n.gift.picked); head.textContent = g ? `${g.icon} ${g.name}` : v.match.label; if (!mine) { sit(box, n); main.classList.add("giving"); } if (g && !main.querySelector(".given")) head.after(h("p", { class: "given" }, g.note)); };
    },
    battle(main, v) {
      let gone = false, drawCall = () => {}; const roarBox = h("div", { class: "roarseat" }), call = h("div", { class: "callseat" }), cheer = h("div", { class: "seat" }), step = v.step; const me = v.match.players.indexOf(v.me.id), box = h("div", {}, wait("戦いの記録を読み込んでいます…")); main.classList.add("wide"); main.append(box);
      const get = async (n = 0) => { try { return await api.record(v.match.no); } catch (e) { if (n > 4 || key !== `${v.phase}|${v.step}`) throw e; await new Promise((r) => setTimeout(r, 700)); return get(n + 1); } };
      get().then((rec) => { if (key !== `${v.phase}|${v.step}`) return; const crew = roster(v); if (me >= 0 && v.me.loadout) crew[me] = { ...crew[me], rules: v.me.loadout.rules.map(ruleText) }; const out = rec.events.find((e) => e.type === "out" && e.who === me); if (out && v.cup) later = setTimeout(() => { if (api.view.step === step) api.refresh().catch(() => {}); }, Math.max(0, msAt(rec, out.t) - (api.now() - v.match.startsAt)) + 1500); arena = createArena({ rec, roster: crew, me, final: v.match.stage === "決勝", title: v.climb ? climbName(v.climb.at) : v.match.label, elapsed: () => api.now() - v.match.startsAt }); box.replaceChildren(arena.root); arena.roars(api.view.match?.roars?.list ?? []); const last = v.cup && lastDuel(rec);
        if (me >= 0 && v.match.roars?.on) { // 掛け声。自分の機体が動いている間だけ、1回押せる。勝ち負けには関わらない
          arena.root.append(roarBox);
          const until = out ? msAt(rec, out.t) : INTRO_MS + fightMs(rec); let shown = "";
          const look = () => {
            if (key !== `${v.phase}|${v.step}`) return clearInterval(timer); const t = api.now() - v.match.startsAt, said = (api.view.match.roars?.list ?? []).find((x) => x.who === me), now = t < INTRO_MS || t >= until ? "" : !said ? "ask" : t - said.at < 3000 ? "said" : ""; if (now === shown) return; shown = now;
            roarBox.replaceChildren(...(now === "ask" ? [h("b", {}, "掛け声を出す（1回だけ）"), h("div", {}, ROARS.map((w, k) => button(w, "roarbtn", () => api.post("roar", { word: k, step }))))] : now ? [h("p", {}, `「${ROARS[said.word]}」`)] : []));
          }, timer = setInterval(look, 200); look();
        }
        if (last) { // 最終対決の間だけ、「どっちが勝つ？」を出す。戦っている本人には出さない
          const bots = last.bots.map((i) => v.match.players[i]), now = () => api.now() - v.match.startsAt, { from, until } = callTime(rec), mine = !bots.includes(v.me.id); let stage = 0; // 0: 始まる前、1: 選べる、2: 締め切った後
          drawCall = () => { main.classList.toggle("voting", stage === 1 && mine); call.replaceChildren(!stage ? "" : callBox(api.view, bots, stage === 1, (id) => api.post("call", { id, step })) ?? ""); };
          // 時計は通信のたびに直るので、先に予約せず、その場の時刻を短い間隔で見る
          const look = () => { if (key !== `${v.phase}|${v.step}`) return clearInterval(timer); const was = stage, t = now(); stage = t < from ? 0 : t < until ? 1 : 2; if (stage !== was) { drawCall(); if (stage === 1 && mine) navigator.vibrate?.(80); } }, timer = setInterval(look, 200); look();
        }
        if (early?.key === key) arena.speak(early.w, api.now() - early.w.at); early = null; }).catch((e) => { if (!gone) box.replaceChildren(wait(e.message)); });
      main.append(call, roarBox, cheer); if (me < 0) main.append(guessBox(v) ?? "");
      if (v.me.owner) main.append(h("div", { class: "row quit" }, button("結果へ進む", "ghost", () => { gone = true; return api.run("skip"); })));
      return (n) => { sit(cheer, n); main.classList.toggle("cheering", !!seat); drawCall(); if (n.phase === "battle") arena?.roars(n.match.roars?.list ?? []); };
    },
    result(main, v) {
      const title = h("h2"), guess = h("div", {}), story = h("div", { class: "story" }), me = v.match.players.indexOf(v.me.id), up = !!v.climb && v.match.rows[0].id === v.me.id; main.append(title, v.climb ? climbView(v.climb, up) : "", guess);
      // どう勝ったか・なぜ負けたか。記録が届かなくても、順位の表は出す
      if (v.me.used) { main.append(story); api.record(v.match.no).then((rec) => {
        const blow = lastBlow(rec, me), row = blow?.who === me ? v.me.used.rules[blow.row] : null; if (blow) story.before(createReplay({ rec, roster: roster(v), me, blow, final: v.match.stage === "決勝" }));
        story.replaceChildren(...howItWent(rec, me, roster(v).map((r) => r.name), v.me.used.rules.map(ruleText), v.me.used.ticks).map((x) => h("p", {}, x)));
        if (row && v.canRun) story.append(button(`${blow.row + 1}行目を直す`, "small", () => { fix = row.source; return api.run("again", { edit: true }); }));
      }).catch(() => story.remove()); } const list = h("div", {}), tip = h("p", { class: "tip" }); main.append(list);
      if (v.me.used) main.append(tip, usedView(v.me.used.rules, v.me.used.ticks));
      if (v.canRun) main.append(h("div", { class: "dock two fixed" }, button("作戦を直す", "", () => api.run("again", { edit: true })), button(up ? "次の戦場へ" : "もう一度戦う", "go", () => api.run("again")))); else main.append(wait(v.cup ? "司会者が次へ進めます。" : "部屋を作った人が「作戦を直す」を押すと、作戦を書き直せます。"));
      // 反則で順位が変わることがあるので、見出しも毎回作り直す
      return (n) => { const r = n.match.rows.find((x) => x.id === n.me.id); title.className = r?.rank === 1 && !r.dq ? "won" : ""; title.textContent = !r ? `${n.match.label} の結果` : r.dq ? "反則" : r.rank === 1 ? "勝った！" : `${r.rank}位`; list.replaceChildren(resultTable(n)); const hint = r?.dq ? "司会者が反則にしたので、この戦いは0点で、一番下の順位になりました。次の戦いには、いつも通り出られます。" : advice(r, n.me.used); tip.replaceChildren(h("b", {}, r?.dq ? "反則とは" : "次に試すなら"), hint ?? ""); tip.hidden = !hint; coach = r && !r.dq ? hint : null; guess.replaceChildren(callNews(n) ?? "", guessBox(n, sendGuess) ?? ""); };
    },
    edit(main, v) {
      const mine = v.edit.who.includes(v.me.id); main.append(h("div", { class: "editbar" }, h("span", {}, mine ? "作戦を直せます。残り" : "作戦の修正中。残り"), countdown(v.edit.until, api.now), h("span", {}, "秒"), mine && h("small", {}, "保存しなければ、前の作戦のまま出場します")), mine && coach ? h("p", { class: "tip" }, h("b", {}, "前の戦いから。次に試すなら"), coach) : "");
      main.append(fieldCard(v.edit.arena, null, "次の戦いは"), mine ? createEditor({ api, me: v.me, locked: true, room, field: v.edit.arena }) : h("p", { class: "note" }, "いまは、次の戦いに出る人が作戦を直しています。")); if (mine) return;
      const guess = h("div", {}); main.append(guess, v.cup.guess ? "" : lineup(v, v.edit.who)); return (n) => guess.replaceChildren(guessBox(n, sendGuess) ?? "");
    },
    table(main, v) {
      // 自分がどうなったかを、表より先に言葉で伝える
      const { kind } = v.cup.table, id = v.me.id, on = kind === "finalists" ? v.cup.finalists.includes(id) : kind === "qualified" ? [...v.cup.table.firsts, ...v.cup.table.seconds].includes(id) : null, to = kind === "finalists" ? "決勝" : "準決勝";
      if (on !== null) main.append(h("p", { class: `callout${on ? " me" : " fallen"}` }, on ? `${to}へ進出！` : [h("b", {}, "ここで敗退です"), `${to}は、勝者を予想できます`]));
      main.append(...tableView(v), wait("司会者が次へ進めます。"));
    },
    vote(main, v) {
      const list = h("div", { class: "votes" }); main.append(h("h2", {}, "人気賞に投票"), h("p", {}, "一番おもしろかった機体を1つ選んでください。終わるまで選び直せます。", v.cup.qual.some((rows) => rows.length) ? "成績は、決勝より前の分です。" : ""), list);
      return (n) => list.replaceChildren(...nominees(n, n.me.id).map((e) => { const b = button("", "votebtn", () => api.post("vote", { id: e.id })); b.classList.add("tinted"); b.style.setProperty("--c", tint(n, e.id)); b.append(robot(e.type, tint(n, e.id)), h("span", {}, e.name, h("small", {}, feat(n, e.id)))); b.setAttribute("aria-pressed", String(n.me.vote === e.id)); return b; }));
    },
    champion(main, v) { const c = championView(v, api.now); main.append(c.el, h("div", { class: "row" }, h("a", { class: "btn", href: `${BASE}/` }, "ゲームの入口へ"))); return c.update; },
  };
}
