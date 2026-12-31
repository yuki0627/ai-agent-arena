// 部屋の画面。サーバーから届く「自分の役割に見えるもの」だけを描く。勝敗や確率の計算はここではしない。
import { KIND, api, bidText, copyButton, fill, h, percent, seconds, toast } from "./util.js";
import { BASE } from "./base.js";
import { beast, cupScene, die, emptySlot, logo, mystery } from "./art.js";
import { choices, choose, editing, fighterForm } from "./form.js";
import { draft } from "./draft.js";
import { RULES, RULE_NOTE } from "./home.js";

const STALL_MS = 5000; // 自動で進むはずの場面で、これだけ更新が来なければ問い合わせる
const canSpeak = "speechSynthesis" in window && typeof window.SpeechSynthesisUtterance === "function";
const SIDES = ["blue", "red"], other = (s) => (s === "blue" ? "red" : "blue");
const TITLE = { spectator: "📺 観戦席", blue: "🔵 青の手元", red: "🔴 赤の手元" };

export function enterRoom(root, roomId, role, token) {
  const query = `?role=${role}&token=${encodeURIComponent(token)}`, watching = role === "spectator";
  const post = (action, body = {}) => api(`${BASE}/api/rooms/${roomId}/${action}${query}`, body).then(apply);
  const refresh = () => api(`${BASE}/api/rooms/${roomId}/state${query}`).then(apply);
  let v = null, panelKey = "", lobby = null, voiceOn = false;

  /* ---------- 骨組み ---------- */
  const status = h("p", { class: "status", role: "status" }, "接続しています…"), corner = { blue: h("section", { class: "corner blue" }), red: h("section", { class: "corner red" }) };
  const center = h("section", { class: "center" }), panel = h("section", { class: "panel" }), log = h("section", { class: "log" });
  const voice = h("button", { type: "button", class: "btn small plain", "aria-pressed": "false", onclick: toggleVoice }, "🔊 読み上げ OFF");
  const ring = h("main", { class: "ring" }, corner.blue, center, corner.red, panel, log);
  root.className = `room ${watching ? "watch" : `mine-${role}`}`;
  root.replaceChildren(h("header", { class: "bar" }, h("a", { href: `${BASE}/`, "aria-label": "最初の画面へ" }, logo("wide")), h("strong", {}, TITLE[role]), status, h("div", { class: "row" }, canSpeak && voice, copyButton("URLをコピー", location.href, "btn small plain"))), ring);
  // フォーカスのある欄に届いた変更だけは、その欄から離れた時に反映する（移った先が決まってから調べる）
  panel.addEventListener("focusout", () => setTimeout(() => lobby?.update(), 0));

  /* ---------- 通信 ---------- */
  const ended = (title, text) => { clearTimeout(stall); root.replaceChildren(h("main", { class: "glass lost" }, h("h1", {}, title), h("p", {}, text), h("a", { class: "btn gold", href: `${BASE}/` }, "最初の画面へ"))); };
  let retry = 0, socket = null, asked = false, stall = 0;
  async function connect() {
    try { await refresh(); } catch (e) {
      if (e.status === 401) return ended("このURLでは入れません", "URLが途中で切れていないか確かめて、もう一度開いてください。");
      if (e.status === 404) return ended("部屋が見つかりません", "URLを確かめるか、新しい部屋を作ってください。");
      return again();
    }
    const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}${BASE}/ws/rooms/${roomId}${query}`);
    socket = ws; asked = false;
    let alive = true; const beat = setInterval(() => { if (!alive) return ws.close(); alive = false; if (ws.readyState === 1) ws.send("ping"); }, 25000);
    ws.onopen = () => { retry = 0; };
    ws.onmessage = (e) => { alive = true; if (e.data === "pong") return; const m = JSON.parse(e.data); if (m.type === "state") { asked = false; apply(m.view); } };
    ws.onclose = () => { clearInterval(beat); again(); };
  }
  let cut = false;
  function again() { cut = true; status.textContent = "接続が切れました。つなぎ直しています…"; setTimeout(connect, Math.min(15000, 800 * 2 ** retry++)); }

  // 自動で進むはずの場面（AI・練習プログラムの番、公開中）で更新が途絶えたら、問い合わせる。サーバーは、その時に止まった進行も直す。
  // まず WebSocket で聞き、前回の返事がまだなら HTTP で取り直す。つなぎ直している間は connect に任せる
  function watchStall() {
    clearTimeout(stall);
    if (v.phase !== "reveal" && !(v.phase === "bidding" && v.players[v.game.turn].kind !== "human")) return;
    stall = setTimeout(() => {
      if (socket?.readyState === 1 && !asked) { asked = true; socket.send("sync"); }
      else if (!cut) refresh().catch(() => {});
      watchStall();
    }, STALL_MS);
  }

  function apply(next) {
    if (v && next.rev < v.rev) return; // 追い越された古い状態
    // 自分の操作の結果は HTTP と WebSocket の両方で届く。同じものを描き直すと演出が途切れるので飛ばす
    if (v && !cut && next.rev === v.rev && JSON.stringify(next.players) === JSON.stringify(v.players)) return;
    cut = false;
    const prev = v; v = next; watchStall(); render(prev); speak(prev);
    const fresh = v.phase === "bidding" && v.game.round === 1 && !v.game.bids.length;
    if (fresh && (prev ? prev.matchNo !== v.matchNo : v.now - v.stats.matchStartedAt < 2000)) versus();
  }

  /* ---------- 描く ---------- */
  const nameOf = (s) => v.players[s].name;
  function render(prev) {
    const g = v.game, dealt = g && (!prev?.game || prev.matchNo !== v.matchNo || prev.game.round !== g.round), opened = g && v.phase !== "bidding" && prev?.phase === "bidding";
    root.dataset.phase = v.phase;
    status.textContent = v.phase === "lobby" ? "試合前" : v.phase === "match_over" ? "試合終了" : `第${v.matchNo}試合 第${g.round}ラウンド${v.phase === "reveal" ? " 公開中" : ` ${nameOf(g.turn)}の番`}`;
    for (const s of SIDES) drawCorner(s, dealt, opened);
    drawCenter(opened); drawPanel(); drawLog();
  }

  function drawCorner(side, dealt, opened) {
    const p = v.players[side], g = v.game, box = corner[side], last = g?.history.at(-1), over = g && v.phase !== "bidding", mine = role === side;
    const turn = g?.turn === side, bid = g?.bids.filter((b) => b.by === side).at(-1), act = over && last.challenge.by === side ? last.challenge : bid;
    const face = over ? g.bids.at(-1).face : 0, kids = [];
    const pts = g && (v.mode === "dice" ? h("span", { class: "score" }, `残り${g.count[side]}個`) : h("span", { class: "score", role: "img", "aria-label": `${g.score[side]}本` }, [0, 1].map((i) => h("i", { class: i < g.score[side] ? "on" : "" }))));
    kids.push(h("header", {}, beast(side), h("div", {}, h("h2", {}, p.name), h("p", { class: "kind" }, KIND[p.kind], mine && "（あなた）")), pts));
    if (!g) kids.push(h("p", { class: "catch" }, `「${p.summary || p.catch}」`), h("p", { class: "note" }, p.ready ? "準備完了" : p.connected ? "入室しています" : p.kind === "human" ? "まだ入室していません" : "いつでも戦えます"));
    else {
      const dice = g.dice[side] ? g.dice[side].map((d) => die(d, over ? (d === face ? "hit" : "dim") : "")) : Array.from({ length: g.count[side] }, mystery);
      kids.push(h("div", { class: `dice ${dealt ? "roll" : ""} ${opened && !mine && !watching ? "open" : ""}` }, dice));
      const doubt = over && last.challenge.by === side;
      kids.push(h("p", { class: `say ${act ? "" : "empty"}` }, act && h("span", { "aria-hidden": "true" }, "💬 "), act && (doubt ? `ダウト！ ${act.say}` : act.say || bidText(act))));
      if (act?.think) kids.push(h("p", { class: "think" }, h("span", {}, "💭 本音 "), act.think));
      if (act?.auto) kids.push(h("p", { class: "note" }, act.auto.fallback ? `この手は練習プログラムの代打ち（${act.auto.reason}）` : `自動で最低の宣言に変更（${act.auto.reason}）`));
      if (turn) kids.push(h("p", { class: "turn" }, p.kind === "human" ? (mine ? "あなたの番です" : "手を選んでいます") : "考え中"));
    }
    box.classList.toggle("active", !!turn); box.classList.toggle("won", !!over && last.winner === side); fill(box, kids);
  }

  function drawCenter(opened) {
    const g = v.game, last = g?.bids.at(-1); center.classList.toggle("slam", !!opened);
    if (!g) return fill(center,cupScene());
    if (v.phase !== "bidding") {
      const r = g.history.at(-1), slots = Array.from({ length: Math.max(last.count, r.actual) }, (_, i) => (i < r.actual ? die(last.face, i < last.count ? "hit" : "") : emptySlot()));
      return fill(center,h("p", { class: "lab" }, `${nameOf(r.challenge.by)}がダウト！`), h("p", { class: "lab" }, `${nameOf(last.by)}の宣言「${bidText(last)}」 実際は${r.actual}個`), h("div", { class: "slots" }, slots),
        h("p", { class: `verdict ${r.truth ? "true" : "lie"}` }, r.truth ? "本当！" : "ウソ！"), h("p", { class: "winner" }, v.phase === "match_over" ? `${nameOf(g.winner)}の優勝！` : `${nameOf(r.winner)}がこのラウンドを取った`));
    }
    if (!last) return fill(center,h("p", { class: "lab" }, `サイコロは2人で${g.total}個`), h("p", { class: "first" }, `${nameOf(g.turn)}から宣言`));
    fill(center,h("p", { class: "lab" }, `${nameOf(last.by)}の宣言`), h("div", { class: "bid" }, die(last.face), h("span", {}, "が"), h("b", {}, last.count), h("span", {}, "個以上")),
      watching && h("p", { class: `badge ${last.truth ? "true" : "lie"}` }, last.truth ? `本当（場に${last.actual}個ある）` : `ウソ（場には${last.actual}個だけ）`),
      g.odds != null && h("p", { class: "lab" }, watching ? `${nameOf(other(last.by))}から見た、本当の確率 ${percent(g.odds)}` : `あなたの出目から見た、本当の確率 ${percent(g.odds)}`));
  }

  function drawLog() {
    const g = v.game; if (!g) return log.replaceChildren();
    const line = (b) => h("li", { class: b.by }, h("b", {}, nameOf(b.by)), h("span", {}, bidText(b)), "truth" in b && h("em", { class: b.truth ? "true" : "lie" }, b.truth ? "本当" : "ウソ"), b.say && h("q", {}, b.say));
    const doubt = (r) => h("li", { class: r.challenge.by }, h("b", {}, nameOf(r.challenge.by)), h("span", {}, "ダウト！"), h("em", { class: r.truth ? "true" : "lie" }, r.truth ? "本当だった" : "ウソだった"), r.challenge.say && h("q", {}, r.challenge.say));
    const rounds = g.history.map((r) => h("section", {}, h("h3", {}, `第${r.round}ラウンド ${nameOf(r.winner)}の勝ち`), h("ol", {}, r.bids.map(line), doubt(r))));
    if (v.phase === "bidding") rounds.push(h("section", {}, h("h3", {}, `第${g.round}ラウンド`), h("ol", {}, g.bids.length ? g.bids.map(line) : h("li", {}, "宣言を待っています"))));
    log.replaceChildren(h("h2", {}, "闘技場ログ"), ...rounds.reverse());
  }

  /* ---------- 操作欄。入力の途中で消えないよう、中身が変わる時だけ作り直す ---------- */
  function drawPanel() {
    const g = v.game;
    if (v.phase === "lobby") { if (panelKey !== "lobby") { panelKey = "lobby"; lobby = watching ? hostLobby() : playerLobby(); fill(panel, lobby.kids); } return lobby.update(); }
    const key = v.phase === "match_over" ? `over:${v.matchNo}` : v.options ? `move:${v.rev}` : "none";
    if (key === panelKey) return; panelKey = key; lobby = null;
    fill(panel, v.phase === "match_over" ? summary() : v.options ? movePanel(v.options) : []);
  }

  const press = (label, cls, job) => { const b = h("button", { type: "button", class: `btn ${cls}`, onclick: async () => { b.disabled = true; try { await job(); } catch (e) { toast(e.message); } b.disabled = false; } }, label); return b; };

  // 書いたものは少し待って自動で保存し、開始の前には必ず保存し終える。
  // take は変えた項目だけを取り出し、settle(うまく送れたか) は、送れなかった項目を次に送る分へ戻す。送信は1つずつ順番に行う
  function saver(take, settle) {
    let timer = 0, chain = Promise.resolve();
    const send = async () => {
      const body = take(); let ok = false;
      try { if (Object.keys(body).length) await post("config", body); ok = true; } finally { settle(ok); }
      lobby?.update();
    };
    const flush = () => { clearTimeout(timer); return (chain = chain.catch(() => {}).then(send)); };
    return { flush, touch: () => { clearTimeout(timer); timer = setTimeout(() => { if (v.phase === "lobby") flush().catch((e) => toast(e.message)); }, 600); } };
  }

  function playerLobby() {
    const form = fighterForm(role, v.players[role], { title: "あなたの設定", onchange: () => save.touch() }), save = saver(form.take, form.settle);
    const go = press("準備完了", "gold big", async () => { await save.flush(); await post("start"); }), note = h("p", { class: "note" });
    return {
      kids: [form.el, go, note],
      update: () => { form.update(v.players[role]); const ready = v.players[role].ready; go.textContent = ready ? "準備完了しました" : "準備完了"; note.textContent = ready ? `${nameOf(other(role))}の準備を待っています。` : `ルールは「${RULES.find(([m]) => m === v.mode)[1]}」。${RULE_NOTE[v.mode]}`; },
    };
  }

  function hostLobby() {
    const rule = draft({ mode: v.mode }), forms = {};
    for (const s of SIDES) forms[s] = fighterForm(s, v.players[s], { title: s === "blue" ? "プレイヤーA（青）" : "プレイヤーB（赤）", secret: true, onchange: () => save.touch() });
    const save = saver(() => { const body = rule.take(); for (const s of SIDES) { const patch = forms[s].take(); if (Object.keys(patch).length) body[s] = patch; } return body; },
      (ok) => { rule.settle(ok); for (const s of SIDES) forms[s].settle(ok); });
    const ruleNote = h("p", { class: "note" }), ruleBox = choices("ルール", RULES, v.mode, (mode) => { rule.edit({ mode }); ruleNote.textContent = RULE_NOTE[mode]; save.touch(); }), keyNote = !v.aiReady && h("p", { class: "note warn" }, "いまはAIにつながっていません。AIの側は練習プログラムが代わりに戦います。");
    return {
      kids: [press("試合を始める", "gold big", async () => { await save.flush(); await post("start"); }), keyNote, ruleBox, ruleNote, h("div", { class: "versus" }, forms.blue.el, forms.red.el)],
      update: () => {
        for (const s of SIDES) forms[s].update(v.players[s]);
        if (!editing(ruleBox)) { rule.merge(v); choose(ruleBox, rule.now.mode); }
        ruleNote.textContent = RULE_NOTE[rule.now.mode];
      },
    };
  }

  function movePanel(o) {
    const { rev } = v; // この欄を作った時の場面。サーバーは、いまの場面と違う手を受け取らない
    let face = o.low?.face, count = o.low?.count, sending = false;
    const say = h("input", { type: "text", maxlength: 40, placeholder: "ひとこと（なくてもOK）", "aria-label": "相手へのひとこと", autocomplete: "off" }), hint = h("p", { class: "hint" });
    const faces = o.faces.map((f) => h("button", { type: "button", disabled: !f.min, "aria-label": `${f.face}の目`, onclick: () => { face = f.face; count = Math.max(f.min, Math.min(count, o.max)); draw(); } }, die(f.face)));
    const counts = Array.from({ length: o.max }, (_, i) => h("button", { type: "button", onclick: () => { count = i + 1; draw(); } }, `${i + 1}個`));
    // 送っている間は両方のボタンを止める。断られた時や返事が届かなかった時は、いまの場面を取り直す
    const lock = () => { go.disabled = sending || !o.low; no.disabled = sending || !o.canDoubt; };
    const send = async (move) => {
      if (sending) return;
      sending = true; lock();
      try { await post("move", { ...move, say: say.value.trim(), rev }); } catch (e) {
        toast(e.message);
        if (e.status === 409 || !e.status) await refresh().catch(() => {});
      }
      sending = false; lock();
    };
    const button = (label, cls, move) => h("button", { type: "button", class: `btn ${cls} big`, onclick: () => send(move()) }, label);
    const go = button("宣言する！", "gold", () => ({ action: "bid", face, count })), no = button("ダウト！", "danger", () => ({ action: "doubt" }));
    function draw() {
      const f = o.faces.find((x) => x.face === face);
      faces.forEach((b, i) => b.setAttribute("aria-pressed", String(i + 1 === face)));
      counts.forEach((b, i) => { b.disabled = !f || i + 1 < f.min; b.setAttribute("aria-pressed", String(i + 1 === count)); });
      hint.textContent = f ? `「${bidText({ face, count })}」が本当の確率 ${percent(f.odds[count])}（あなたの出目から計算）` : "もう上げられません。ダウトだけが選べます。";
    }
    draw(); lock();
    return [h("h2", {}, "あなたの番"), h("div", { class: "faces", role: "group", "aria-label": "目" }, faces), h("div", { class: "counts", role: "group", "aria-label": "個数" }, counts), hint, say, h("div", { class: "acts" }, go, no)];
  }

  function summary() {
    const g = v.game, s = v.stats, a = s.aiStats, card = (k, x, note) => h("div", {}, h("dt", {}, k), h("dd", {}, x), note && h("dd", { class: "note" }, note));
    const score = v.mode === "dice" ? `残り ${g.count.blue} 対 ${g.count.red}` : `${g.score.blue} 対 ${g.score.red}`;
    return [h("div", { class: `champion ${g.winner}` }, beast(g.winner), h("div", {}, h("h2", {}, `${nameOf(g.winner)}の優勝！`), h("p", {}, score))),
      h("dl", { class: "stats" }, card("試合時間", seconds(s.durationMs)), card("手数", `${s.totalMoves}手`), card("ラウンド", `${s.totalRounds}回`), card("AIの1手の平均", a.avgLatencyMs == null ? "—" : `${(a.avgLatencyMs / 1000).toFixed(1)}秒`, a.calls ? a.model : "AIの呼び出しなし"), card("代打ち", `${a.fallbacks}回`)),
      h("div", { class: "acts" }, press("同じ部屋でもう1試合", "gold big", () => post("rematch")), press("作戦を変えて再戦", "plain big", () => post("rematch", { edit: true })))];
  }

  /* ---------- 入場演出 ---------- */
  function versus() {
    document.querySelector(".vs")?.remove();
    const card = (s) => { const p = v.players[s]; return h("div", { class: `side ${s}` }, beast(s), h("div", {}, h("strong", {}, p.name), h("span", { class: "kind" }, KIND[p.kind]), h("p", {}, `「${p.summary || p.catch}」`))); };
    const box = h("button", { type: "button", class: "vs", "aria-label": `${nameOf("blue")} 対 ${nameOf("red")}。押すと飛ばします`, onclick: () => box.remove() }, card("blue"), h("span", { class: "mark" }, "VS"), card("red"));
    document.body.append(box); setTimeout(() => box.remove(), 2200);
  }

  /* ---------- 読み上げ（Web Speech API） ---------- */
  function toggleVoice() { voiceOn = !voiceOn; voice.textContent = `🔊 読み上げ ${voiceOn ? "ON" : "OFF"}`; voice.setAttribute("aria-pressed", String(voiceOn)); if (voiceOn) utter("読み上げを始めます"); else hush(); }
  // 読み上げは飾りなので、使えない環境や途中の失敗で、画面の更新を止めない
  function hush() { if (canSpeak) try { speechSynthesis.cancel(); } catch { /* 止めるものがない */ } }
  function utter(text, pitch = 1) {
    if (!canSpeak) return;
    try {
      const u = new SpeechSynthesisUtterance(text); u.lang = "ja-JP"; u.rate = 1.15; u.pitch = pitch;
      if (speechSynthesis.pending) speechSynthesis.cancel(); // 試合に遅れないよう、たまった分は捨てる
      speechSynthesis.speak(u);
    } catch { /* 声が出ないだけ */ }
  }
  for (const leaving of ["pagehide", "beforeunload"]) addEventListener(leaving, hush);
  function speak(prev) {
    if (!voiceOn || !prev?.game || !v.game) return;
    const g = v.game, pitch = { blue: 1.25, red: 0.75 };
    if (v.phase !== "bidding" && prev.phase === "bidding") { const r = g.history.at(-1); utter(`ダウト！ ${r.challenge.say}。宣言は、${r.truth ? "本当" : "ウソ"}！ ${nameOf(r.winner)}の${v.phase === "match_over" ? "優勝" : "勝ち"}！`, pitch[r.challenge.by]); }
    else if (v.phase === "bidding" && g.bids.length && (prev.game.round !== g.round || prev.game.bids.length !== g.bids.length)) { const b = g.bids.at(-1); utter(`${b.face}が、${b.count}個！ ${b.say}`, pitch[b.by]); }
  }

  connect();
}
