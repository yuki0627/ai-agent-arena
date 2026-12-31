// 画面。ルールは engine.js、手を決める側は players.js にあり、ここは出来事(events)を順に見せるだけ。
{
  const L = self.LiarsDice, P = self.LiarsPlayers, $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const PIPS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
  const die = (n, cls = "") => { const d = el("span", `die ${cls} ${n ? "f" + n : "none"}`); if (n) { d.setAttribute("role", "img"); d.setAttribute("aria-label", n + "の目"); for (let i = 0; i < 9; i++) d.append(el("i", PIPS[n].includes(i) ? "on" : "")); } return d; };
  const CUP = '<svg viewBox="0 0 200 110" aria-hidden="true"><ellipse cx="100" cy="98" rx="94" ry="11" fill="rgba(27,19,10,.3)"/><path d="M34 8Q100-6 166 8L190 92Q100 116 10 92Z" fill="#4a2a14"/><path d="M120 1Q148 3 166 8L190 92Q160 101 128 103Z" fill="#35200f"/><path d="M34 8Q38 7 48 5L28 97Q16 95 10 92Z" fill="#7a4a26"/><path d="M29 27Q100 12 171 27L174 37Q100 22 26 37Z" fill="#ffd31a"/><path d="M12 82Q100 104 188 82L190 92Q100 116 10 92Z" fill="#ffd31a"/></svg>';
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const store = { get(k, d) { try { return JSON.parse(localStorage.getItem("ld." + k)) ?? d; } catch { return d; } }, set(k, v) { try { v == null ? localStorage.removeItem("ld." + k) : localStorage.setItem("ld." + k, JSON.stringify(v)); } catch {} } };

  let setup = { screen: "play", kind: "claude", tier: "default", mode: "rounds", assist: true, blue: { ...P.PRESETS[0] }, red: { ...P.PRESETS[1] }, ...store.get("setup", {}) };
  let G = null, run = 0, abort = null, voiceOn = false, askedOnce = false;
  let pick = { face: 1, count: 1, say: "" };

  /* ---------- Claude と声（使えない場所では null） ---------- */
  const use = (n) => Promise.resolve(self.claude?.use?.(n) ?? null).catch(() => null);
  const samplePromise = use("sample"), ttsPromise = use("tts");
  ttsPromise.then((t) => { $("voice").hidden = !t; });
  const ERR = {
    rate_limited: "Claudeの利用枠か、短い時間の回数の上限に当たりました。少し待ってからもう一度試せます。", not_granted: "このページでClaudeを使う許可がありません。", sampling_disabled: "このアカウントではClaudeを呼び出せません。",
    session_expired: "サインインが切れています。Claudeに入り直してから、もう一度試してください。", refused: "Claudeがこの手を答えませんでした。作戦の文章を変えると通ることがあります。", none: "この開き方では、ページからClaudeを呼び出せません。Claudeのアプリかclaude.aiでサインインして開くと使えます。",
  };

  /* ---------- 画面の切り替え ---------- */
  const show = (id) => { for (const s of ["home", "setup", "game"]) $(s).hidden = s !== id; scrollTo(0, 0); };
  const stop = () => { run++; abort?.abort(); abort = null; ttsPromise.then((t) => t?.stop?.()).catch(() => {}); };
  const mmss = (ms) => { const s = Math.round(ms / 1000); return s < 60 ? `${s}秒` : `${Math.floor(s / 60)}分${String(s % 60).padStart(2, "0")}秒`; };

  function home() {
    stop(); show("home");
    const g = store.get("game", null); $("resume").hidden = !(g && g.m && g.m.phase !== "match_over");
    const r = store.get("log", []).filter((x) => x.ms && x.kind === "claude");
    $("record").textContent = r.length ? `この端末でのClaudeとの記録: ${r.length}試合、1試合の平均 ${mmss(r.reduce((a, x) => a + x.ms, 0) / r.length)}` : "";
  }

  function openSetup(screen) {
    setup.screen = screen; show("setup");
    const watch = screen === "watch";
    $("setupTitle").textContent = watch ? "どの2人を戦わせる？" : "だれと戦う？";
    $("cards").replaceChildren(...(watch ? ["blue", "red"] : ["red"]).map(agentCard));
    $("assistRow").hidden = watch; $("assist").checked = setup.assist;
    for (const n of ["kind", "tier", "mode"]) for (const i of document.getElementsByName(n)) i.checked = i.value === setup[n];
    syncKind();
  }
  function syncKind() {
    const c = setup.kind === "claude";
    $("tier").hidden = !c; for (const e of document.querySelectorAll(".strat")) e.hidden = !c;
    $("kindNote").textContent = c ? "Claudeの手は、このページを開いている人のClaudeの利用枠を使います。最初に許可の確認が出ます。" : "練習プログラムは確率と乱数だけで動きます。作戦の文章は使いません。";
    store.set("setup", setup);
  }
  function agentCard(side) {
    const c = el("div", "card " + side[0]), chips = el("div", "chips"), a = setup[side];
    const name = el("input"), strat = el("textarea"); name.id = side + "Name"; strat.id = side + "Strategy"; name.maxLength = 16; strat.maxLength = 1000; name.value = a.name; strat.value = a.strategy;
    const mark = () => { for (const b of chips.children) b.setAttribute("aria-pressed", String(b.textContent === a.name)); store.set("setup", setup); };
    for (const p of P.PRESETS) { const b = el("button", "", p.name); b.type = "button"; b.onclick = () => { Object.assign(a, p); name.value = a.name; strat.value = a.strategy; mark(); }; chips.append(b); }
    name.oninput = () => { a.name = name.value; mark(); }; strat.oninput = () => { a.strategy = strat.value; mark(); };
    const l1 = el("label", "", "名前"), l2 = el("label", "strat", "作戦（自由に書き換えられます）"); l1.append(name); l2.append(strat); c.append(chips, l1, l2); mark();
    return c;
  }

  /* ---------- 試合 ---------- */
  function start() {
    stop(); const watch = setup.screen === "watch", { state, events } = L.newMatch({ mode: setup.mode });
    const agent = (s) => ({ name: setup[s].name.trim() || (s === "blue" ? "青" : "赤"), strategy: setup[s].strategy.trim() });
    G = { m: state, watch, tier: setup.tier, assist: watch || setup.assist, kinds: { blue: watch ? setup.kind : "human", red: setup.kind }, kind: setup.kind, agents: { blue: watch ? agent("blue") : { name: "あなた" }, red: agent("red") }, calls: [], fouls: 0, subs: 0, t0: Date.now() };
    save(); play(events);
  }
  function save() { store.set("game", G); }
  function resume(g) { stop(); G = g; G.t0 = null; G.view = {}; play([]); } // 途中で閉じた試合は時間の記録に入れない

  async function play(events) {
    const me = ++run; show("game"); $("game").classList.toggle("watch", G.watch); render();
    try {
      if (!(await showEvents(events, me))) return;
      while (me === run) {
        const s = G.m;
        if (s.phase === "match_over") return result();
        if (s.phase === "round_over") { await nextButton(); if (me !== run) return; const r = L.nextRound(G.m); G.m = r.state; save(); if (!(await showEvents(r.events, me))) return; continue; }
        const side = s.turn, move = G.kinds[side] === "human" ? await humanMove() : await aiMove(side, me);
        if (me !== run || !move) return;
        const r = L.play(G.m, side, move); G.m = r.state; save();
        if (!(await showEvents(r.events, me))) return;
      }
    } catch (e) { if (me === run) { console.error(e); ask("画面の処理で問題が起きました。", [["続きから開き直す", () => resume(G)]]); } }
  }

  async function aiMove(side, me) {
    for (;;) {
      thinking(side, true);
      try {
        if (G.kinds[side] === "program") { await wait(G.watch ? 700 : 900); thinking(side, false); return P.programMove(G.m, side); }
        const sample = await samplePromise; if (me !== run) return null;
        if (!sample) throw { code: "none" };
        abort = new AbortController(); const sig = abort.signal, t = Date.now(), first = !askedOnce;
        const opt = { modelTier: G.tier, cache: false, signal: sig }; if (G.tier === "default") opt.effort = "low"; // 待ち時間を短くするため
        const r = await P.claudeMove(G.m, side, G.agents[side], (p) => sample.json(p, opt));
        if (me !== run) return null;
        askedOnce = true; if (!first) G.calls.push(Date.now() - t); // 最初の1手は許可の確認の時間を含むので数えない
        G.fouls += r.fouls.length; if (r.replaced) G.subs++;
        thinking(side, false); return r.move;
      } catch (e) {
        if (me !== run || e?.code === "cancelled") return null;
        thinking(side, false); console.warn("sample", e?.code, e?.message);
        const choice = await new Promise((ok) => ask(ERR[e?.code] || "Claudeからの返事が途中で切れました。", [...(["none", "sampling_disabled"].includes(e?.code) ? [] : [["もう一度たのむ", () => ok("retry")]]), ["この手は練習プログラムに任せる", () => ok("one")], ["残りも練習プログラムで続ける", () => ok("all")]]));
        if (me !== run) return null;
        $("ctl").replaceChildren();
        if (choice === "all") for (const s of L.SIDES) if (G.kinds[s] === "claude") { G.kinds[s] = "program"; G.kind = "mixed"; }
        if (choice === "one") { G.subs++; G.kind = "mixed"; return P.programMove(G.m, side); }
      }
    }
  }

  /* ---------- 出来事を見せる ---------- */
  const reading = (t, base) => base + Math.min(3500, [...(t || "")].length * 70);
  async function showEvents(events, me) {
    for (const ev of events) {
      document.dispatchEvent(new CustomEvent("liarsdice", { detail: ev })); // 別の見た目はここを聞けばよい
      if (ev.type === "round_start") { G.view = {}; $("ctl").replaceChildren(); render(true); await wait(700); }
      if (ev.type === "bid") { render(); await Promise.all([speak(ev.by, `${ev.face}が、${ev.count}個。${ev.say}`), G.watch ? wait(reading(ev.think + ev.say, 1300)) : wait(250)]); }
      if (ev.type === "challenge") { G.view = { ...G.view, shout: ev.by, say: ev.say, think: ev.think }; $("ctl").replaceChildren(); render(); await Promise.all([speak(ev.by, `ダウト！ ${ev.say}`), wait(G.watch ? reading(ev.think + ev.say, 1500) : 1500)]); }
      if (ev.type === "reveal") { G.view = { ...G.view, shout: null, reveal: ev }; render(); await wait(1100); }
      if (ev.type === "round_end") { G.view.winner = ev.winner; render(); await wait(300); }
      if (me !== run) return false;
    }
    return true;
  }
  async function speak(side, text) {
    if (!voiceOn) return; const t = await ttsPromise; if (!t) return;
    await Promise.race([t.speak(text, { voice: side === "blue" ? "airy" : "rounded" }).catch(() => {}), wait(15000)]);
  }

  const nameOf = (s) => G.agents[s].name;
  function render(roll) {
    const s = G.m, v = G.view || (G.view = {}), h = s.history[s.history.length - 1];
    const over = s.phase !== "bidding" && (v.reveal || !v.shout); // 開いた後
    if (over && !v.reveal && h) { const b = h.bids[h.bids.length - 1]; v.reveal = { bid: b, by: b.by, challenger: h.challenge.by, actual: h.actual, truth: h.truth }; v.winner = h.winner; v.say = h.challenge.say; v.think = h.challenge.think; }
    $("roundNo").textContent = `第${s.round}ラウンド`;
    for (const side of L.SIDES) {
      const box = $(side), hide = !G.watch && side === "red", mine = s.bids.filter((b) => b.by === side).pop(), challenged = (v.shout || v.reveal?.challenger) === side;
      const who = el("div", "who"), pips = el("span", "pips"), pts = v.reveal && !v.winner && h && h.winner === side ? s.score[side] - 1 : v.shout && h && h.winner === side ? s.score[side] - 1 : s.score[side];
      if (s.opt.mode === "dice") pips.textContent = `残り${s.count[side]}個`; else { for (let i = 0; i < s.opt.target; i++) pips.append(el("i", i < pts ? "on" : "")); pips.setAttribute("aria-label", `${pts}本`); }
            const table = el("div", hide ? "table covered" : "table"), dice = el("span", "dice"), face = v.reveal?.bid.face;
      if (hide && !over) for (let i = 0; i < s.dice[side].length; i++) dice.append(die(1, "dim"));
      else for (const d of s.dice[side]) dice.append(die(d, face ? (d === face ? "hit" : "dim") : ""));
      if (roll) dice.classList.add("roll"); if (hide && !over) dice.setAttribute("aria-hidden", "true");
      if (!G.watch && side === "blue") { who.append(el("b", "", nameOf(side)), dice, pips); box.classList.add("mine"); box.replaceChildren(who); continue; }
      box.classList.remove("mine"); who.append(el("b", "", nameOf(side)), pips); table.append(dice); if (hide) { const c = el("span", "cup"); c.innerHTML = CUP; table.append(c); if (over) { const was = box.querySelector(".table:not(.open)"); if (was) requestAnimationFrame(() => requestAnimationFrame(() => table.classList.add("open"))); else table.classList.add("open"); } }
      const said = el("div", "said"), text = challenged ? (v.say ? `ダウト！ ${v.say}` : "ダウト！") : mine?.say || (mine ? `${P.bidText(mine)}。` : "");
      said.textContent = text; if (!text) said.classList.add("empty");
      const parts = [who, table, said];
      if (G.watch) { const t = el("div", "think"), th = challenged ? v.think : mine?.think; if (th) t.append(el("b", "", "本音"), document.createTextNode(th)); parts.push(t); }
      box.replaceChildren(...parts);
    }
    mid(s, v);
  }
  function mid(s, v) {
    const m = $("mid"), b = L.lastBid(s), out = [];
    if (v.shout) out.push(el("div", "lab", `${nameOf(v.shout)}が`), el("div", "shout", "ダウト！"));
    else if (v.reveal) {
      const r = v.reveal, slots = el("div", "slots"); // 宣言した個数ぶんの枠を、実際に出た目で埋める
      for (let i = 0; i < Math.max(r.bid.count, r.actual); i++) slots.append(die(i < r.actual ? r.bid.face : 0));
      out.push(el("div", "lab", `${nameOf(r.by)}の宣言「${P.bidText(r.bid)}」　実際は${r.actual}個`), slots, el("div", "verdict", r.truth ? "宣言は本当" : "宣言はウソ"));
      if (v.winner) out.push(el("div", "tag", s.phase === "match_over" ? `${nameOf(v.winner)}の優勝！` : `${nameOf(v.winner)}の勝ち`));
    } else if (b) {
      const q = el("div", "bid"); q.append(die(b.face), el("span", "", `が${b.count}個以上`)); out.push(el("div", "lab", `${nameOf(b.by)}の宣言`), q);
      if (G.watch) { out.push(el("span", "tag", b.truth ? "本当" : "ウソ"), el("div", "lab", `場にあるのは${b.actual}個。${nameOf(L.other(b.by))}から見た確率 ${P.pct(L.probability(s.dice[L.other(b.by)], s.count[b.by], b.count, b.face))}`)); }
      else if (G.assist && b.by === "red") out.push(el("div", "lab", `本当である確率 ${P.pct(L.probability(s.dice.blue, s.count.red, b.count, b.face))}（あなたの出目から計算）`));
    } else out.push(el("div", "lab", `サイコロは2人で${L.total(s)}個`), el("div", "verdict", `${nameOf(s.turn)}から宣言`));
    m.replaceChildren(...out);
  }
  let ticker = 0;
  function thinking(side, on) {
    clearInterval(ticker); const said = $(side).querySelector(".said"); if (!said) return; if (!on) return;
    const t0 = Date.now(); said.className = "said dots"; said.textContent = "考え中"; $("ctl").replaceChildren();
    ticker = setInterval(() => { const s = Math.round((Date.now() - t0) / 1000); if (s >= 6) said.textContent = `考え中（${s}秒）`; }, 1000);
  }

  /* ---------- 操作 ---------- */
  function humanMove() {
    return new Promise((ok) => {
      const s = G.m, last = L.lastBid(s), faces = el("div", "faces"), row = el("div", "count"), acts = el("div", "acts"), hint = el("div", "hint");
      const low = L.legalBids(s)[0], minus = el("button", "", "−"), plus = el("button", "", "＋"), num = el("output"), say = el("input"), go = el("button", "btn go"), no = el("button", "btn red", "ダウト！");
      say.id = "say"; say.maxLength = 40; say.placeholder = "ひとこと（なくてもOK）"; say.setAttribute("aria-label", "相手へのひとこと"); say.autocomplete = "off"; say.value = pick.say; say.oninput = () => { pick.say = say.value; };
      minus.setAttribute("aria-label", "個数を減らす"); plus.setAttribute("aria-label", "個数を増やす"); no.disabled = !last;
      const done = (m) => { m.say = pick.say.trim(); pick.say = ""; $("ctl").replaceChildren(); ok(m); };
      if (low) pick = { ...pick, face: low.face, count: low.count };
      const draw = () => {
        const min = low && L.minCount(s, pick.face); if (low) pick.count = Math.min(L.total(s), Math.max(min, pick.count));
        for (const b of faces.children) b.setAttribute("aria-pressed", String(+b.dataset.f === pick.face));
        num.textContent = `${pick.count}個`; minus.disabled = !low || pick.count <= min; plus.disabled = !low || pick.count >= L.total(s);
        go.textContent = low ? `${pick.face}が${pick.count}個以上` : "もう上げられない"; go.disabled = !low;
        hint.textContent = !low ? "ダウトだけが選べます" : G.assist ? `この宣言が本当である確率 ${P.pct(L.probability(s.dice.blue, s.count.red, pick.count, pick.face))}` : last ? "宣言を上げるか、ダウト" : "目と個数を選んで宣言";
      };
      for (let f = 1; f <= 6; f++) { const b = el("button"); b.dataset.f = f; b.setAttribute("aria-label", f + "の目で宣言"); b.disabled = !low || !L.minCount(s, f); b.append(die(f)); b.onclick = () => { pick.face = f; pick.count = L.minCount(s, f); draw(); }; faces.append(b); }
      minus.onclick = () => { pick.count--; draw(); }; plus.onclick = () => { pick.count++; draw(); };
      go.onclick = () => done({ action: "bid", count: pick.count, face: pick.face }); no.onclick = () => done({ action: "doubt" });
      say.onkeydown = (e) => { if (e.key === "Enter") say.blur(); };
      row.append(minus, num, plus, say); acts.append(go, no); $("ctl").replaceChildren(hint, faces, row, acts); draw();
    });
  }
  // 自分が戦う時は、ラウンドが終わってから AI の本音を見せる
  function minds() {
    const h = G.m.history[G.m.history.length - 1], ul = el("ul", "minds"), rows = [...h.bids.map((b) => [b.by, P.bidText(b), b.think]), [h.challenge.by, "ダウト", h.challenge.think]];
    for (const [by, what, think] of rows) if (by === "red" && think) { const li = el("li"); li.append(el("b", "", what + " の本音: "), document.createTextNode(think)); ul.append(li); }
    return !G.watch && ul.children.length ? [ul] : [];
  }
  function nextButton() {
    return new Promise((ok) => { const b = el("button", "btn ink", "次のラウンドへ"); b.onclick = () => { b.disabled = true; ok(); }; $("ctl").classList.toggle("next", G.watch); $("ctl").replaceChildren(b, ...minds()); }).finally(() => $("ctl").classList.remove("next"));
  }
  function ask(text, buttons) { $("ctl").replaceChildren(el("div", "warn", text), ...buttons.map(([t, f], i) => { const b = el("button", "btn " + (i ? "plain" : "ink"), t); b.onclick = f; return b; })); }

  function result() {
    const s = G.m, moves = s.history.reduce((n, h) => n + h.bids.length + 1, 0), avg = G.calls.length ? G.calls.reduce((a, b) => a + b) / G.calls.length : 0;
    if (!G.logged) { G.logged = true; G.ms = G.t0 ? Date.now() - G.t0 : null; const log = store.get("log", []); log.push({ at: Date.now(), kind: G.kind, watch: G.watch, tier: G.tier, mode: s.opt.mode, ms: G.ms, moves, avg, fouls: G.fouls, subs: G.subs, winner: s.winner }); store.set("log", log.slice(-100)); store.set("game", null); }
    const dl = el("dl", "stats"); for (const [k, v] of [["1試合", G.ms ? mmss(G.ms) : "—"], ["手数", `${moves}手`], ["AIの1手", avg ? `${(avg / 1000).toFixed(1)}秒` : "—"]]) { const d = el("div"); d.append(el("dt", "", k), el("dd", "", v)); dl.append(d); }
    const again = el("button", "btn ink", "もう一度"), row = el("div", "row2"), edit = el("button", "btn plain", "作戦を変える"), copy = el("button", "btn plain", "記録をコピー");
    again.onclick = start; edit.onclick = () => { stop(); openSetup(G.watch ? "watch" : "play"); };
    copy.onclick = () => navigator.clipboard.writeText(transcript()).then(() => { copy.textContent = "コピーしました"; }, () => { copy.textContent = "コピーできませんでした"; });
    row.append(edit, copy); const notes = []; if (G.subs) notes.push(el("div", "warn", `${G.subs}手は、Claudeの代わりにプログラムが決めました。`)); if (G.fouls) notes.push(el("div", "warn", `Claudeの反則は${G.fouls}回でした。`));
    $("ctl").replaceChildren(again, row, dl, ...notes, ...minds());
  }
  function transcript() {
    const s = G.m, out = [`ライアーズダイス ${nameOf("blue")} 対 ${nameOf("red")}（${{ claude: "Claude", program: "練習プログラム", mixed: "Claudeと練習プログラム" }[G.kind]}）`];
    for (const h of s.history) { out.push(`\n第${h.round}ラウンド ${nameOf("blue")}[${h.dice.blue}] ${nameOf("red")}[${h.dice.red}]`); for (const b of h.bids) out.push(`${nameOf(b.by)}: ${P.bidText(b)}（${b.truth ? "本当" : "ウソ"}）${b.say}${b.think ? ` ／本音: ${b.think}` : ""}`); out.push(`${nameOf(h.challenge.by)}: ダウト ${h.challenge.say}${h.challenge.think ? ` ／本音: ${h.challenge.think}` : ""}`, `→ 宣言は${h.truth ? "本当" : "ウソ"}。${nameOf(h.winner)}の勝ち`); }
    out.push(`\n優勝: ${nameOf(s.winner)}　${G.ms ? mmss(G.ms) : ""} AIの1手 ${G.calls.map((c) => (c / 1000).toFixed(1)).join(", ")}秒 反則${G.fouls} 代打${G.subs}`);
    return out.join("\n");
  }

  /* ---------- 起動 ---------- */
  $("posterCup").innerHTML = CUP; for (const n of [5, 1, 6]) $("posterDice").append(die(n));
  $("goPlay").onclick = () => openSetup("play"); $("goWatch").onclick = () => openSetup("watch"); $("back").onclick = home; $("start").onclick = start;
  $("quit").onclick = home; $("resume").onclick = () => resume(store.get("game", null));
  for (const n of ["kind", "tier", "mode"]) for (const i of document.getElementsByName(n)) i.onchange = () => { setup[n] = i.value; syncKind(); };
  $("assist").onchange = () => { setup.assist = $("assist").checked; store.set("setup", setup); };
  $("voice").onclick = () => { voiceOn = !voiceOn; $("voice").textContent = voiceOn ? "声 オン" : "声 オフ"; $("voice").setAttribute("aria-pressed", String(voiceOn)); if (!voiceOn) ttsPromise.then((t) => t?.stop?.()); };
  self.claude?.hot?.snapshot?.(() => ({ setup, screen: ["home", "setup", "game"].find((s) => !$(s).hidden), G }));
  const boot = (d) => { if (d?.setup) setup = d.setup; if (d?.screen === "game" && d.G?.m && d.G.m.phase !== "match_over") return resume(d.G); d?.screen === "setup" ? openSetup(setup.screen) : home(); };
  self.claude?.hot?.ready ? self.claude.hot.ready(boot) : boot(self.claude?.hot?.data ?? {});
}
