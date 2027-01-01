// 部屋の画面。サーバーから届く「自分の役割に見えるもの」だけを描く。勝敗や確率の計算はここではしない。
import { KIND, bidText, copyButton, fill, h, percent, seconds, svg, toast } from "./util.js";
import { BASE } from "./base.js";
import { beast, cupScene, die, emptySlot, logo, mystery } from "./art.js";
import { choices, choose, editing, fighterForm } from "./form.js";
import { draft } from "./draft.js";
import { RULES, RULE_NOTE } from "./home.js";
import { live } from "./live.js";
import { qrSvg } from "/qr.js";
import { hitText, split } from "./vote.js";
import { HELLO, LIMITS, TARGET } from "./presets.js";
import { revealPlan } from "./reveal.js";
import { askSound, buzz, clearShow, finale, howto, shout } from "./effects.js";
import { TRICKS, rulesOf } from "./tricks.js";
import { FLOORS, fallOf, shakeOf, sizeOf, swayOf, towerOf } from "./tower.js";
import { createSound } from "/sound.js";
import { createTricks, ruleNotice } from "/tricks.js";
import { crowdBoard, deviceSeat } from "/crowd.js";

const STALL_MS = 8000; // 自動で進むはずの場面で、これだけ更新が来なければ問い合わせる
const AWAY_MS = 60000; // 人の番がこれだけ続いたら、会場の画面に「代わりに1手進める」を出す（画面を閉じた時は、すぐ出す）
// ダウトの後に見せる順番: 0 ダウト！、1 サイコロを開ける、2 数える、3 判定と勝者、4 優勝。実況がその文を読み始めた時か、plan（reveal.js）の時刻に進む。「カップを1つずつ開ける」の時は、1 の間に1つずつ開く
const STAGE = { open: 1, count: 2, verdict: 3, winner: 4 }, END = 4;
const peekKey = "liars-dice:hide-answers"; // 観戦画面で、出目と本当・ウソを開けるまで隠すか
const readPeek = () => { try { return { 1: true, 0: false }[localStorage.getItem(peekKey)] ?? null; } catch { return null; } };
const SIDES = ["blue", "red"], other = (s) => (s === "blue" ? "red" : "blue");
const TITLE = { spectator: "📺 観戦席", blue: "🔵 青の手元", red: "🔴 赤の手元" };

export function enterRoom(root, roomId, role, token) {
  const watching = role === "spectator";
  let v = null, panelKey = "", lobby = null, cut = false, stall = 0, stage = END, stageTimers = [], plan = null, up = 0, slow = -1, sure = 0, chosen = watching ? readPeek() : false, hidden = !!chosen, reading = 0, board = null, seat = "", fated = false;
  // 手元の画面は、この端末の番号を、最初の通信から全部に付ける。部屋は、それを登録してから出目を返す。この端末で開いた観客席では、その試合の間、「ウソ」「本当」を選べなくなる。
  // 一度使った番号は、ページを開いている間、言い続ける（保存できない端末で、通信のたびに別の番号になるのを防ぐ）。保存できない端末の観客席は、「ウソ」「本当」を選べない（/crowd.js の apart）
  // 後から保存できるようになり、同じブラウザの観客席が別の番号を作っていたら、両方を言う。ほかのタブへ移る時と戻った時、ほかのタブが番号を残した時に、すぐ確かめる
  const device = watching ? undefined : deviceSeat({ game: "liars-dice", room: roomId });
  const { connect, post, refresh, nudge, sound, tell, resync } = live({
    root, roomId, role, token, seat: device, apply, onended: () => { clearTimeout(stall); stageTimers.forEach(clearTimeout); audio.end(); board?.close(); for (const [x, name] of checks) x.removeEventListener?.(name, resync); },
    onlost() { cut = true; status.textContent = "接続が切れました。つなぎ直しています…"; },
  });
  const checks = watching ? [] : [[document, "visibilitychange"], [globalThis, "focus"], [globalThis, "storage"]];
  for (const [x, name] of checks) x.addEventListener?.(name, resync);

  /* ---------- 骨組み ---------- */
  const status = h("p", { class: "status", role: "status" }, "接続しています…"), corner = { blue: h("section", { class: "corner blue" }), red: h("section", { class: "corner red" }) };
  const center = h("section", { class: "center" }), panel = h("section", { class: "panel" }), log = h("section", { class: "log" });
  const audio = createSound({ audience: watching, sfx: { base: `${BASE}/sfx/` }, voice: { hello: HELLO, onoff: () => { if (reading) said(); }, onidle: () => said(), get: (line, signal) => sound(line.id, signal) } }), { voice, sfx, bgm } = audio;
  // 読み終わったことを部屋に知らせる（待つ設定の時だけ、部屋が使う）
  function said() { if (reading) tell({ type: "read", rev: reading }); reading = 0; }
  const peek = watching && h("button", { type: "button", class: "btn small plain", onclick: () => {
    // 人が戦っている時は、押し間違いで両者の出目が会場に出ないよう、もう一度押してもらう
    if (hidden && v && SIDES.some((s) => v.players[s].kind === "human") && !sure) { sure = setTimeout(() => { sure = 0; label(); }, 4000); peek.textContent = "👀 もう一度押すと、両者の出目が見えます"; return; }
    clearTimeout(sure); sure = 0; chosen = hidden = !hidden; try { localStorage.setItem(peekKey, hidden ? "1" : "0"); } catch { /* 覚えられないだけ */ } label(); if (v) render(v); } });
  function label() { if (peek && !sure) { peek.textContent = hidden ? "🙈 答えは開けるまで秘密" : "👀 答えを先に表示中"; peek.setAttribute("aria-pressed", String(hidden)); } }
  label();
  const hall = h("div", { class: "hall" }); // 会場の画面に置く、観客の名札
  const blocks = h("div", { class: "tower-blocks", "aria-hidden": "true" }), towerNote = h("p", { class: "lab" }), tower = h("section", { class: "tower", hidden: true }, blocks, towerNote); // ウソの塔。会場の画面だけに置く
  const ring = h("main", { class: "ring" }, corner.blue, center, corner.red, h("div", { class: "desk" }, watching ? tower : [], hall, panel), log);
  root.className = `room ${watching ? "watch" : `mine-${role}`}`;
  root.replaceChildren(h("header", { class: "bar" }, h("a", { href: `${BASE}/`, "aria-label": "最初の画面へ" }, logo("wide")), h("strong", {}, TITLE[role]), status, h("div", { class: "row" }, audio.el, peek || [], copyButton("URLをコピー", location.href, "btn small plain"))), ring);
  // フォーカスのある欄に届いた変更だけは、その欄から離れた時に反映する（移った先が決まってから調べる）
  panel.addEventListener("focusout", () => setTimeout(() => lobby?.update(), 0));

  /* ---------- 通信 ---------- */
  // 自動で進むはずの場面（AI・練習プログラムの番、公開中）で更新が途絶えたら、問い合わせる。サーバーは、その時に止まった進行も直す。
  function watchStall() {
    clearTimeout(stall);
    if (watching && v.phase === "bidding" && v.players[v.game.turn].kind === "human") { const { rev } = v; stall = setTimeout(() => { slow = rev; if (v.rev === rev) drawPanel(); }, AWAY_MS); return; }
    if (v.phase !== "reveal" && !(v.phase === "bidding" && v.players[v.game.turn].kind !== "human")) return;
    stall = setTimeout(() => { nudge(); watchStall(); }, STALL_MS + (v.phase === "reveal" ? planOf().next - 6600 : 0));
  }

  // hold: 観客が選んでいる間。手元の画面には、まだ答えが届いていない（src/view.js）。選び終わると、続きが届く
  const planOf = () => { if (v.hold) return { cups: [], key: -1, at: [], min: [], next: 6600 }; const r = v.game.history.at(-1); return revealPlan({ dice: r.dice, bid: r.bids.at(-1), say: r.challenge.say, tricks: v.tricks }); };
  function apply(next) {
    if (v && next.rev < v.rev) return; // 追い越された古い状態
    // 自分の操作の結果は HTTP と WebSocket の両方で届く。同じものを描き直すと演出が途切れるので飛ばす
    if (v && v.hold !== next.hold && next.hold && next.rev === v.rev) return; // 答えが届いた後に、遅れて届いた伏せた状態
    if (v && !cut && next.rev === v.rev && next.hosted === v.hosted && next.hold === v.hold && JSON.stringify(next.votes) === JSON.stringify(v.votes) && JSON.stringify(next.players) === JSON.stringify(v.players)) return;
    cut = false;
    const prev = v; v = next; watchStall();
    // 選んでいなければ、人が戦う時だけ隠す。会場の画面は、戦っている人からも見えるため
    // 「カップを1つずつ開ける」と「みんなで見破る」の時は、開けるまで必ず隠す
    if (watching) { const veil = !!(v.tricks?.cups || v.tricks?.crowd); hidden = veil || (chosen ?? SIDES.some((s) => v.players[s].kind === "human")); peek.hidden = veil; label(); }
    sit();
    // ダウトから判定までは、順番に見せる。途中から開いた時や、つなぎ直した時は、ダウトからの経過（v.since）の分だけ省いて続きから見せる
    const fresh = !prev || sceneOf(prev) !== sceneOf(v), opening = fresh && (v.phase === "reveal" || v.phase === "match_over");
    if (opening) plan = planOf(); else if (fresh) plan = null;
    const at = opening ? plan.at.map((ms) => ms - v.since) : [], passed = at.filter((ms) => ms <= 0).length, doubted = opening && prev?.phase === "bidding" && v.since < 1000;
    if (fresh) { stageTimers.forEach(clearTimeout); stageTimers = []; stage = opening ? passed : END; up = opening ? plan.cups.filter((x) => x.at <= v.since).length : 0; fated = opening && plan.fate?.at <= v.since; }
    if (prev && (prev.matchNo !== v.matchNo || (prev.game && !v.game))) { clearShow(); sfx.stop(); }
    render(prev); effects(prev, doubted);
    const missed = opening && !doubted; // 途中から見た公開の場面。過ぎた声を、後から読まない
    if (fresh) stageTimers = at.map((ms, i) => ms > 0 && setTimeout(() => show(i + 1), ms)).filter(Boolean).concat(opening ? plan.cups.slice(up).map((x, i, rest) => setTimeout(() => lift(plan.cups.length - rest.length + i), x.at - v.since)) : [])
      .concat(opening && plan.fate && !plan.cups.length && !fated ? setTimeout(() => { fated = true; render(v); sfx.play("open"); }, plan.fate.at - v.since) : []); // まとめて開ける時も、運命のサイコロは後から開ける
    if (opening && prev?.hold && prev.matchNo === v.matchNo && prev.game.round === v.game.round) goOn(prev); else if (missed) voice.hush(); else speak(prev, doubted);
    if (!watching && prev?.game?.round !== v.game?.round) globalThis.scrollTo?.(0, 0); // スマホで下まで動かしていても、次のラウンドは上から見せる
    const start = v.phase === "bidding" && v.game.round === 1 && !v.game.bids.length;
    if (start && (prev ? prev.matchNo !== v.matchNo : v.now - v.stats.matchStartedAt < 2000)) versus();
  }

  // 観客席。会場の画面には名札を並べる。鍵は、観客席を開き直すと変わる。
  // 手元の画面では、この端末で観客席を開いた時に名前を聞き直さないよう、対戦の名前を覚えさせるだけ（番号は、通信のたびに live が送る）
  function sit() {
    if (!v.crowd) return;
    if (!watching) { if (v.game && seat !== v.matchNo) { device(nameOf(role)); resync(); seat = v.matchNo; } return; }
    const key = v.crowd.screen; if (key === seat) return;
    seat = key;
    board?.close(); board = crowdBoard({ game: "liars-dice", room: roomId, key, onview: () => lobby?.update() });
    fill(hall, board.el, board.seats); panelKey = ""; // 試合前の欄の QR コードも作り直す
  }

  const sceneOf = (x) => `${x.matchNo}-${x.game?.round}-${x.phase}-${!!x.hold}`;
  function show(next) {
    if (!v || next <= stage || v.phase === "bidding" || v.phase === "lobby") return;
    if (next === END && v.phase !== "match_over") return; // 優勝の画面は、試合が決まった時だけ
    const from = stage; stage = next; render(v, from < 1);
    for (let i = from + 1; i <= next; i++) reveal(i);
  }

  // i 番目のカップを開ける。次に開けるのが勝負を決める1つなら、BGM を止めてためる
  function lift(i) {
    const x = plan.cups[i], hits = plan.cups.slice(0, i + 1).filter((y) => y.hit).length;
    up = i + 1; render(v); sfx.play("open", { pan: { blue: -0.5, red: 0.5 }[x.side] ?? 0, volume: 0.6 }); if (x.hit) sfx.play("count", { delay: 0.12, rate: 1 + hits * 0.12 });
    if (up === plan.key) { bgm.hush(2.2); sfx.play("drum", { delay: 0.5 }); }
  }

  /* ---------- 効果音と、画面いっぱいの演出 ---------- */
  // 鳴らし分けに使ってよいのは、その場の全員に見えていることだけ。観戦画面の音はプレイヤーにも聞こえるので、出目や本当かどうかでは変えない
  const tied = (g) => (v.mode === "dice" ? Math.min(g.count.blue, g.count.red) === 1 : Math.max(g.score.blue, g.score.red) === TARGET - 1); // あと1回で決まるかもしれない
  function effects(prev, doubted) {
    const g = v.game; if (!prev || !g || prev.rev === v.rev) return;
    if (doubted) {
      const { by } = g.history.at(-1).challenge;
      audio.close(); sfx.stop(); bgm.hush(3); sfx.play("doubt"); sfx.play("drum", { delay: 1.1 }); shout(by, nameOf(by)); return buzz([90, 50, 220]);
    }
    if (v.phase !== "bidding") return;
    if (prev.matchNo !== v.matchNo || prev.game?.round !== g.round) {
      const wait = g.round === 1 ? 3.2 : 0; // 1ラウンド目は、対決の画面が消える頃に振る
      if (g.round === 1) sfx.play("high"); else if (tied(g)) sfx.play("point");
      sfx.play("shake", { delay: wait + (g.round > 1 && tied(g) ? 0.5 : 0) }); sfx.play("slam", { delay: wait + 1.6 });
    } else if (g.bids.length > (prev.game.bids?.length ?? 0)) {
      const high = (b) => b.count * 2 >= g.total;
      sfx.play("bid"); if (high(g.bids.at(-1)) && !g.bids.slice(0, -1).some(high)) sfx.play("high", { delay: 0.15 });
    }
    if (v.options && !prev.options) { audio.close(); sfx.play("turn", { delay: 0.4 }); buzz(60); }
  }
  function reveal(step) {
    const g = v.game, r = g.history.at(-1), won = watching || r.winner === role;
    if (step === 1 && !plan.cups.length) { sfx.stop(); sfx.play("open"); }
    if (step === 2 && !plan.cups.length) for (let i = 0; i < r.actual; i++) sfx.play("count", { delay: i * 0.2, rate: 1 + i * 0.12 });
    if (step === 3) {
      sfx.play(r.truth ? "truth" : "lie"); if (v.mode === "dice") sfx.play("lost", { delay: 0.8 });
      if (!watching) buzz(won ? [60, 40, 60, 40, 200] : 400);
    }
    if (step === END) {
      sfx.play(won ? "champion" : "defeat");
      const score = v.mode === "dice" ? `残り ${g.count.blue} 対 ${g.count.red}` : `${g.score.blue} 対 ${g.score.red}`;
      finale({ side: g.winner, title: watching ? "優勝" : won ? "あなたの優勝！" : "あなたの負け…", name: watching || won ? nameOf(g.winner) : `優勝は ${nameOf(g.winner)}`, score, lost: !won });
    }
  }

  /* ---------- 描く ---------- */
  const nameOf = (s) => v.players[s].name;
  const isOver = () => v.phase === "match_over" && stage === END; // 優勝まで見せ終わった
  // 崖っぷちの側。サーバーは、見せているラウンドの前の勝ち数で決めて渡すので、開けている間に結果は漏れない
  const onEdge = () => (isOver() ? [] : v.edge ?? []);
  function render(prev, opened = false) {
    const g = v.game, dealt = g && (!prev?.game || prev.matchNo !== v.matchNo || prev.game.round !== g.round), slam = stage === 3 && prev === v, ended = isOver();
    root.dataset.phase = v.phase === "match_over" && !ended ? "reveal" : v.phase; // 並びが変わるだけで、決着だと分かってしまうため
    root.dataset.turn = v.options ? "mine" : ""; // 自分の番のスマホでは、操作のボタンを画面の下に固定する
    status.textContent = v.phase === "lobby" ? "試合前" : ended ? "試合終了" : `第${v.matchNo}試合 第${g.round}ラウンド${v.phase !== "bidding" ? " 公開中" : ` ${nameOf(g.turn)}の番`}`;
    for (const s of SIDES) drawCorner(s, dealt, opened);
    drawCenter(slam); if (watching) drawTower(); drawPanel(); if (stage >= 3) drawLog(); // 判定を言うまでは、記録にも出さない
  }

  // ウソの塔。宣言が増えた時だけ積み足す（全部を作り直すと、揺れと崩れる動きが途切れる）。
  // 判定を言うまでは、宣言とサイコロの数だけで描く
  let stack = [], stacked = 0, stackOf = "";
  function drawTower() {
    const g = v.game, r = g && v.phase !== "bidding" ? g.history.at(-1) : null, scene = g ? `${v.matchNo}-${g.round}` : "";
    tower.hidden = !g || !v.tricks?.tower || isOver();
    if (tower.hidden || scene !== stackOf) { stack = []; stacked = 0; stackOf = tower.hidden ? "" : scene; blocks.replaceChildren(); }
    if (tower.hidden) return;
    const list = towerOf({ bids: g.bids, total: sizeOf(g, r) }), top = list.at(-1), told = !!r && stage >= 3, fall = told ? fallOf(r) : null;
    for (const x of list.slice(stacked)) { const el = h("div", { class: `tower-block ${x.by}` }, bidText(x)); stack.push({ el, x }); blocks.append(el); }
    stacked = list.length;
    while (stack.length > FLOORS) stack.shift().el.remove();
    stack.forEach(({ el, x }, i) => el.setAttribute("style", `--i: ${i}; --x: ${Math.round((x.by === "blue" ? -1 : 1) * x.strain * 9)}px`)); // 無理な宣言ほど、言った人の方へずれて積まれる
    blocks.setAttribute("style", `--sway: ${top ? swayOf(top.strain) : 0}deg`);
    tower.dataset.fall = told ? fall ?? "none" : "";
    // 判定の前に「ウソ」の字を出さないよう、画面では「塔」とだけ書く
    towerNote.textContent = !top ? "塔 まだ0段" : `塔 ${list.length}段${told ? (fall ? `${nameOf(fall)}の方へ崩れた！` : "崩れなかった！") : ` 揺れ ${shakeOf(top.strain)}`}`;
  }

  function drawCorner(side, dealt, opened) {
    const p = v.players[side], g = v.game, box = corner[side], last = g?.history.at(-1), over = g && v.phase !== "bidding", mine = role === side;
    const turn = g?.turn === side, bid = g?.bids.filter((b) => b.by === side).at(-1), act = over && last.challenge.by === side ? last.challenge : bid;
    const face = over ? g.bids.at(-1).face : 0, kids = [], told = stage >= 3, closed = !mine && (over ? stage === 0 && (!watching || hidden) : hidden);
    const score = g && g.score[side] - (told || last.winner !== side ? 0 : 1), left = g && g.count[side] + (told || v.hold || v.mode !== "dice" || last.winner === side ? 0 : 1); // 判定を言うまでは、数える前の点
    const fell = over && told && v.mode === "dice" && last.winner !== side; // このラウンドで、サイコロを1個失った
    const pts = g && (v.mode === "dice" ? h("span", { class: `score ${fell ? "fell" : ""}` }, fell && h("b", { class: "minus" }, "−1個"), `残り${left}個`) : h("span", { class: "score", role: "img", "aria-label": `${score}本` }, Array.from({ length: TARGET }, (_, i) => h("i", { class: i < score ? "on" : "" }))));
    const brink = !!g && onEdge().includes(side), laugh = v.shadow?.lie === true && g.bids.at(-1).by === side; // 影が笑うかは、会場の画面だけに届く（src/view.js）
    kids.push(h("header", {}, beast(side, brink), h("div", {}, h("h2", {}, p.name), h("p", { class: "kind" }, KIND[p.kind], mine && "（あなた）")), pts));
    if (brink) kids.push(h("p", { class: "note brink" }, "🔥 崖っぷち！ あと1敗で終わり"));
    if (!g) kids.push(h("p", { class: "catch" }, `「${p.catch}」`), h("p", { class: "note" }, p.ready ? "準備完了" : p.connected ? "入室しています" : p.kind === "human" ? "まだ入室していません" : "いつでも戦えます"));
    else {
      const lifted = over && plan?.cups.length ? new Set(plan.cups.slice(0, up).filter((x) => x.side === side).map((x) => x.i)) : null; // 1つずつ開ける時の、開いたカップ
      const dice = g.dice[side] ? g.dice[side].map((d, i) => ((lifted ? !mine && !lifted.has(i) : closed) ? mystery() : die(d, over && (lifted ? lifted.has(i) : stage > 1) ? (d === face ? "hit" : "dim") : ""))) : Array.from({ length: g.count[side] }, mystery);
      kids.push(h("div", { class: `dice ${dealt ? "roll" : ""} ${opened && !mine && (!watching || hidden) ? "open" : ""} ${fell ? "fell" : ""}` }, dice));
      const doubt = over && last.challenge.by === side;
      kids.push(h("p", { class: `say ${act ? "" : "empty"}` }, act && h("span", { "aria-hidden": "true" }, "💬 "), act && (doubt ? `ダウト！ ${act.say}` : act.say || bidText(act))));
      if (act?.think && (!hidden || (over && told))) kids.push(h("p", { class: "think" }, h("span", {}, "💭 本音 "), act.think));
      if (act?.auto) kids.push(h("p", { class: "note" }, act.auto.fallback ? `この手は練習プログラムの代打ち（${act.auto.reason}）` : `自動で最低の宣言に変更（${act.auto.reason}）`));
      if (turn) kids.push(h("p", { class: "turn" }, p.kind === "human" ? (mine ? "あなたの番です" : "手を選んでいます") : "考え中"));
      if (v.shadow) kids.push(h("div", { class: `shade ${laugh ? "laugh" : ""}` }, laugh && h("span", {}, "影「クククッ…」"), beast(side)));
    }
    box.classList.toggle("cornered", brink); box.classList.toggle("active", !!turn); box.classList.toggle("won", !!over && told && last.winner === side); fill(box, kids);
  }

  function drawCenter(slam) {
    const g = v.game, last = g?.bids.at(-1); center.classList.toggle("slam", !!slam);
    if (!g) return fill(center,cupScene());
    const showdown = onEdge().length === 2 && h("p", { class: "showdown" }, "⚔️ 最終決戦"); // 両方があと1敗。画面では、いちばん上に出す
    // 運命のサイコロ。最後に開けるので、それまでは伏せておく
    const shown = g.fate && v.phase !== "bidding" && (plan.cups.length ? up === plan.cups.length : stage > 1 || (stage === 1 && fated));
    const fate = g.fate && h("div", { class: "fate" }, h("span", {}, "運命のサイコロ"), shown ? die(g.fate.value, g.fate.value === last.face ? "hit" : "dim") : mystery());
    if (v.phase !== "bidding") {
      const r = g.history.at(-1), counted = stage > 1, hold = stage < 3, found = counted ? r.actual : plan.cups.slice(0, up).filter((x) => x.hit).length, left = last.count - found, slots = Array.from({ length: Math.max(last.count, found) }, (_, i) => (i < found ?die(last.face, i < last.count ? "hit" : "") : emptySlot()));
      const mine = !watching && !hold && h("p", { class: `outcome ${r.winner === role ? "won" : "beaten"}` }, r.winner === role ? "あなたの勝ち！" : "あなたの負け…");
      return fill(center,h("p", { class: "lab" }, `${nameOf(r.challenge.by)}がダウト！`), h("p", { class: "lab" }, `${nameOf(last.by)}の宣言「${bidText(last)}」${counted ? ` 実際は${r.actual}個` : ""}`), h("div", { class: "slots" }, slots), fate,
        r.asked && stage === 0 && h("p", { class: "lab" }, "観客の「ウソ」「本当」がそろってから開けます"),
        hold && stage === 1 && plan.cups.length && left > 0 && up <= plan.key && h("p", { class: "lab" }, up === plan.cups.length - 1 ? "最後の1個！" : `あと${left}個で「本当」`),
        hold ? h("p", { class: "verdict hold" }, "？") : h("p", { class: `verdict ${r.truth ? "true" : "lie"}` }, r.truth ? "本当！" : "ウソ！"), hold ? h("p", { class: "winner hold" }, "？") : h("p", { class: "winner" }, v.phase === "match_over" && stage === END ? `${nameOf(g.winner)}の優勝！` : `${nameOf(r.winner)}がこのラウンドを取った`), mine, showdown);
    }
    if (!last) return fill(center,h("p", { class: "lab" }, g.fate ? `サイコロは、運命のサイコロを入れて${g.total}個` : `サイコロは2人で${g.total}個`), fate, h("p", { class: "first" }, `${nameOf(g.turn)}から宣言`), showdown);
    fill(center,h("p", { class: "lab" }, `${nameOf(last.by)}の宣言`), h("div", { class: "bid" }, die(last.face), h("span", {}, "が"), h("b", {}, last.count), h("span", {}, "個以上")), fate,
      watching && !hidden && "truth" in last && h("p", { class: `badge ${last.truth ? "true" : "lie"}` }, last.truth ? `本当（場に${last.actual}個ある）` : `ウソ（場には${last.actual}個だけ）`),
      g.odds != null && !hidden && h("p", { class: "lab" }, watching ? `${nameOf(other(last.by))}から見た、本当の確率 ${percent(g.odds)}` : `相手の宣言が本当の見込みは ${percent(g.odds)}`), showdown);
  }

  function drawLog() {
    const g = v.game; if (!g) return log.replaceChildren();
    const line = (now) => (b) => h("li", { class: b.by }, h("b", {}, nameOf(b.by)), h("span", {}, bidText(b)), "truth" in b && !(hidden && now) && h("em", { class: b.truth ? "true" : "lie" }, b.truth ? "本当" : "ウソ"), b.say && h("q", {}, b.say));
    const doubt = (r) => h("li", { class: r.challenge.by }, h("b", {}, nameOf(r.challenge.by)), h("span", {}, "ダウト！"), h("em", { class: r.truth ? "true" : "lie" }, r.truth ? "本当だった" : "ウソだった"), r.challenge.say && h("q", {}, r.challenge.say));
    const rounds = g.history.map((r) => h("section", {}, h("h3", {}, `第${r.round}ラウンド ${nameOf(r.winner)}の勝ち`), h("ol", {}, r.bids.map(line(false)), doubt(r))));
    if (v.phase === "bidding") rounds.push(h("section", {}, h("h3", {}, `第${g.round}ラウンド`), h("ol", {}, g.bids.length ? g.bids.map(line(true)) : h("li", {}, "宣言を待っています"))));
    log.replaceChildren(h("h2", {}, "闘技場ログ"), ...rounds.reverse());
  }

  /* ---------- 操作欄。入力の途中で消えないよう、中身が変わる時だけ作り直す ---------- */
  function drawPanel() {
    const g = v.game;
    if (v.phase === "lobby") { if (panelKey !== "lobby") { panelKey = "lobby"; lobby = watching ? hostLobby() : playerLobby(); fill(panel, lobby.kids); } return lobby.update(); }
    const guessed = watching && v.votes.total > 0, tally = watching ? `${v.votes.blue}-${v.votes.red}` : ""; // 観客の予想。締め切りが観客席に遅れて届くと、試合中や、優勝を出した後に変わる
    const away = watching && v.phase === "bidding" && v.players[g.turn].kind === "human" && (!v.players[g.turn].connected || slow === v.rev);
    const done = v.phase === "match_over" && stage === END, key = done ? `over:${v.matchNo}:${v.hosted}:${!!v.best}:${tally}` : away ? `away:${v.rev}` : v.options ? `move:${v.rev}` : guessed ? `votes:${v.matchNo}:${tally}` : "none";
    if (key === panelKey) return; panelKey = key; lobby = null;
    const { rev } = v;
    fill(panel, done ? summary() : away ? [h("p", { class: "note" }, `${nameOf(g.turn)}の手を待っています。同じURLを開き直せば、続きから遊べます。`), press("練習プログラムが代わりに1手進める", "small plain", () => post("standin", { rev }))] : v.options ? movePanel(v.options) : guessed ? [h("h2", {}, `会場の予想（${v.votes.total}人）`), split(v.votes, nameOf)] : []);
  }

  // 試合前の観戦画面に出す、観客の予想の入口。スクリーンに映せば、スマホで読み取って参加できる
  function voteGate() {
    const url = `${location.origin}${BASE}/r/${roomId}/vote`, now = h("div", { class: "now" });
    // 観客席がある部屋では、QR コードを観客席の1つだけにする。予想も、そこで受け付ける
    if (board) {
      const el = h("section", { class: "gate" }, board.join, h("div", {}, h("h2", {}, "🙋 どちらが勝つ？ 予想受付中"), h("p", { class: "note" }, "試合を始めると締め切ります。"), now, copyButton("観客用URLをコピー", url, "btn small plain")));
      return { el, update: () => { const { blue = 0, red = 0 } = board.view()?.stay?.counts ?? {}, total = blue + red; fill(now, h("p", {}, `${total}人が予想`), total > 0 && split({ blue, red, total }, nameOf)); } };
    }
    let code = null; try { code = svg(qrSvg(url)); } catch { /* URL が長すぎて QR にできない時は、コピーのボタンだけにする */ }
    const el = h("section", { class: "gate" }, code, h("div", {}, h("h2", {}, "🙋 どちらが勝つ？ 予想受付中"),
      h("p", { class: "note" }, `${code ? "QRコードをスマホで読み取ると" : "下のURLを配ると、スマホで"}予想できます。試合を始めると締め切ります。`), now, copyButton("予想用URLをコピー", url, "btn small plain")));
    return { el, update: () => fill(now, h("p", {}, `${v.votes.total}人が予想`), v.votes.total > 0 && split(v.votes, nameOf)) };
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

  // ルールの変わる仕掛けがオンの時だけ、試合の前に知らせる
  function ruleBoard() { const el = h("div"); let key = ""; return { el, update(tricks) { const now = JSON.stringify(tricks); if (now === key) return; key = now; const x = ruleNotice(TRICKS, tricks); el.hidden = !x; fill(el, x); } }; }

  function playerLobby() {
    const special = ruleBoard();
    const form = fighterForm(role, v.players[role], { title: "あなたの設定", onchange: () => save.touch() }), save = saver(form.take, form.settle);
    const go = press("準備完了", "gold big", async () => { const seen = rulesOf(v.mode, v.tricks); await save.flush(); await post("start", { seen }); }), note = h("p", { class: "note" });
    return {
      kids: [askSound(sfx), special.el, form.el, h("div", { class: "ready" }, go, note), howto()],
      update: () => { special.update(v.tricks); form.update(v.players[role]); const ready = v.players[role].ready; go.textContent = ready ? "準備完了しました" : "準備完了"; note.textContent = ready ? (v.hosted ? "会場の画面で、試合が始まるのを待っています。" : `${nameOf(other(role))}の準備を待っています。`) : `ルールは「${RULES.find(([m]) => m === v.mode)[1]}」。${RULE_NOTE[v.mode]}`; },
    };
  }

  function hostLobby() {
    const rule = draft({ mode: v.mode, tricks: v.tricks }), forms = {}, gate = voteGate(), special = ruleBoard();
    const tricks = createTricks({ list: TRICKS, value: v.tricks, key: "liars-dice", onchange: () => { rule.edit({ tricks: tricks.value() }); save.touch(); } });
    for (const s of SIDES) forms[s] = fighterForm(s, v.players[s], { title: s === "blue" ? "プレイヤーA（青）" : "プレイヤーB（赤）", secret: true, onchange: () => save.touch() });
    const save = saver(() => { const body = rule.take(); for (const s of SIDES) { const patch = forms[s].take(); if (Object.keys(patch).length) body[s] = patch; } return body; },
      (ok) => { rule.settle(ok); for (const s of SIDES) forms[s].settle(ok); });
    const ruleNote = h("p", { class: "note" }), ruleBox = choices("ルール", RULES, v.mode, (mode) => { rule.edit({ mode }); ruleNote.textContent = RULE_NOTE[mode]; save.touch(); }), keyNote = !v.aiReady && h("p", { class: "note warn" }, "いまはAIにつながっていません。AIの側は練習プログラムが代わりに戦います。");
    return {
      kids: [press("試合を始める", "gold big", async () => { await save.flush(); await post("start"); }), keyNote, special.el, gate.el, ruleBox, ruleNote, tricks.el, h("div", { class: "versus" }, forms.blue.el, forms.red.el)],
      update: () => {
        gate.update();
        for (const s of SIDES) forms[s].update(v.players[s]);
        rule.merge(v, (k) => k === "mode" && editing(ruleBox)); tricks.update(rule.now.tricks); special.update(rule.now.tricks);
        if (!editing(ruleBox)) choose(ruleBox, rule.now.mode);
        ruleNote.textContent = RULE_NOTE[rule.now.mode];
      },
    };
  }

  function movePanel(o) {
    const { rev } = v; // この欄を作った時の場面。サーバーは、いまの場面と違う手を受け取らない
    let face = o.low?.face, count = o.low?.count, sending = false;
    const say = h("input", { type: "text", maxlength: LIMITS.say, placeholder: "ひとこと（なくてもOK）", "aria-label": "相手へのひとこと", autocomplete: "off" }), hint = h("p", { class: "hint" });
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
      hint.textContent = f ? `あなたが「${bidText({ face, count })}」と言うと、本当の見込みは ${percent(f.odds[count])}` : "もう上げられません。ダウトだけが選べます。";
    }
    draw(); lock();
    return [h("h2", {}, "あなたの番"), h("div", { class: "faces", role: "group", "aria-label": "目" }, faces), h("div", { class: "counts", role: "group", "aria-label": "個数" }, counts), hint, say, h("div", { class: "acts" }, go, no)];
  }

  function summary() {
    const g = v.game, s = v.stats, a = s.aiStats, card = (k, x, note) => h("div", {}, h("dt", {}, k), h("dd", {}, x), note && h("dd", { class: "note" }, note));
    const score = v.mode === "dice" ? `残り ${g.count.blue} 対 ${g.count.red}` : `${g.score.blue} 対 ${g.score.red}`;
    const next = press(watching ? "次の試合へ" : "設定を変えて再戦", watching ? "gold big" : "plain big", () => post("rematch", { edit: true })), now = press(watching ? "すぐもう1試合" : "もう1試合", watching ? "plain big" : "gold big", () => post("rematch"));
    return [h("div", { class: `champion ${g.winner}` }, beast(g.winner), h("div", {}, h("h2", {}, watching ? `${nameOf(g.winner)}の優勝！` : g.winner === role ? "あなたの優勝！" : "あなたの負け…"), !watching && g.winner !== role && h("p", {}, `優勝は ${nameOf(g.winner)}`), h("p", {}, score))),
      !watching && v.hosted ? h("p", { class: "note" }, "次の試合は、会場の画面から始まります。") : h("div", { class: "acts" }, watching ? [now, next] : [next, now]),
      watching && h("p", { class: "note" }, "「次の試合へ」は試合前の画面に戻り、観客の予想を受け付けます。「すぐもう1試合」は予想なしで始まります。"),
      watching && v.votes.total > 0 && h("section", { class: "guess" }, h("h2", {}, "会場の予想"), h("p", {}, hitText(v.votes)), split(v.votes, nameOf)),
      watching && v.best?.length > 0 && h("section", { class: "guess" }, h("h2", {}, "今日いちばん見破った人"), h("ol", {}, v.best.map((x) => h("li", {}, `${x.name} ${x.score}点${x.best > 1 ? `（最高${x.best}連続）` : ""}`)))),
      h("dl", { class: "stats" }, card("試合時間", seconds(s.durationMs)), card("手数", `${s.totalMoves}手`), card("ラウンド", `${s.totalRounds}回`), watching && a.calls > 0 && card("AIが考えた時間（1手の平均）", a.avgLatencyMs == null ? "—" : `${(a.avgLatencyMs / 1000).toFixed(1)}秒`, a.model), watching && a.fallbacks > 0 && card("AIの代わりに練習プログラムが指した手", `${a.fallbacks}回`)),
    ];
  }

  /* ---------- 入場演出 ---------- */
  function versus() {
    clearShow();
    const card = (s) => { const p = v.players[s]; return h("div", { class: `side ${s}` }, beast(s), h("div", {}, h("strong", {}, p.name), h("span", { class: "kind" }, KIND[p.kind]), h("p", {}, `「${p.catch}」`))); };
    const box = h("button", { type: "button", class: "vs", "aria-label": `${nameOf("blue")} 対 ${nameOf("red")}。押すと飛ばします`, onclick: () => box.remove() }, card("blue"), h("span", { class: "mark" }, "VS"), card("red"));
    document.body.append(box); setTimeout(() => box.remove(), 3400);
  }

  /* ---------- 読み上げ（共通の部品 /voice.js） ---------- */
  // 読む文はサーバーが決める（src/lines.js）。新しい場面になった時だけ読み、途中から開いた時に、前の場面は読まない
  // ダウトは、いまの声を止めて割り込む
  function speak(prev, doubted) {
    const scene = v.lines?.[0]?.id;
    if (prev && (prev.matchNo !== v.matchNo || (prev.game && !v.game))) voice.hush(); // 前の試合の声を、次の試合や設定の画面に残さない
    if (prev && v.lines?.length && v.lines[0].id !== prev.lines?.[0]?.id) {
      const from = Date.now(), sooner = (step) => { if (step && watching) stageTimers.push(setTimeout(() => show(step), Math.max(0, plan.min[step - 1] - (Date.now() - from)))); };
      const done = doubted && plan.cups.at(-1)?.at, hold = (line) => (done && /-count$/.test(line.id) ? { ...line, after: done + 300 } : line); // 最後のカップを開ける前に、声が数を言わないようにする
      const loud = voice.play(v.lines.map(hold), { cut: doubted, onstart: (line) => { if (doubted && v.lines[0]?.id === scene) sooner(STAGE[line.id.split("-").at(-1)]); } });
      if (loud && v.waits) { reading = v.rev; tell({ type: "reading", rev: v.rev }); }
    }
  }

  // 観客が選び終わって、答えが届いた。新しく届いた文を、画面に出る時刻に合わせて、読んでいる文の後ろへ足す
  function goOn(prev) {
    const read = new Set(prev.lines.map((x) => x.id));
    voice.play(v.lines.filter((x) => !read.has(x.id)).map((x) => ({ ...x, after: Math.max(0, plan.at[STAGE[x.id.split("-").at(-1)] - 1] - v.since) })), { more: true });
  }

  connect();
}
