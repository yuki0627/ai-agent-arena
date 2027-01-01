// 部屋の画面。接続を保ち、試合前（説明・作戦）、試合中、結果の3つを切り替える。
import { createAir } from "./air.js";
import { answerBox, answerShow } from "./answer.js";
import { BASE } from "./base.js";
import { Control } from "./control.js";
import { council } from "./council.js";
import { endingOf, trace } from "./ending.js";
import { choices, deskField, nameField, strategyField, timeField } from "./form.js";
import { afterParty, foyer } from "./foyer.js";
import { guide } from "./guide.js";
import { aloneKey, goKey, linksKey } from "./home.js";
import { hud, leftOf } from "./hud.js";
import { againLabel, rivalOf, wanted } from "./ladder.js";
import { AHEAD, goesBack, waits } from "./late.js";
import { LETTERS, inked } from "./letters.js";
import { planCard } from "./plan-card.js";
import { seats } from "./seats.js";
import { createSounds } from "./sounds.js";
import { Stage } from "./stage.js";
import { resultCard, titleOf } from "./result.js";
import { KIND, KIND_HINT, SIDE_NAME, api, copyButton, fill, h, toast } from "./util.js";
import { TRICKS } from "./tricks.js";
import { passHeader } from "/pass.js";
import { createSound } from "/sound.js";
import { COUNCIL } from "./shared/council.js";
import { createTricks, ruleNotice } from "/tricks.js";
import { SIDES, other } from "./shared/rules.js";

const LOST = "つなぎ直しています…";

export function enterRoom(root, roomId, role, token) {
  const me = role === "spectator" ? null : role, call = (action, body = {}) => api(`${BASE}/api/rooms/${roomId}/${action}`, { body, token, extra: action === "config" ? passHeader() : {} }); // 重い設定へ変えると、増えた分を数えるので、会場用の合言葉を付ける
  const act = async (button, work) => { button.disabled = true; try { await work(); } catch (e) { toast(e.message); } button.disabled = false; };
  let view = null, screen = null, ws = null, retry = 0, waiting = 0, checking = 0, over = false, ending = 0, second = 99, heard = 0, gap = false, taught = false; // gap: 切れてから、まだ試合の場面が届いていない。 taught: 一度でも兵士を動かした（手本はもう出さない）
  let alone = false; try { alone = !!sessionStorage.getItem(aloneKey(roomId)); } catch { /* 覚えていなければ、音は押すまで出さない */ }
  const air = createAir(), audio = createSound({ audience: !me || alone, sfx: { base: `${BASE}/sfx/`, synth: air.synth }, bgm: { track: "fight" }, voice: { get: (line, signal) => fetch(`${BASE}/api/rooms/${roomId}/voice/${line.id}`, { signal, cache: "no-store", headers: { authorization: `Bearer ${token}` } }) } });
  const { voice, sfx, bgm } = audio, sounds = createSounds(sfx);

  const box = h("div", { class: "stage" }), panel = h("main", { class: "panel" }), count = h("div", { class: "countdown", hidden: true, role: "status" }), link = h("p", { class: "link-lost", hidden: true, role: "status" }, LOST), laying = h("p", { class: "laying", hidden: true, role: "status" }, "戦場を読み込んでいます…");
  let stage;
  const stop = (title, text) => { over = true; audio.end(); root.className = "home"; fill(root, h("main", { class: "paper lost" }, h("h1", {}, title), h("p", {}, text), h("a", { class: "btn go", href: `${BASE}/` }, "最初の画面へ"))); };
  try { stage = new Stage(box, me, sounds); } catch { return stop("戦場を表示できません", "この端末かブラウザでは、3Dの表示（WebGL）を使えません。別のブラウザで開いてください。"); }
  const steps = new Set(); // 絵に合わせて、出すのを待っている物
  const drop = () => { for (const s of steps) if (!s.keep) { clearTimeout(s.id); steps.delete(s); } }; // 決着の文（keep）のほかは、出すのをやめる
  let closing = false; // 決着の文を出し始めた。次の試合まで、つなぎ直しでは止めない
  const hush = () => { closing = false; clearTimeout(ending); for (const s of steps) clearTimeout(s.id); steps.clear(); voice.hush(); };
  const cutOff = () => { drop(); if (!closing && view?.phase !== "over" && ![...steps].some((s) => s.keep)) voice.hush(); }; // 通信が切れた時。もう届いた決着の音と声は、最後まで出す
  const H = hud({ me, sounds, onarm: (t) => control.arm(t) }), send = (cmd) => { if (ws?.readyState === 1) ws.send(JSON.stringify(cmd)); };
  const C = council({ me, send }); let resting = false, called = 0; // 作戦タイムの画面。resting: サーバーの試合が止まっている ／ called: 知らせを出した回
  const ahead = () => (view?.strategyTime ? COUNCIL.show : AHEAD); // 観戦の画面を遅らせる秒数。作戦タイムのある試合では、止まった戦場の上で両方の読みを読めるよう、長くする
  let asked = []; // 返事を待っている、移動の命令の兵士（送った順）
  const control = me && new Control(stage, { send: (cmd) => { send(cmd); if (cmd.type === "move") asked.push({ id: cmd.id, at: performance.now() }); }, onarm: (t) => H.arm(t), stock: () => stage.last?.items[me] ?? {}, onmiss: (why) => { if (!stage.lesson) H.say(why ?? "敵を押すと狙い撃ち、自分の兵士を引っぱると移動", why ? "warn" : ""); } });
  root.className = `room ${role}`;
  let opening = null, lifting = 0; // opening: 戦場が描けるまで見せておく、入口の絵。描けたら、机へ寄りながら消える
  const cover = () => { // 部屋を開いた時と、試合が始まるたびに掛ける。黒い画面を見せない
    if (opening && !opening.classList.contains("gone")) return; // まだ掛かっている
    clearTimeout(lifting); opening?.remove(); box.after((opening = h("div", { class: "opening", "aria-hidden": "true" })));
    stage.onopen = () => { opening.classList.add("gone"); lifting = setTimeout(() => opening.remove(), 1200); };
  };
  const corner = h("div", { class: "corner" }); // 観戦の画面のすみ。試合が始まっても、最初の1人が倒れるまでは、参加用のQRコードを出しておく
  fill(root, box, H.top, H.shout, H.bottom, count, h("p", { class: "again" }, "もう一度"), h("button", { type: "button", class: "btn skip" }, "結果へ"), corner, C.el, laying, link, panel, h("div", { class: "sounds" }, audio.el)); // 音のボタンは、どの場面でも押せるよう、いちばん上に置く
  cover(); inked(LETTERS); // 題字の字は、使う前に全部そろえる
  // 決着の場面は、画面のどこかを押すと結果まで飛ばせる。出始めの1秒は、操作していた指が当たるので効かない
  root.addEventListener("pointerdown", (e) => { const f = stage.finale; if (f && f.step < 3 && (f.step > 0 || f.t > 1) && !e.target.closest(".sounds")) f.finish(); });
  // 結果の画面で開き直した時は、戦場と兵士の絵が届いてから、結果の紙の後ろに旗と兵士を出す
  const flagUp = () => { if (view?.phase === "over" && root.dataset.scene === "card" && stage.ready && !stage.waiting && !stage.units.size && screen?.winner) stage.show("end", { ...screen, short: true, say() {}, done() {} }); };
  stage.onlay = () => { laying.hidden = !(stage.waiting && view?.phase === "playing"); flagUp(); }; // 戦場の絵が届くまでは、幕を下ろして操作も止める
  // 推しの名札と声援の吹き出しを重ねない所。測ると画面の組み直しが起きるので、0.2秒ごとにまとめて測る
  let covers = [], coversAt = -999; stage.covers = () => {
    const now = performance.now(); if (now - coversAt < 200) return covers; coversAt = now;
    return (covers = [...root.querySelectorAll(".score, .share, .kills li, .act.show, .shout.show > *, .corner .seats, .caption:not([hidden]), .foyer .paper, .foyer .today, .foyer .crowd-join, .foyer .crowd-board")].filter((e) => e.checkVisibility?.({ visibilityProperty: true, opacityProperty: true }) ?? true).map((e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; }).filter((r) => r[2] && r[3]));
  };
  new ResizeObserver(() => { stage.brim = H.top.querySelector(".share").getBoundingClientRect().bottom; root.style.setProperty("--brim", `${stage.brim}px`); }).observe(H.top.querySelector(".score"));
  let standing = 0; // いま残っている、両軍の兵士の数
  stage.onevent = (name, e) => H.event(name, e, stage);
  stage.onframe = (f) => {
    if (view?.phase === "lobby") return; // 準備の間に、机へ並べた兵士（foyer.js）
    const n = f.units.filter((u) => u[8] > 0).length; if (n !== standing) { standing = n; bgm.level(n > 8 ? 0.55 : n > 5 ? 0.7 : n > 3 ? 0.85 : 1); } // 残りの人数が減るほど、BGM を大きくしていく
    H.frame(f, stage);
    root.classList.toggle("close", stage.director.reel.busy(f.t, 0.4)); // close: 倒れる所へ寄っている。作戦の札を引っこめる
  };
  stage.load().then(flagUp).catch(() => toast("戦場を読み込めませんでした。通信を確認して、開き直してください"));

  /* ---------- 接続 ---------- */
  function connect() {
    // 鍵は URL に載せず、WebSocket のサブプロトコルで渡す
    clearTimeout(waiting); cutOff(); asked = [];
    const s = (ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}${BASE}/ws/rooms/${roomId}`, ["kijo", `t.${token}`]));
    s.onopen = () => { if (s === ws) { retry = 0; link.hidden = true; C.relink?.(); } }; // 切れる直前に出した命令が届いていなければ、もう一度出せるようにする
    s.onmessage = (e) => { if (s !== ws) return; if (e.data === "pong") clearTimeout(checking); else arrive(JSON.parse(e.data)); };
    s.onclose = () => { if (s === ws) lost(); };
  }
  const late = new Set(); // 遅らせて出すのを待っている物（late.js）
 let cameAt = 0; // cameAt: いまの状態が届いた時刻（遅らせて出す前の、本当の時刻）
  function arrive(m) {
    if (m.type === "frame" && m.t > 0) heard = performance.now(); else if (m.type === "state") { heard = 0; m.at = performance.now(); } // 試合が終わった後は、場面が届かなくても切れたとは言わない。at は、届いた時刻
    if (m.type === "council") { m.at = performance.now(); resting = m.open; if (heard) heard = m.at; if (!me) C.reveal(m); } // そろった読みは、遅らせずに、まだ止まっている戦場の上に出す
    if (!waits(m, { me, playing: view?.phase === "playing", queued: late.size > 0, last: stage.last })) return receive(m);
    if (m.type === "frame") stage.foresee(m);
    const wait = { keep: m.type === "say" && !!m.cut, id: setTimeout(() => { late.delete(wait); receive(m); }, ahead() * 1000) };
    late.add(wait);
  }
  setInterval(() => { if (!over && view) air.tick(sfx, view.desk.now); }, 250);
  // 電波が悪い時は、切れたと分かるまで時間がかかる。試合の場面が届かなくなったら、先に知らせる
  // 相手の通信が切れた時も、急に動かなくなった理由が分かるように出す
  let goneAt = 0; // 相手の通信が切れたと知った時刻
  setInterval(() => {
    if (over || ws?.readyState !== 1) return void (link.textContent = LOST);
    const mine = view?.phase === "playing" && heard && !resting && performance.now() - heard > 1500, foe = view?.phase === "playing" && me && view.sides[other(me)], gone = foe && foe.kind === "human" && !foe.here;
    if (!gone) goneAt = 0; else goneAt ||= performance.now();
    const tell = gone && performance.now() - goneAt < 5000; // 試合は続くので、戦場をずっとは隠さない
    link.textContent = !mine && tell ? "相手の通信が切れました。試合は続いています" : LOST; link.hidden = !mine && !tell;
  }, 500);
  function lost() { cutOff(); gap = true; for (const x of late) if (!x.keep) { clearTimeout(x.id); late.delete(x); } /* もう届いた決着の文は、切れても出す */ stage.director.reel.clear(); if (over) return; link.hidden = !view; clearTimeout(waiting); waiting = setTimeout(connect, Math.min(8000, 500 * 2 ** retry++)); }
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
  document.addEventListener("visibilitychange", () => { if (document.hidden) air.leave(sfx); else probe(3000); });
  for (const name of ["pageshow", "online"]) addEventListener(name, () => probe(3000));

  // 絵は、届いた場面を少し遅らせて描いている。見出し・字幕・声は、その出来事が描かれた後に出す（先に出すと、倒れる前に結果が分かる）
  // drawn() は、その出来事を描き終えたか。keep は、場面を飛ばした時も出す物（決着の文）。ほかは、飛ばした場面と一緒に捨てる
  function inStep(work, { keep = false, drawn, t } = {}) {
    if (document.hidden) { if (keep) work(); return; }
    const due = t ?? stage.last?.t ?? 0, until = performance.now() + 3000, wait = { id: 0, keep }, run = () => { steps.delete(wait); work(); };
    if (!keep && !drawn && due <= stage.skipped) return; // 飛ばした場面の出来事
    drawn ??= () => stage.at >= due;
    const look = () => {
      if (drawn() || stage.finale?.step > 0) wait.id = setTimeout(run, 60);
      else if (performance.now() < until) wait.id = setTimeout(look, 30);
      else if (keep) run(); else steps.delete(wait);
    };
    steps.add(wait); look();
  }
  stage.onskip = drop; stage.onlast = () => H.caption(null); // 決着の一発へ寄る絵に、前の字幕を残さない

  // 実況。字幕と声、流れの変わり目の大きな文字
  function told(m) {
    const speak = () => { voice.play(m.lines, { cut: !!m.quick }); H.caption(m.lines[0], !!m.cut); };
    if (/-(last|duel|flip)-/.test(m.lines[0].id)) { sounds.play("alert"); bgm.level(1); } // 残りひとりなどの山場は、BGM も大きくする
    H.turn(m.lines[0].id);
    if (!m.cut) return stage.closing ? null : speak(); // 決着の一発へ寄ってからは、決着の文のほかは出さない
    // 決着。いまの声を止め、大きな一打を聞かせてから読む（声の間は、効果音が小さくなるため）
    hush(); closing = true; H.caption(null); bgm.hush(2.2); sounds.finish(); ending = setTimeout(speak, 1100);
  }

  // 作戦タイムが始まった・続いている・終わった。戦場の絵も、同じ所で止める
  function councilTime(m) {
    stage.held = m.open;
    if (!m.open) return C.close(m);
    C.open(m, m.at + m.left + (me ? 0 : ahead() * 1000));
    if (called === m.no) return;
    called = m.no; if (m.no > 1) sounds.play("alert"); // 1回目は、開始の合図と重なるので鳴らさない
  }

  function receive(m) {
    if (m.type === "council") return councilTime(m);
    if (m.type === "state") { cameAt = m.at; return show(m.view); }
    if (m.type === "frame") { gap = false; stage.push(m); return clockSound(Math.ceil(leftOf(m))); }
    if (m.type === "say") return inStep(() => told(m), { keep: !!m.cut, t: m.t });
    if (m.type === "mine") { stage.aim = m.aim; stage.goals = new Map(m.goals.map(([id, x, z]) => [id, { x, z }])); H.mine(m); return; }
    if (m.type === "reply") {
      if (m.order === "move") { asked = asked.filter((a) => performance.now() - a.at < 2000); const mover = asked.shift(); if (mover && m.ok) stage.proof.order(mover.id, m.t); } // 返事の来なかった命令は、2秒で忘れる
      if (!m.ok) { sounds.play("ui-no"); if (m.order === "council") { C.refuse?.(); toast(m.reason); } else if (!stage.lesson) H.say(m.reason, "warn"); } // 手本を見せている間は、赤い注意を重ねない
      else if (m.order === "fire") {
        if (m.perfect) stage.prize = m.t; // この時刻より後の、自分の狙い撃ちが当たった場面で、光と音を足す
        inStep(() => H.big(m.perfect ? "ぴったり！" : m.hit ? "命中！" : m.when === "early" ? "早い！" : m.when === "late" ? "遅い！" : "外れた…", { sub: m.perfect ? "" : m.hit ? "輪が重なった瞬間なら、もっと効く" : m.when ? "輪が重なった瞬間に押す" : "物の陰か煙で、見えなくなった", tone: m.perfect ? "gold prize" : m.hit ? me : "miss", weight: m.perfect ? 5 : 3, seconds: 1.4 }), { drawn: () => stage.at > m.t }); // 返事は、撃った場面より先に届く
      }
      else if (m.order === "move") { taught = true; stage.lesson = null; sounds.play("ui-ok"); }
      else { stage.lesson = null; sounds.play(m.order === "aim" ? "ui-aim" : "ui-ok"); }
    }
  }

  // 残り20秒で鐘、残り10秒からは毎秒の音
  function clockSound(left) {
    if (left === second) return;
    if (left === 20) sounds.play("hurry"); else if (left > 0 && left <= 10) sounds.play("tick");
    second = left;
  }

  /* ---------- 画面の切り替え ---------- */
  let ticking = 0, crowd = null;
  // 参加用の QR コードと名札。準備の画面と結果の紙に、同じ物を移して使う
  const crowdSpot = () => { const el = h("div", {}); return { el, update() { if (crowd && crowd.el.parentElement !== el) el.append(crowd.el); } }; };
  function show(next) {
    const before = view; if (goesBack(before, next)) return;
    view = next; root.dataset.phase = view.phase;
    H.state(view); C.state?.(view); stage.near = view.tricks.camera;
    // 観客席の鍵（seat）が届くのは、推しか「物を落とす」がオンの部屋の、観戦の画面だけ
    // 観客席は1日使わないと消え、作り直すと鍵が替わる。その時は、新しい鍵でつなぎ直す
    const turned = !me && (view.seat ?? null) !== (before?.seat ?? null);
    if (turned && crowd) { crowd.close(); crowd.el.remove(); crowd.list.remove(); crowd = null; }
    if (turned && view.seat) crowd = seats({ room: roomId, key: view.seat, stage, onview: (v) => screen?.asked?.(v) });
    if (view.phase === "playing" && crowd) corner.append(crowd.el);
    stage.setDesk(view.desk.now); stage.onlay(); if (view.phase === "over") stage.fetchDesk(view.desk.next);
    if (!before || before.phase !== view.phase || before.matchNo !== view.matchNo) {
      if (view.phase !== "over") { hush(); sfx.stop(); air.again(); } // 決着の文だけは、結果の画面でも最後まで読む。予約した勝ち負けの音は、次の試合に残さない
      C.clear(); stage.held = resting = false; called = 0;
      screen?.leave?.(); screen = null; control?.enable(false); clearInterval(ticking); count.hidden = true; stage.lesson = null; root.dataset.scene = "";
      bgm.level(view.phase === "playing" ? 0.7 : 0.5);
      if (view.phase === "lobby") { stage.show("lobby"); screen = lobby(); }
      else if (view.phase === "over") {
        // 決着を見ていない時（途中で切れた・開き直した・3Dの用意が間に合わない）は、場面を飛ばして結果の紙を出す
        const unseen = !stage.ready || stage.waiting || gap || before?.phase !== "playing" || before.matchNo !== view.matchNo;
        if (unseen) stage.reset();
        screen = result(unseen);
      } else startMatch();
      fill(panel, screen?.el); panel.hidden = !screen || view.phase === "over"; panel.scrollTop = 0;
      if (view.phase === "over") stage.show("end", screen);
      document.getElementById("toast").classList.remove("show");
    } else if (turned && view.phase === "lobby") { screen?.leave?.(); fill(panel, (screen = lobby(fiddled)).el); } // 準備の間に観客席を開くか閉じるかすると、画面の形が替わる
    if (view.notice && (before?.notice !== view.notice || before.phase !== view.phase)) toast(view.notice);
    screen?.update(view);
  }

  function startMatch() {
    heard = 0; crowd?.start(view.matchNo); stage.tape = [];
    const until = cameAt + view.countdown + (me ? 0 : ahead() * 1000), mine = me && view.sides[me].kind === "human", human = mine && !view.strategyTime, foe = rivalOf(view, me); // human: 手で動かせるか
    const how = human ? "番号の付いた兵士を、引っぱって動かす" : mine ? "作戦タイムに、命令と読みを出す" : "兵士は作戦のとおりに自分で動きます";
    stage.show("intro", { seconds: Math.max(1, view.countdown / 1000) }); stage.reset(); stage.fell = null; H.begin(view); cover();
    let shown = 0, drawn = 0; count.classList.add("raw"); inked(LETTERS + SIDES.map((s) => view.sides[s].name).join("")).then(() => count.classList.remove("raw")); // raw: 字がそろうまで、相手の名前を出さない
    const tick = () => {
      const left = Math.ceil((until - performance.now()) / 1000);
      if (left > 0 && left <= 3 && left !== shown) { shown = left; sounds.play("count"); }
      count.hidden = left <= 0;
      if (left > 0 && left === drawn) return;
      drawn = left;
      if (left > 0) return fill(count, h("b", {}, String(Math.min(3, left))), h("p", {}, !me ? `第${view.matchNo}試合` : `あなたは${SIDE_NAME[me]}軍（${stage.W > stage.H ? (me === "blue" ? "左" : "右") : me === "blue" ? "手前" : "奥"}）`), foe && h("p", { class: "foe" }, h("b", {}, `${foe.number}人目 ${foe.name}`), wanted(foe) ?? foe.hint), me && !(foe && taught) && h("p", { class: "small" }, how));
      clearInterval(ticking); stage.show("play"); control?.enable(human);
      if (left <= -2) return; // 途中から開いた
      sounds.play("start"); H.big("開始！", { weight: 8, seconds: 0.9 });
      if (human && !taught) stage.lesson = {};
    };
    ticking = setInterval(tick, 100); tick();
  }

  /* ---------- 試合前 ---------- */
  function lobby(open = false) { return me ? playerLobby() : hostLobby(open); }

  const seat = (s) => { const p = view.sides[s]; return p.preparing ? "作戦を読み取り中" : p.ready ? "準備完了" : p.kind !== "human" && !p.here ? "準備完了" : p.here ? "準備中" : "まだ画面を開いていません"; };

  // 入口の「試合を見る」「すぐ戦う」から来た時は、準備の紙を見せずに、そのまま始める（1回だけ）。始められなければ、紙を出す
  let veiled = 0, fiddled = false; // veiled: この時刻までは、準備の画面を見せない ／ fiddled: 準備の画面で、仕掛けを替えた
  const veil = (el, ms) => { veiled = Math.max(veiled, performance.now() + ms); if (veiled > performance.now()) { el.hidden = true; setTimeout(() => { el.hidden = false; }, veiled - performance.now()); } };
  function straight(el, button) {
    veil(el, 0); // 始まるのを待つ間に、画面の形が替わった時
    try { if (!sessionStorage.getItem(goKey(roomId))) return; sessionStorage.removeItem(goKey(roomId)); } catch { return; } // ボタンを押せば始まる
    veil(el, 2500); button.click();
  }

  // open: 仕掛けの切り替えで画面の形が替わった時に、設定を開いたままにする
  function hostLobby(open) {
    let links = null;
    try { links = JSON.parse(sessionStorage.getItem(linksKey(roomId))); } catch { /* 覚えていなければ出さない */ }
    const status = Object.fromEntries(SIDES.map((s) => [s, h("p", { class: "seat", role: "status" })])), names = Object.fromEntries(SIDES.map((s) => [s, h("h3", {})]));
    const kinds = Object.fromEntries(SIDES.map((s) => [s, h("div", {})])), shown = {};
    const why = h("p", { class: "note" }), start = h("button", { type: "button", class: "btn go big", onclick: () => act(start, () => call("start")) }, "試合を始める");
    const test = h("button", { type: "button", class: "btn small", onclick: () => setTimeout(() => { // 最初の1回は、押された後に音の出口が開くので、少し待ってから鳴らす
      test.textContent = sounds.boom() ? "鳴らしました。聞こえなければ、端末の音量を上げてください" : "鳴りませんでした。「音」のボタンで効果音をONにして、もう一度押してください";
    }, 400) }, "音を鳴らして確かめる");
    const tricks = createTricks({ list: TRICKS, value: view.tricks, key: "kijo", onchange: (patch) => (fiddled = true) && call("config", { tricks: patch }).catch((e) => { toast(e.message); tricks.update(view.tricks); }) }), rules = h("div", {});
    const desk = deskField(view.desk.choice, (v) => call("config", { desk: v }).catch((e) => { toast(e.message); desk.update(view.desk.choice); }));
    const time = timeField(view.strategyTime, (v) => call("config", { strategyTime: v }).catch((e) => { toast(e.message); time.update(view.strategyTime); }));
    const copy = {}, spot = crowdSpot(), versus = h("div", { class: "versus" }, SIDES.map((s) => h("section", { class: `side ${s}` }, names[s], status[s], kinds[s], (copy[s] = h("div", {}, links?.[s] && copyButton(`${SIDE_NAME[s]}軍のURLをコピー`, links[s], "btn small")))))), // 対戦する人のQRコードは席に入る鍵なので、会場に映るこの画面には出さない
      rest = [desk.el, time.el, tricks.el, h("p", { class: "note check" }, test, "この画面を、会場の大きな画面に映します。"), h("details", {}, h("summary", {}, "遊び方を見せる"), guide())];
    const hall = crowd && foyer({ stage, start, why, seat, spot, settings: [versus, rules, ...rest], open }); // 観客席を開いている部屋は、人を集める画面にする
    const el = hall?.el ?? h("div", { class: "paper wide host" }, h("h1", {}, "机上作戦"), versus, rules, h("div", { class: "launch" }, start, why), ...rest);
    if (!hall && (view.tricks.fan || view.tricks.drop)) { el.hidden = true; setTimeout(() => { if (performance.now() >= veiled) el.hidden = false; }, 1500); } // 観客席は、すぐ後に開く。画面が入れ替わって見えないよう、少し待つ
    straight(el, start);
    return {
      el, leave: hall?.leave, update() {
        spot.update(); hall?.update(view); desk.update(view.desk.choice); time.update(view.strategyTime); tricks.update(view.tricks); fill(rules, ruleNotice(TRICKS, view.tricks));
        for (const s of SIDES) {
          const p = view.sides[s];
          names[s].textContent = p.name; status[s].textContent = seat(s); status[s].classList.toggle("ok", p.ready || (p.kind !== "human" && !p.here));
          copy[s].hidden = p.kind === "program" || p.here; // 渡す相手がいない側と、もう開いている側には出さない
          if (shown[s] !== p.kind) { shown[s] = p.kind; fill(kinds[s], choices("だれが戦う？", Object.entries(KIND), p.kind, (kind) => call("config", { [s]: { kind } }).catch((e) => { toast(e.message); shown[s] = null; this.update(); }))); } // 断られたら、選んだ印を元に戻す
        }
        const missing = SIDES.filter((s) => view.sides[s].kind === "human" && !view.sides[s].here);
        start.disabled = missing.length > 0 || SIDES.some((s) => view.sides[s].preparing);
        why.textContent = missing.length ? `${missing.map((s) => SIDE_NAME[s]).join("と")}の人が画面を開くと、始められます。来ない時は、${hall ? "「設定」" : "上"}で、AIか練習プログラムに替えます。` : SIDES.some((s) => view.sides[s].kind === "human" || view.sides[s].here) ? "いつでも始められます。画面を開いている全員が「準備完了」を押すと、自動で始まります。" : "";
      },
    };
  }

  function playerLobby() {
    const own = { kind: view.sides[me].kind, name: view.sides[me].name, strategy: view.mine.strategy };
    const rival = h("p", { class: "seat", role: "status" }), plan = h("div", { class: "plan", "aria-live": "polite" }), kindBox = h("div", {});
    // saved はサーバーが受け取った値。保存は1つずつ順番に送り、待っている間の書きかけも続けて送る
    let saved = { ...own }, timer = 0, shownKind = null, seenKind = own.kind, picked = false, wrote = own.kind === "ai" && !!view.mine.plan, line = Promise.resolve();
    const changed = () => Object.keys(own).filter((k) => own[k] !== saved[k]);
    const save = () => {
      clearTimeout(timer);
      const work = async () => { for (let keys; (keys = changed()).length;) { const patch = Object.fromEntries(keys.map((k) => [k, own[k]])); try { await call("config", patch); } catch (e) { if (e.status === 429 && patch.kind && own.kind === patch.kind) { /* 返事を待つ間に選び直していたら、後から選んだ方を残す（later の予約が送る） */ own.kind = saved.kind; picked = false; drawKind(); refresh(); } throw e; } saved = { ...saved, ...patch }; } picked = false; };
      return (line = line.then(work, work));
    };
    const later = () => { clearTimeout(timer); timer = setTimeout(() => save().catch((e) => toast(e.message)), 900); refresh(); };
    const brain = strategyField(own.strategy, (v) => { own.strategy = v; later(); });
    const go = h("button", { type: "button", class: "btn go big", onclick: () => act(go, async () => { await save(); await call("ready"); }).then(refresh) });
    const again = h("button", { type: "button", class: "btn small", onclick: () => act(again, async () => { await save(); await call("ready", { retry: true }); }) }, "もう一度AIに頼む");
    const hint = h("p", { class: "note" }), rule = h("p", { class: "note warn", role: "status" }, `この部屋は「作戦タイム」あり。${COUNCIL.every}秒戦うごとに試合が止まり、${COUNCIL.think}秒以内に、命令と、相手の動きの「読み」を出します。兵士は命令に従って自分で動き、手での操作はしません。`), rules = h("div", {});
    const el = h("div", { class: `paper ${me}` }, h("h1", {}, `あなたは${SIDE_NAME[me]}軍`), rival, rule, rules, kindBox, hint, brain, plan, nameField(own.name, (v) => { own.name = v; later(); }), h("div", { class: "launch" }, go), guide());

    function drawKind() { if (shownKind !== own.kind) { shownKind = own.kind; fill(kindBox, choices("だれが戦う？", [["human", "自分で動かす"], ["ai", "AIに任せる"], ["program", "練習プログラム"]], own.kind, (k) => { own.kind = shownKind = k; picked = true; later(); })); } }
    function refresh() {
      const p = view.sides[me], fresh = own.kind === "ai" && view.mine.plan && own.strategy.trim() === view.mine.strategy;
      rule.hidden = !view.strategyTime;
      hint.textContent = view.strategyTime && own.kind === "human" ? "作戦タイムのたびに、5人への命令を自分で選びます。" : KIND_HINT[own.kind]; brain.hidden = own.kind !== "ai"; plan.hidden = own.kind !== "ai" || !(fresh || p.preparing);
      if (p.preparing) fill(plan, h("p", {}, "AIが作戦を読んでいます…")); else if (fresh) fill(plan, planCard(view.mine.plan), view.mine.plan.retry && again);
      go.disabled = p.preparing || p.ready;
      go.textContent = p.preparing ? "読み取り中…" : p.ready ? "相手を待っています" : own.kind === "ai" && !fresh ? "作戦を兵士に伝える" : own.kind === "ai" ? "この作戦で準備完了" : view.sides[other(me)].kind === "program" ? "始める" : "準備完了";
      if (fresh && !wrote) plan.scrollIntoView({ block: "start", behavior: "smooth" }); // 命令書が下のボタンに隠れないよう、上へ出す
      wrote = fresh;
    }
    straight(el, go);
    return {
      el, update() {
        // 観戦の画面で種別が変えられた時は、こちらの表示も合わせる。本人が選び直して保存が済むまでは、本人の選んだ方を残す
        fill(rules, ruleNotice(TRICKS, view.tricks));
        const { kind } = view.sides[me];
        if (kind !== seenKind) { seenKind = kind; if (!picked) own.kind = kind; saved.kind = kind; }
        drawKind();
        const foe = view.sides[other(me)];
        rival.textContent = `相手: ${foe.name}（${KIND[foe.kind]}） ─ ${seat(other(me))}${foe.kind === "human" && !foe.here ? "。来ない時は、観戦の画面で、AIか練習プログラムに替えられます" : ""}`;
        refresh();
      },
    };
  }

  /* ---------- 結果 ---------- */
  // 決着の場面（finale.js）を見せてから、結果の紙を出す。開き直した時は、すぐに紙を出す
  function result(short) {
    const { last } = view, won = last.winner, tone = won ?? "gold", ending = endingOf(last, view.matchNo);
    const again = h("button", { type: "button", class: "btn go big", onclick: () => act(again, () => call("rematch")) }, againLabel(view, me));
    const edit = h("button", { type: "button", class: "btn big", onclick: () => act(edit, () => call("rematch", { edit: true })) }, !me ? "準備に戻る" : view.sides[me].kind === "ai" ? "作戦を変える" : "設定を変える");
    const same = h("button", { type: "button", class: "btn small", onclick: () => act(same, () => call("rematch", { stay: true })) }, "この相手ともう一度"), stay = () => same;
    // 作戦の答え合わせ。全員が「見せる」を押したら、観戦の画面では、紙をよけて場面を流す
    let reel = null, opened = !!view.answer?.texts;
    const watch = () => {
      if (reel || root.dataset.scene !== "card") return;
      party?.close();
      root.dataset.scene = "answer"; panel.hidden = true; H.quiet();
      reel = answerShow({ view, stage, done: () => { reel = null; if (view.phase !== "over") return; stage.show("end", { short: true, winner: won, ending, say() {}, done: () => { root.dataset.scene = "card"; panel.hidden = false; party?.asked(); } }); } });
      root.append(reel.el);
    };
    const answer = answerBox({ press: (b) => act(b, () => call("reveal")), watch: me ? null : watch });
    const spot = crowdSpot(); crowd?.result(view.matchNo, last, trace(last).up); // 開き直した時は場面が無いので、だれが残ったかは記録から数える
    const el = resultCard(view, me, { again, edit, stay, roomId, answer: answer.el, fans: crowd?.list, seats: spot.el });
    // 次の試合の推しを聞いている間は、入場待ちの画面に替える（foyer.js）
    const next = h("button", { type: "button", class: "btn go big", onclick: () => act(next, () => call("rematch")) }, againLabel(view, me)), place = crowdSpot();
    const party = crowd && afterParty({ paper: el, again: next, back: (b) => act(b, () => call("rematch", { edit: true })), spot: place, matchNo: view.matchNo, busy: () => !!reel || root.dataset.scene !== "card", onturn: () => { (party.el.hidden ? spot : place).update(); panel.scrollTop = 0; } });
    const say = (scene) => {
      root.dataset.scene = scene;
      drop(); if (!closing) H.caption(null); // 決着の前の字幕と、出すのを待っていた物は、残さない
      if (scene === "decided") { H.quiet(); setTimeout(() => { if (root.dataset.scene === "decided") H.big("決着！", { tone: "huge", weight: 20, seconds: 1.3 }); }, 1000); } // 倒れる所を見せてから出す
      else if (scene === "winner") { bgm.level(1); H.quiet(); H.big(titleOf(view, me), { sub: ending?.line ?? "", tone: `huge ${tone}`, weight: 21, seconds: 5 }); sounds.rise(); sounds.play(!won ? "draw" : !me || won === me ? "win" : "lose", { delay: 1.2 }); }
    };
    // 紙が出た直後は、続けて押していた指がボタンに当たらないよう、1秒だけ効かなくする
    const done = () => { root.dataset.scene = "card"; stage.readyDesk(view.desk.next); bgm.level(0.5); H.quiet(); again.disabled = edit.disabled = same.disabled = true; setTimeout(() => { again.disabled = edit.disabled = same.disabled = false; }, short ? 0 : 1000); panel.hidden = false; panel.scrollTop = 0; setTimeout(() => party?.asked(), short ? 0 : 6000); }; // 決着の場面の間に、次の推しの受付が始まっていた時も、結果を読む間を置いてから替える
    return {
      el: [el, party?.el], asked: party?.asked, short, say, done, ending, winner: won, again: view.tricks.again, wiped: last.reason === "wipeout",
      leave() { reel?.end(); },
      update() { (party && !party.el.hidden ? place : spot).update(); party?.update(view); answer.update(view); if (view.answer?.texts && !opened) { opened = true; if (!me) watch(); } },
    };
  }

  /* ---------- 始まり ---------- */
  api(`${BASE}/api/rooms/${roomId}/state`, { token }).then(() => connect(), (e) => {
    if (!e.status || e.status >= 500) { link.hidden = false; return connect(); }
    stop("部屋に入れません", "URLが途中で切れていないか確かめてください。");
  });
}
