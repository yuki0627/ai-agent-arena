import t from "node:test";
import a from "node:assert/strict";
import { registerHooks } from "node:module";
import { JSDOM } from "jsdom";
import { makeRoom, makeServer } from "./helpers.js";
import { PHRASES, TYPES } from "../public/presets.js";
import { readWords } from "../public/rules.js";
import { store } from "../public/util.js";
import { howItWent } from "../public/story.js";

// 絵と音を使わず、画面に出た文と実際の追加ボタンを検査する。
const stubs = {
  "./arena.js": "export const robot = () => document.createElement('i'), createArena = null, createReplay = null;",
  "./sound.js": "export const play = () => {}, settle = () => {};",
};
const hook = registerHooks({ resolve: (spec, ctx, next) => Object.hasOwn(stubs, spec)
  ? { url: "data:text/javascript," + encodeURIComponent(stubs[spec]), shortCircuit: true } : next(spec, ctx) });
const { createEditor, rulesView } = await import("../public/editor.js");
const { advice } = await import("../public/parts.js");
hook.deregister();

t.beforeEach(() => {
  globalThis.document = new JSDOM('<div id="toast"></div>', { url: "https://arena.test" }).window.document;
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: document.defaultView.localStorage });
});
t.afterEach(() => { document.defaultView.close(); delete globalThis.document; delete globalThis.localStorage; });

function readExample(text, count = 1) {
  const { rules, missed } = readWords(text);
  a.deepEqual(missed, [], text);
  a.equal(rules.length, count, text);
  return rules;
}

t("作戦の入力例と全見本の追加ボタンの文を、AIなしで読み取れる", () => {
  const editor = createEditor({ me: {} }), plan = editor.querySelector("#plan");
  a.deepEqual(readExample(plan.placeholder.replace(/^例[:：]\s*/, ""), 3).map((r) => r.when[0].kind), ["outside_zone", "enemy_close", "enemy_far"]);
  const buttons = [...editor.querySelectorAll(".phrases button")];
  a.deepEqual(buttons.map((b) => b.textContent), PHRASES);
  for (const button of buttons) {
    const [added] = readExample(button.textContent);
    for (const sample of Object.values(TYPES)) {
      plan.value = sample.text;
      button.click();
      const rules = readExample(plan.value, sample.rules.length + 1);
      a.deepEqual(rules.at(-2), added, plan.value);
    }
  }
});

const oldSamples = {
  fox: "円の外なら中へ戻る。弾が飛んできたら横へダッシュする。HPが50以下で回復があれば取りに行く。敵が近ければダッシュで離れる。電力が足りなければ格闘する。撃ってきた敵を横に動きながら撃つ。いなければ敵を探す。",
  snake: "円の外なら中へ戻る。攻撃されたら横へダッシュする。敵が近ければ格闘する。敵が射程内なら一番弱った敵を撃つ。最初の8秒は壁に隠れる。それ以外は敵を探す。",
};

for (const [type, text] of Object.entries(oldSamples)) {
  t(`端末の旧${TYPES[type].name}を今の見本に戻し、対戦開始まで全行と調整した能力を維持する`, async () => {
    const sample = TYPES[type], stats = { ...sample.stats, attack: sample.stats.attack + 1, speed: sample.stats.speed - 1 };
    store.set("loadout", { type, stats, text });
    const room = await makeRoom(makeServer(), { mode: "battle", name: "ア" }), token = room.tokens.player;
    const api = { post: async (action, body) => (await room.post(action, token, body)).body };
    const started = Promise.withResolvers();
    const editor = createEditor({ api, me: (await room.view(token)).me, start: () => started.resolve(room.run("start", token)) });
    a.equal(editor.querySelector("#plan").value, sample.text);
    a.equal(editor.querySelectorAll(".read.preset ol li").length, sample.rules.length);
    [...editor.querySelectorAll("button")].find((b) => b.textContent === "保存して対戦を始める").click();
    a.equal((await started.promise).status, 200);
    const saved = (await room.view(token)).me.loadout;
    a.equal(saved.by, "preset");
    a.deepEqual(saved.rules, sample.rules);
    a.deepEqual(saved.missed, []);
    a.deepEqual(store.get("loadout"), { type, stats, text: sample.text });
  });
}

t("端末の旧見本と一字でも違う文と書きかけは残し、旧文を一般の固定文としては認めない", () => {
  const me = { id: "p1" };
  for (const [type, old] of Object.entries(oldSamples)) {
    a.equal(readWords(old).missed.length, type === "fox" ? 3 : 1);
    for (const text of [old.slice(0, -1), old + " ", old.replace("格闘する", "殴る")]) {
      store.set("loadout", { type, stats: TYPES[type].stats, text });
      a.equal(createEditor({ me }).querySelector("#plan").value, text);
    }
    store.set("loadout", { type, stats: TYPES[type].stats, text: old });
    const draft = old + "その場で待つ。";
    store.set("writing:room:p1", { base: "", text: draft });
    a.equal(createEditor({ me, room: "room" }).querySelector("#plan").value, draft);
  }
});

t("不採用の理由と、読み取り方式に合う「または」の説明を表示する", () => {
  const draft = readWords("敵が見えたら近い敵を攻撃する。残り4機ならその場で待つ。敵が近い時または敵が遠ければ撃つ。敵を探す。");
  const view = rulesView({ ...draft, by: "words" });
  const items = [...view.querySelectorAll(".missed li")];
  a.equal(items.length, 3);
  for (const item of items) a.match(item.textContent, /この文は使われません（.+）$/);
  const tip = view.querySelector(".missed small").textContent;
  a.match(tip, /「または」でつないだ文は使えません/);
  for (const [, example] of tip.matchAll(/「([^」]+)」/g)) if (example !== "または") readExample(example);
  a.match(rulesView({ ...draft, by: "ai" }).querySelector(".missed small").textContent, /条件ごとに別の行/);
});

t("戦闘後に勧められる文を順に足せる。過熱の助言も固定文で読める", () => {
  const rules = [];
  for (const action of ["shoot", "missile", "melee", "get_item", "shoot"]) {
    const tip = advice({ rank: 2, damage: 50, outAt: null }, { ticks: [0, 1], rules });
    const [rule] = readExample(tip.match(/「([^」]+)」/)[1]);
    a.equal(rule.do, action);
    rules.push(rule);
  }
  a.equal(rules[0].target, "weak");
  a.deepEqual(rules.at(-1).when, [{ kind: "alive_at_most", value: 2 }]);
  const rec = { events: [{ type: "out", who: 0, by: 1, kind: "gun", t: 20, row: -1, jam: true }] };
  const tip = howItWent(rec, 0, ["ア", "イ"], []).at(-1);
  const [rule] = readExample(tip.match(/「([^」]+)」/)[1]);
  a.deepEqual(rule.when, [{ kind: "heat_above", value: 70 }]);
  a.equal(rule.do, "retreat");
});

t("不採用文の直後に追加した射撃を、保存して対戦を始めても維持する", async () => {
  const room = await makeRoom(makeServer(), { mode: "battle", name: "ア", type: "gorilla" }), token = room.tokens.player;
  const api = { post: async (action, body) => (await room.post(action, token, body)).body };
  const started = Promise.withResolvers();
  const editor = createEditor({ api, me: (await room.view(token)).me, start: () => started.resolve(room.run("start", token)) });
  editor.querySelector(".reading").scrollIntoView = () => {};
  editor.querySelector("#plan").value = "敵が近ければ格闘する。\n弱った敵がいれば撃つ";
  for (const label of ["敵が見えたら離れながら撃つ。", "それ以外は敵を探す。", "保存して対戦を始める"]) {
    [...editor.querySelectorAll("button")].find((b) => b.textContent === label).click();
  }
  a.equal((await started.promise).status, 200);
  const saved = (await room.view(token)).me.loadout;
  a.deepEqual(saved.rules.map((r) => r.do), ["melee", "shoot", "search"]);
  a.equal(saved.rules[1].move, "away");
  a.deepEqual(saved.missed, readWords("弱った敵がいれば撃つ").missed);
});
