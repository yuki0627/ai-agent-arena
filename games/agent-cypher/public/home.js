// 入口。すぐ遊ぶ・作戦を書いて遊ぶ・大会を開く。
import { passHeader } from "/pass.js";
import { robot } from "./arena.js";
import { howto } from "./parts.js";
import { TYPES, TYPE_IDS } from "./presets.js";
import { prepareSound, restSound } from "./sound.js";
import { button, call, h, pageUrl, store } from "./util.js";
import { lost } from "./stage.js";

const SPOKEN = "名前は、実況の読み上げのため、音声サービス（ElevenLabs）へ送ります。";
const nameBox =() => h("input", { type: "text", id: "name", maxlength: "12", autocomplete: "nickname", placeholder: "名前（12字まで）", value: store.get("name") ?? "" });
const read = (box) => { const n = box.value.trim(); if (n) store.set("name", n); return n || "プレイヤー"; };

// enter(url): 読み込み直さずに、部屋の画面へ移る（app.js）
export function home(root, enter) {
  let type = store.get("type"); if (!Object.hasOwn(TYPES, type ?? "")) type = "gorilla";
  const name = nameBox(), cards = {}, note = h("p", { class: "pick" });
  const pick = (id) => { type = id; store.set("type", id); for (const k of TYPE_IDS) cards[k].setAttribute("aria-pressed", String(k === id)); note.replaceChildren(h("b", {}, TYPES[id].name), h("span", {}, TYPES[id].plan)); };
  const open = async (body) => { const d = await call("POST", "/api/rooms", null, body, passHeader()); return d; };
  const quick = button("すぐ遊ぶ", "go big", async () => {
    prepareSound(); let d;
    try { d = await open({ mode: "battle", name: read(name), type }); await call("POST", `/api/rooms/${d.roomId}/start`, d.tokens.player, { step: 1 }); } catch (e) { restSound(); throw e; }
    enter(pageUrl("play", d.roomId, d.tokens.player));
  });
  const write = button("作戦を書いてから遊ぶ", "", async () => { const d = await open({ mode: "battle", name: read(name) }); location.href = pageUrl("play", d.roomId, d.tokens.player); });
  const cup = button("大会を開く", "", async () => { const d = await open({ mode: "cup" }); location.href = pageUrl("host", d.roomId, d.tokens.host); });
  root.replaceChildren(
    h("header", { class: "hero" }, h("a", { class: "back", href: "/" }, "ゲーム一覧"), h("div", {}, h("h1", { class: "logo" }, "AGENT CYPHER"), h("p", { class: "lead" }, "お前のAI、どこまで戦える？"))),
    h("main", { class: "home" },
      h("section", { class: "start" }, h("h2", {}, "機体を選んで出撃"), h("div", { class: "types" }, TYPE_IDS.map((id) => (cards[id] = h("button", { type: "button", onclick: () => pick(id) }, robot(id), h("b", {}, TYPES[id].name))))), note,
        h("label", { class: "field", for: "name" }, "あなたの名前"), name, h("div", { class: "stack" }, quick, write), h("p", { class: "note" }, SPOKEN, "「すぐ遊ぶ」は、見本の作戦でコンピューターが動かす練習機3機と戦います。作戦は1戦のあとに直せます。友達は「作戦を書いてから遊ぶ」から呼べます。")),
      h("section", {}, h("h2", {}, "30秒で分かる遊び方"), howto()),
      h("section", { class: "cupbox" }, h("h2", {}, "20人までの大会"), h("p", {}, "司会者の画面から順番に進めます。集まった人数で形が変わり、4人までは全員で決勝3戦、8人までは予選と決勝の7戦、9人からは準決勝もある15戦です。空いた席には練習機が入ります。"), cup)),
    h("footer", { class: "credit" }, "企画・ルール: creator uesugi"));
  pick(type);
}

export async function enterJoin(root, room, token) {
  // 前に参加した席が残っていれば、そこへ戻る。取り消された席なら忘れて、参加し直せるようにする
  const seat = store.get(`seat:${room}`);
  if (seat) try { await call("GET", `/api/rooms/${room}/state`, seat); location.replace(pageUrl("play", room, seat)); return; } catch (e) { if (e.code !== "bad_token") return root.replaceChildren(lost(e.message, "通信できる所で、ページを読み込み直してください。")); store.del(`seat:${room}`); }
  const name = nameBox();
  const go = button("参加する", "go big", async () => { const n = name.value.trim(); if (n) store.set("name", n); const d = await call("POST", `/api/rooms/${room}/join`, token, { name: n }); store.set(`seat:${room}`, d.token); location.href = pageUrl("play", room, d.token); });
  root.replaceChildren(h("main", { class: "phone join" }, h("h1", { class: "logo" }, "AGENT CYPHER"), h("p", { class: "waiting" }, "部屋を確かめています…")));
  call("GET", `/api/rooms/${room}/state`, token).then(({ view: v }) => {
    const main = root.querySelector("main"); main.lastChild.remove();
    if (!v.open || v.full) return main.append(h("p", { class: "waiting" }, v.full ? "定員に達しました。" : v.mode === "cup" ? "受付は終わりました。観戦は会場の画面でどうぞ。会場の画面に応援用のQRコードが出ている時は、そこから応援できます。" : "いまは対戦中です。作戦を直す時間になると、また参加できます。"));
    main.append(h("p", { class: "lead" }, v.mode === "cup" ? `大会に参加（${v.count} / ${v.capacity}人）` : `対戦に参加（${v.count} / ${v.capacity}人）`), h("label", { class: "field", for: "name" }, "あなたの名前"), name, h("p", { class: "note" }, SPOKEN), go, howto());
  }, (e) => root.replaceChildren(lost(e.message)));
}
