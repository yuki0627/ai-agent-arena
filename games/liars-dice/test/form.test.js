// 試合前の画面: 外からの変更の反映を待つのは、フォーカスのある欄だけであること。本物の enterRoom を動かし、WebSocket の配信から確かめる。
import t, { mock } from "node:test";
import a from "node:assert/strict";
import { element } from "./dom.js";
import "../../../test/site-modules.js";

const { enterRoom } = await import("../public/room.js");

mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
const settle = async () => { mock.timers.tick(1); await new Promise((ok) => setImmediate(ok)); };

async function open(role) {
  const player = { name: "元の名前", kind: "ai", strategy: role === "spectator" ? undefined : "元の作戦", intro: "", catch: "", ready: false, connected: true };
  let view = { rev: 1, phase: "lobby", mode: "rounds", matchNo: 0, game: null, aiReady: true, ...(role === "spectator" && { votes: { open: true, blue: 0, red: 0, total: 0, right: null } }), players: { blue: player, red: { ...player } } }, ws;
  const sent = [], next = (blue, rest = {}) => { view = { ...view, ...rest, rev: view.rev + 1, players: { ...view.players, blue: { ...view.players.blue, ...blue } } }; };
  globalThis.WebSocket = class { constructor() { ws = this; this.readyState = 1; } send() {} close() {} };
  globalThis.fetch = async (path, init) => {
    if (init.method === "POST") { const patch = JSON.parse(init.body); sent.push(patch); next(role === "spectator" ? patch.blue : patch); }
    return { ok: true, status: 200, json: async () => view };
  };
  document.activeElement = document.body;
  const root = element("div"); enterRoom(root, "room", role, "token"); await settle();
  const form = root.all().find((e) => e.className === "fighter blue"), inputs = form.querySelectorAll("input"), radios = inputs.filter((e) => e.attrs.type === "radio");
  return {
    root, sent, brain: form.all().find((e) => e.className === "brain"), name: inputs.filter((e) => e.attrs.type === "text")[0], intro: inputs.filter((e) => e.attrs.type === "text")[1], plan: form.querySelectorAll("textarea")[0],
    radio: (k) => radios.find((e) => e.value === k), kind: () => radios.filter((e) => e.checked).map((e) => e.value).join(),
    push(blue, rest) { next(blue, rest); ws.onmessage({ data: JSON.stringify({ type: "state", view }) }); },
    async lose(blue, rest) { ws.onclose({ code: 1006 }); next(blue, rest); mock.timers.tick(1000); await settle(); },
    async save() { mock.timers.tick(600); await settle(); },
  };
}

t("ダウトの後: 声が出ない時も、開ける・数える・判定の順に見せ、先に答えを出さない。途中から開いた人には、続きから見せる", async () => {
  const bid = { by: "red", count: 2, face: 3, say: "" }, dice = { blue: [2, 2, 5], red: [3, 1, 1] }, base = { round: 1, starter: "red", total: 6, winner: null, odds: null, count: { blue: 3, red: 3 } };
  const live = { ...base, turn: "blue", score: { blue: 0, red: 0 }, dice: { blue: dice.blue, red: null }, bids: [bid], history: [] };
  const last = { round: 1, starter: "red", dice, bids: [{ ...bid, truth: false, actual: 1 }], challenge: { by: "blue", say: "" }, actual: 1, truth: false, winner: "blue" };
  const over = { ...base, turn: null, score: { blue: 1, red: 0 }, dice, bids: last.bids, history: [last] };
  const p = await open("blue"); p.push({}, { phase: "bidding", matchNo: 1, game: live, lines: [], stats: { matchStartedAt: 0 } }); p.push({}, { phase: "reveal", game: over, since: 0 });
  const text = () => p.root.textContent, answer = /ウソ|本当！|取った|の勝ち/; a.doesNotMatch(text(), answer); a.doesNotMatch(text(), /実際は/); a.match(text(), /がダウト！/);
  mock.timers.tick(2000); a.doesNotMatch(text(), /実際は/); mock.timers.tick(1400); a.match(text(), /実際は1個/); a.doesNotMatch(text(), answer); p.push({}, {}); a.doesNotMatch(text(), answer);
  mock.timers.tick(1600); a.match(text(), /ウソ！/); a.match(text(), /の勝ち/); a.match(text(), /あなたの勝ち！/);
  const q = await open("blue"); q.push({}, { phase: "reveal", matchNo: 1, game: over, since: 3500, lines: [], stats: { matchStartedAt: 0 } }); a.match(q.root.textContent, /実際は1個/); a.doesNotMatch(q.root.textContent, answer); mock.timers.tick(1500); a.match(q.root.textContent, /ウソ！/);
});
t("ダウトの後: つなぎ直した時と、別のラウンドの公開中へ飛んだ時は、過ぎた分を省いて続きから見せる。決着は、判定を出すまで画面の並びにも出さない", async () => {
  const dice = { blue: [2, 2, 5], red: [3, 1, 1] }, bid = { by: "red", count: 2, face: 3, say: "", truth: false, actual: 1 }, base = { starter: "red", total: 6, odds: null, count: { blue: 3, red: 3 }, turn: null, dice, bids: [bid] };
  const last = { starter: "red", dice, bids: [bid], challenge: { by: "blue", say: "" }, actual: 1, truth: false, winner: "blue" }, stats = { matchStartedAt: 0 }, lines = [];
  const live = (round) => ({ ...base, round, turn: "blue", winner: null, score: { blue: round - 1, red: 0 }, dice: { ...dice, red: null }, history: Array.from({ length: round - 1 }, (_, i) => ({ ...last, round: i + 1 })) });
  const over = (round, winner = null) => ({ ...base, round, winner, score: { blue: round, red: 0 }, history: Array.from({ length: round }, (_, i) => ({ ...last, round: i + 1 })) });
  const p = await open("blue"), text = () => p.root.textContent; p.push({}, { phase: "bidding", matchNo: 1, game: live(1), lines, stats });
  await p.lose({}, {}); p.push({}, { phase: "reveal", game: over(1), since: 5100 }); a.match(text(), /ウソ！/);
  p.push({}, { phase: "bidding", game: live(2) }); p.push({}, { phase: "reveal", game: over(2), since: 0 }); a.doesNotMatch(text(), /ウソ！/); p.push({}, { game: over(3), since: 5000 }); a.match(text(), /ウソ！/);
  const q = await open("blue"); q.push({}, { phase: "bidding", matchNo: 1, game: live(2), lines, stats }); q.push({}, { phase: "match_over", game: over(2, "blue"), since: 0, stats: { ...stats, aiStats: { calls: 0, fallbacks: 0 } } });
  a.equal(q.root.dataset.phase, "reveal"); a.doesNotMatch(q.root.textContent, /優勝|試合終了/); mock.timers.tick(5000); a.match(q.root.textContent, /ウソ！/); a.equal(q.root.dataset.phase, "reveal", "判定を見せてから、優勝を出す"); a.doesNotMatch(q.root.textContent, /優勝|試合終了/); mock.timers.tick(2600); a.equal(q.root.dataset.phase, "match_over"); a.match(q.root.textContent, /優勝/);
});
t("答えを隠した観戦画面: 宣言中も判定の前も、出目・本音・本当かどうかを出さない。判定の後は出す", async () => {
  globalThis.localStorage = { getItem: (k) => (k === "liars-dice:hide-answers" ? "1" : null), setItem() {} };
  const p = await open("spectator"); delete globalThis.localStorage; const text = () => p.root.textContent, dice = { blue: [2, 2, 5], red: [3, 1, 1] }, bid = { by: "red", count: 2, face: 3, say: "", think: "ひみつの本音", truth: false, actual: 1 }, base = { round: 1, starter: "red", total: 6, winner: null, dice, count: { blue: 3, red: 3 }, bids: [bid] };
  const votes = { open: false, blue: 0, red: 0, total: 0, right: null }, secret = /ひみつ|ウソ|本当|見えた|確率/; p.push({}, { phase: "bidding", matchNo: 1, votes, lines: [], stats: { matchStartedAt: 0 }, game: { ...base, turn: "blue", score: { blue: 0, red: 0 }, history: [], odds: 0.4 } }); a.doesNotMatch(text(), secret);
  p.push({}, { phase: "reveal", since: 0, game: { ...base, turn: null, odds: null, score: { blue: 1, red: 0 }, history: [{ round: 1, starter: "red", dice, bids: [bid], challenge: { by: "blue", say: "" }, actual: 1, truth: false, winner: "blue" }] } }); mock.timers.tick(4900); a.doesNotMatch(text(), secret); mock.timers.tick(200); a.match(text(), /ひみつの本音/); a.match(text(), /ウソ！/);
});
t("カップを1つずつ開ける: 宣言中は会場の画面でも伏せ、開けた分だけ見せて、最後の1個の後に判定する", async () => {
  const p = await open("spectator"), text = () => p.root.textContent, dice = { blue: [2, 3, 5], red: [3, 1, 1] }, bid = { by: "red", count: 3, face: 3, say: "", think: "ひみつの本音", truth: false, actual: 2 }, base = { round: 1, starter: "red", total: 6, winner: null, dice, count: { blue: 3, red: 3 }, bids: [bid] };
  const votes = { open: false, blue: 0, red: 0, total: 0, right: null }, secret = /ひみつ|ウソ|本当（|確率/, tricks = { cups: true, tower: true };
  p.push({}, { phase: "bidding", tricks, matchNo: 1, votes, lines: [], stats: { matchStartedAt: 0 }, game: { ...base, turn: "blue", score: { blue: 0, red: 0 }, history: [], odds: 0.4 } }); a.doesNotMatch(text(), secret);
  p.push({}, { phase: "reveal", since: 0, game: { ...base, turn: null, odds: null, score: { blue: 1, red: 0 }, history: [{ round: 1, starter: "red", dice, bids: [bid], challenge: { by: "blue", say: "" }, actual: 2, truth: false, winner: "blue" }] } });
  mock.timers.tick(2100); a.match(text(), /あと3個で「本当」|あと2個で「本当」/); mock.timers.tick(2800); a.match(text(), /最後の1個！/); a.doesNotMatch(text(), secret); mock.timers.tick(1800); a.doesNotMatch(text(), /ウソ！/); mock.timers.tick(2000); a.match(text(), /ウソ！/); a.match(text(), /実際は2個/);});
t("名前欄にいる間も、作戦と種別にはすぐ反映し、名前だけを離れた時に合わせる", async () => {
  const p = await open("blue"); a.deepEqual([p.name.value, p.plan.value, p.kind()], ["元の名前", "元の作戦", "ai"]);
  p.name.focus(); await settle(); p.push({ name: "外の名前", strategy: "外の作戦", kind: "program" });
  a.deepEqual([p.name.value, p.plan.value, p.kind(), p.brain.hidden], ["元の名前", "外の作戦", "program", true]);
  p.name.blur(); await settle(); a.equal(p.name.value, "外の名前"); await p.save(); a.deepEqual(p.sent, []);
});
t("名前欄から作戦欄へ移って書き足しても、外からの新しい作戦を古い作戦で上書きしない", async () => {
  const p = await open("blue"); p.name.focus(); p.name.type("自分の名前"); p.push({ strategy: "外の作戦" });
  p.plan.focus(); a.equal(p.plan.value, "外の作戦"); await settle(); p.plan.type(`${p.plan.value}に追記`); await p.save();
  a.deepEqual(p.sent, [{ name: "自分の名前", strategy: "外の作戦に追記" }]); a.deepEqual([p.name.value, p.plan.value], ["自分の名前", "外の作戦に追記"]);
});
t("作戦欄にいる間は作戦を書き換えず、欄も消さない。名前欄へ移ると作戦だけが追いつく", async () => {
  const p = await open("blue"); p.plan.focus(); p.push({ name: "外の名前", strategy: "外の作戦", kind: "human" });
  a.deepEqual([p.name.value, p.plan.value, p.kind(), p.brain.hidden], ["外の名前", "元の作戦", "human", false]);
  p.name.focus(); await settle(); a.deepEqual([p.plan.value, p.brain.hidden], ["外の作戦", true]);
});
t("種別ボタンにいる間は種別だけを守り、離れると追いつく", async () => {
  const p = await open("blue"); p.radio("ai").focus(); p.push({ name: "外の名前", strategy: "外の作戦", kind: "program" });
  a.deepEqual([p.name.value, p.plan.value, p.kind()], ["外の名前", "外の作戦", "ai"]); p.name.focus(); await settle(); a.equal(p.kind(), "program");
});
t("キャッチコピー: 書いた項目だけを送り、入力中は外からの変更で書き換えない", async () => {
  const p = await open("blue"); p.intro.focus(); p.push({ intro: "外から", name: "外の名前" }); a.deepEqual([p.intro.value, p.name.value], ["", "外の名前"]);
  p.intro.type("口だけ番長"); await p.save(); a.deepEqual(p.sent, [{ intro: "口だけ番長" }]); p.name.focus(); await settle(); a.equal(p.intro.value, "口だけ番長");
});
t("ホスト画面でも、名前欄にいる間に種別とルールへ反映し、変えた項目だけを送る", async () => {
  const p = await open("spectator"); p.name.focus(); p.name.type("ホストが変更"); p.push({ kind: "human" }, { mode: "dice" });
  a.deepEqual([p.name.value, p.kind()], ["ホストが変更", "human"]);
  a.equal(p.root.querySelectorAll("input").find((e) => e.value === "dice").checked, true);
  await p.save(); a.deepEqual(p.sent, [{ blue: { name: "ホストが変更" } }]);
});
