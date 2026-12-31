// 部屋の画面。接続を保ち、試合前（説明・作戦）、試合中、結果の3つを切り替える。
import { BASE } from "./base.js";
import { Control } from "./control.js";
import { choices, nameField, strategyField } from "./form.js";
import { guide } from "./guide.js";
import { linksKey } from "./home.js";
import { hud } from "./hud.js";
import { createPlayer, createSounds } from "./sounds.js";
import { Stage } from "./stage.js";
import { ITEM, KIND, SIDE_NAME, api, copyButton, fill, h, toast } from "./util.js";
import { createVoice } from "/voice.js";
import { RULES, SIDES, other } from "./shared/rules.js";

export function enterRoom(root, roomId, role, token) {
  const me = role === "spectator" ? null : role, call = (action, body = {}) => api(`${BASE}/api/rooms/${roomId}/${action}`, { body, token });
  const act = async (button, work) => { button.disabled = true; try { await work(); } catch (e) { toast(e.message); } button.disabled = false; };
  let view = null, screen = null, ws = null, retry = 0, waiting = 0, checking = 0, over = false, talkUntil = 0, second = 99;
  const player = createPlayer({ audience: !me, talking: () => performance.now() < talkUntil }), sounds = createSounds(player);

  const box = h("div", { class: "stage" }), panel = h("main", { class: "panel" }), count = h("div", { class: "count", hidden: true, role: "status" }), link = h("p", { class: "link-lost", hidden: true, role: "status" }, "つなぎ直しています…");
  let stage;
  const stop = (title, text) => { over = true; root.className = "home"; fill(root, h("main", { class: "paper lost" }, h("h1", {}, title), h("p", {}, text), h("a", { class: "btn go", href: `${BASE}/` }, "最初の画面へ"))); };
  try { stage = new Stage(box, me, sounds); } catch { return stop("戦場を表示できません", "この端末かブラウザでは、3Dの表示（WebGL）を使えません。別のブラウザで開いてください。"); }
  const voice = createVoice({ audience: !me, get: (line, signal) => fetch(`${BASE}/api/rooms/${roomId}/voice/${line.id}`, { signal, cache: "no-store", headers: { authorization: `Bearer ${token}` } }) });
  const H = hud({ me, voice: voice.el, onarm: (t) => control.arm(t), player });
  const control = me && new Control(stage, { send: (cmd) => { if (ws?.readyState === 1) ws.send(JSON.stringify(cmd)); }, onarm: (t) => H.arm(t), stock: () => stage.last?.items[me] ?? {} });
  root.className = `room ${role}`;
  fill(root, H.blue, h("div", { class: "table" }, box, H.top, H.bottom, count, link), H.orange, panel);
  stage.onevent = (name, e) => H.event(name, e, stage);
  stage.load().catch(() => toast("戦場を読み込めませんでした。通信を確認して、開き直してください"));

  /* ---------- 接続 ---------- */
  function connect() {
    // 鍵は URL に載せず、WebSocket のサブプロトコルで渡す
    clearTimeout(waiting); voice.hush();
    const s = (ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}${BASE}/ws/rooms/${roomId}`, ["kijo", `t.${token}`]));
    s.onopen = () => { if (s === ws) { retry = 0; link.hidden = true; } };
    s.onmessage = (e) => { if (s !== ws) return; if (e.data === "pong") clearTimeout(checking); else receive(JSON.parse(e.data)); };
    s.onclose = () => { if (s === ws) lost(); };
  }
  function lost() { voice.hush(); if (over) return; link.hidden = !view; clearTimeout(waiting); waiting = setTimeout(connect, Math.min(8000, 500 * 2 ** retry++)); }
  // スマホが眠った後などは、つながって見えても届かないことがある。返事が来なければ、つなぎ直す
  function probe(limit) {
    const s = ws, from = Date.now();
    clearTimeout(checking);
    if (over || !s || s.readyState === 0) return;
    if (s.readyState > 1) { retry = 0; return connect(); }
    s.send("ping");
    checking = setTimeout(() => {
      if (s !== ws) return;
      if (Date.now() - from > limit + 1000) return probe(3000); // 端末が眠っていて遅れた。もう一度確かめる
      ws = null; s.close(); lost();
    }, limit);
  }
  setInterval(() => { if (ws?.readyState === 1) probe(8000); }, 25000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) probe(3000); });
  for (const name of ["pageshow", "online"]) addEventListener(name, () => probe(3000));

  function receive(m) {
    if (m.type === "state") return show(m.view);
    if (m.type === "frame") { stage.push(m); H.frame(m, stage); return clockSound(Math.ceil(RULES.timeLimit - m.t)); }
    if (m.type === "say") {
      if (/-(last|duel|flip)-/.test(m.lines[0].id)) sounds.play("alert");
      // 実況の間は効果音を小さくする。声が届くまでの時間も見込んで、少し長めにとる
      if (voice.play(m.lines, { cut: m.cut })) talkUntil = performance.now() + 1200 + m.lines[0].text.length * 160;
      return;
    }
    if (m.type === "mine") { stage.aim = m.aim; stage.goals = new Map(m.goals.map(([id, x, z]) => [id, { x, z }])); H.mine(m); return; }
    if (m.type === "reply") {
      if (!m.ok) { sounds.play("ui-no"); H.say(m.reason, "warn"); }
      else if (m.order === "fire") H.say(m.perfect ? "ぴったり！ 大ダメージ" : m.hit ? "命中" : "外れた", m.hit ? "good" : "");
      else sounds.play(m.order === "aim" ? "ui-aim" : "ui-ok");
    }
  }

  // 残り20秒で鐘、残り10秒からは毎秒の音
  function clockSound(left) {
    if (left === second) return;
    if (left === 20) sounds.play("hurry"); else if (left > 0 && left <= 10) sounds.play("tick");
    second = left;
  }

  /* ---------- 画面の切り替え ---------- */
  let ticking = 0;
  function show(next) {
    const before = view;
    view = next; root.dataset.phase = view.phase;
    H.state(view);
    if (!before || before.phase !== view.phase || before.matchNo !== view.matchNo) {
      if (view.phase !== "over") voice.hush(); // 決着の文だけは、結果の画面でも最後まで読む
      screen = null; control?.enable(false); clearInterval(ticking); count.hidden = true;
      if (view.phase === "lobby") screen = lobby();
      else if (view.phase === "over") screen = result();
      else startMatch();
      fill(panel, screen?.el); panel.hidden = !screen; panel.scrollTop = 0;
      document.getElementById("toast").classList.remove("show");
    }
    if (view.notice && (before?.notice !== view.notice || before.phase !== view.phase)) toast(view.notice);
    screen?.update(view);
  }

  function startMatch() {
    const until = performance.now() + view.countdown, human = me && view.sides[me].kind === "human";
    stage.reset(); H.begin(view);
    let shown = 0;
    const tick = () => {
      const left = Math.ceil((until - performance.now()) / 1000);
      if (left > 0 && left <= 3 && left !== shown) { shown = left; sounds.play("count"); }
      count.hidden = left <= 0;
      if (left > 0) return fill(count, h("b", {}, String(Math.min(3, left))), h("p", {}, !me ? `第${view.matchNo}試合` : `あなたは${SIDE_NAME[me]}軍（${me === "blue" ? "手前" : "奥"}）`), h("p", { class: "small" }, !me ? "" : human ? "番号の付いた兵士を、引っぱって動かす" : "兵士は作戦のとおりに自分で動きます"));
      clearInterval(ticking); if (left > -2) sounds.play("start"); control?.enable(human);
    };
    ticking = setInterval(tick, 100); tick();
  }

  /* ---------- 試合前 ---------- */
  function lobby() { return me ? playerLobby() : hostLobby(); }

  const seat = (s) => { const p = view.sides[s]; return p.preparing ? "作戦を読み取り中" : p.ready ? "準備完了" : p.kind !== "human" && !p.here ? "いつでも始められます" : p.here ? "準備中" : "まだ画面を開いていません"; };

  function hostLobby() {
    let links = null;
    try { links = JSON.parse(sessionStorage.getItem(linksKey(roomId))); } catch { /* 覚えていなければ出さない */ }
    const status = Object.fromEntries(SIDES.map((s) => [s, h("p", { class: "seat", role: "status" })])), names = Object.fromEntries(SIDES.map((s) => [s, h("h3", {})]));
    const kinds = Object.fromEntries(SIDES.map((s) => [s, h("div", {})])), shown = {};
    const why = h("p", { class: "note" }), start = h("button", { type: "button", class: "btn go big", onclick: () => act(start, () => call("start")) }, "試合を始める");
    const el = h("div", { class: "paper wide" }, h("h1", {}, "机上作戦"), h("div", { class: "versus" }, SIDES.map((s) => h("section", { class: `side ${s}` }, names[s], status[s], kinds[s], links?.[s] && copyButton(`${SIDE_NAME[s]}軍のURLをコピー`, links[s], "btn small")))),
      why, start, guide());
    return {
      el, update() {
        for (const s of SIDES) {
          const p = view.sides[s];
          names[s].textContent = p.name; status[s].textContent = seat(s); status[s].classList.toggle("ok", p.ready || (p.kind !== "human" && !p.here));
          if (shown[s] !== p.kind) { shown[s] = p.kind; fill(kinds[s], choices("だれが戦う？", Object.entries(KIND), p.kind, (kind) => call("config", { [s]: { kind } }).catch((e) => toast(e.message)))); }
        }
        const missing = SIDES.filter((s) => view.sides[s].kind === "human" && !view.sides[s].here);
        start.disabled = missing.length > 0 || SIDES.some((s) => view.sides[s].preparing);
        why.textContent = missing.length ? `${missing.map((s) => SIDE_NAME[s]).join("と")}の人が画面を開くと、始められます。` : "準備ができていれば始められます。青と橙の両方が「準備完了」を押した時は、自動で始まります。";
      },
    };
  }

  function playerLobby() {
    const own = { kind: view.sides[me].kind, name: view.sides[me].name, strategy: view.mine.strategy };
    const rival = h("p", { class: "seat", role: "status" }), plan = h("div", { class: "plan", "aria-live": "polite" }), kindBox = h("div", {});
    // saved はサーバーが受け取った値。保存は1つずつ順番に送り、待っている間の書きかけも続けて送る
    let saved = { ...own }, timer = 0, shownKind = null, seenKind = own.kind, picked = false, line = Promise.resolve();
    const changed = () => Object.keys(own).filter((k) => own[k] !== saved[k]);
    const save = () => {
      clearTimeout(timer);
      const work = async () => { for (let keys; (keys = changed()).length;) { const patch = Object.fromEntries(keys.map((k) => [k, own[k]])); await call("config", patch); saved = { ...saved, ...patch }; } picked = false; };
      return (line = line.then(work, work));
    };
    const later = () => { clearTimeout(timer); timer = setTimeout(() => save().catch((e) => toast(e.message)), 900); refresh(); };
    const brain = strategyField(own.strategy, (v) => { own.strategy = v; later(); });
    const go = h("button", { type: "button", class: "btn go big", onclick: () => act(go, async () => { await save(); await call("ready"); }).then(refresh) });
    const again = h("button", { type: "button", class: "btn small", onclick: () => act(again, async () => { await save(); await call("ready", { retry: true }); }) }, "もう一度AIに頼む");
    const el = h("div", { class: `paper ${me}` }, h("h1", {}, `あなたは${SIDE_NAME[me]}軍`), rival, kindBox, nameField(own.name, (v) => { own.name = v; later(); }), brain, plan, go, guide());

    function refresh() {
      const p = view.sides[me], fresh = own.kind === "ai" && view.mine.plan && own.strategy.trim() === view.mine.strategy;
      brain.hidden = own.kind !== "ai"; plan.hidden = own.kind !== "ai" || !(fresh || p.preparing);
      if (p.preparing) fill(plan, h("p", {}, "AIが作戦を読んでいます…")); else if (fresh) fill(plan, planCard(view.mine.plan), view.mine.plan.retry && again);
      go.disabled = p.preparing || p.ready;
      go.textContent = p.preparing ? "読み取り中…" : p.ready ? "相手を待っています" : own.kind === "ai" && !fresh ? "作戦を兵士に伝える" : own.kind === "ai" ? "この作戦で準備完了" : "準備完了";
    }
    return {
      el, update() {
        // 観戦の画面で種別が変えられた時は、こちらの表示も合わせる。本人が選び直して保存が済むまでは、本人の選んだ方を残す
        const { kind } = view.sides[me];
        if (kind !== seenKind) { seenKind = kind; if (!picked) own.kind = kind; saved.kind = kind; }
        if (shownKind !== own.kind) { shownKind = own.kind; fill(kindBox, choices("だれが戦う？", [["human", "自分で動かす"], ["ai", "AIに任せる"], ["program", "練習プログラム"]], own.kind, (k) => { own.kind = shownKind = k; picked = true; later(); })); }
        rival.textContent = `相手: ${view.sides[other(me)].name}（${KIND[view.sides[other(me)].kind]}） ─ ${seat(other(me))}`;
        refresh();
      },
    };
  }

  /* ---------- 結果 ---------- */
  function result() {
    const { last, wins, sides } = view, won = last.winner, title = !won ? "引き分け" : !me ? `${sides[won].name} の勝ち` : won === me ? "勝利" : "敗北";
    const why = { wipeout: `${won ? SIDE_NAME[other(won)] : ""}軍が全滅しました`, soldiers: "時間切れ。残った人数で決まりました", hp: "時間切れ。人数は同じで、残った体力の差で決まりました", draw: last.left.blue ? "時間切れ。人数も体力も同じでした" : "同時に全滅しました" }[last.reason];
    const rows = [["残った兵士", (s) => `${last.left[s]}人`], ["残った体力", (s) => last.hp[s]], ["倒した敵", (s) => `${last.sides[s].kills}人`], ["狙い撃ちの命中", (s) => `${last.sides[s].snipeHits} / ${last.sides[s].snipes}`], ...Object.keys(ITEM).map((k) => [`使った${ITEM[k]}`, (s) => `${last.sides[s].used[k]} / ${RULES.items[k]}`])];
    const again = h("button", { type: "button", class: "btn go big", onclick: () => act(again, () => call("rematch")) }, "もう一度戦う");
    const edit = h("button", { type: "button", class: "btn big", onclick: () => act(edit, () => call("rematch", { edit: true })) }, "作戦を変える");
    sounds.play(!won ? "draw" : !me || won === me ? "win" : "lose");
    return {
      el: h("div", { class: `paper result ${!me || won === me ? won ?? "" : ""}` }, h("h1", {}, title), h("p", {}, why),
        h("table", {}, h("thead", {}, h("tr", {}, h("th", { class: "blue" }, sides.blue.name), h("td", {}, `${Math.round(last.time)}秒の戦い`), h("th", { class: "orange" }, sides.orange.name))),
          h("tbody", {}, rows.map(([label, value]) => h("tr", {}, h("td", {}, value("blue")), h("th", { scope: "row" }, label), h("td", {}, value("orange")))))),
        h("p", { class: "note" }, `この部屋の勝ち数　青 ${wins.blue} ─ ${wins.orange} 橙`), h("div", { class: "row" }, edit, again)),
      update() {},
    };
  }

  /* ---------- 始まり ---------- */
  api(`${BASE}/api/rooms/${roomId}/state`, { token }).then(() => connect(), (e) => {
    if (!e.status || e.status >= 500) { link.hidden = false; return connect(); }
    stop("部屋に入れません", "URLが途中で切れていないか確かめてください。");
  });
}

const SOURCE = { claude: "AI（Claude）が作戦文を読み取りました", words: "言葉の一致で読み取りました", default: "作戦文が空なので、標準の作戦で戦います" };
export function planCard(plan) {
  return h("section", {}, h("h2", {}, "兵士への命令書"), h("p", { class: "summary" }, plan.summary),
    h("dl", {}, plan.basics.map(([k, v]) => h("div", {}, h("dt", {}, k), h("dd", {}, v)))),
    plan.rules.length ? h("ol", {}, plan.rules.map((r) => h("li", {}, h("span", {}, r.when), h("b", {}, r.do)))) : h("p", {}, "道具は使わず、構えだけで戦います。"),
    h("p", { class: `source ${plan.source}` }, SOURCE[plan.source] + (plan.reason ? `（${plan.reason}のため）` : "")));
}
