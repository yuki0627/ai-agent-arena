// 登録（games/registry.js）と、実際のフォルダ・サーバー・Worker の設定が食い違っていないこと。
import t from "node:test";
import a from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { GAMES, baseOf } from "../games/registry.js";
import "../games/liars-dice/test/helpers.js"; // cloudflare:workers の代用品を先に入れる

const { LiarsDiceRoom } = await import("../games/liars-dice/src/room.js");
const { SERVERS } = await import("../games/servers.js");
const ENTRY = { "wrangler.jsonc": await import("../worker/index.js"), "wrangler.legacy.jsonc": await import("../worker/legacy.js") };
const ROOT = path.join(import.meta.dirname, ".."), at = (...p) => path.join(ROOT, ...p);
const config = (file) => JSON.parse(fs.readFileSync(at(file), "utf8").replace(/("(?:\\.|[^"\\])*")|\/\/.*|\/\*[\s\S]*?\*\//g, (_, text) => text ?? "").replace(/,(\s*[}\]])/g, "$1"));
// どのゲームのものでもない、共通の Durable Object（読み上げの受付、観客席、部屋を作る受付）
const SHARED = [{ binding: "VOICE_DESK", className: "VoiceDesk" }, { binding: "CROWD_ROOM", className: "CrowdRoom" }, { binding: "ROOM_DESK", className: "RoomDesk" }];
const files = (dir) => fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.join(e.parentPath, e.name));

t("登録: id は重複せず、フォルダ・画面・絵がそろい、一覧に出す項目が埋まっている", () => {
  a.equal(new Set(GAMES.map((g) => g.id)).size, GAMES.length);
  for (const g of GAMES) {
    a.match(g.id, /^[a-z0-9]+(-[a-z0-9]+)*$/);
    for (const k of ["title", "catch", "description", "art"]) a.ok(typeof g[k] === "string" && g[k], `${g.id}: ${k} がない`);
    a.ok(Array.isArray(g.facts) && g.facts.length, `${g.id}: facts がない`);
    for (const f of ["index.html", g.art, ...(g.clip ? [g.clip] : [])]) a.ok(fs.existsSync(at("games", g.id, "public", f)), `games/${g.id}/public/${f} がない`);
  }
});
t("登録: games/ にあるフォルダは、すべて registry.js に載っている", () => {
  const dirs = fs.readdirSync(at("games"), { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
  a.deepEqual(dirs.sort(), GAMES.map((g) => g.id).sort());
});
t("登録: server: true のゲームだけが、servers.js に処理を持つ", () => {
  a.deepEqual(Object.keys(SERVERS).sort(), GAMES.filter((g) => g.server).map((g) => g.id).sort());
  for (const f of Object.values(SERVERS)) a.equal(typeof f, "function");
});
t("設定: Durable Object は、game.js・wrangler.jsonc・worker/index.js の3か所が一致する", () => {
  const { durable_objects: d } = config("wrangler.jsonc"), wanted = [...SHARED, ...GAMES.flatMap((g) => g.durableObjects ?? [])], byName = (x, y) => (x.binding < y.binding ? -1 : 1);
  a.deepEqual(d.bindings.map((b) => ({ binding: b.name, className: b.class_name })).sort(byName), wanted.sort(byName));
  a.equal(ENTRY["wrangler.jsonc"].LiarsDiceRoom, LiarsDiceRoom); a.equal(ENTRY["wrangler.legacy.jsonc"].MatchRoom, LiarsDiceRoom);
});
for (const file of Object.keys(ENTRY)) t(`設定 ${file}: 無料プランの SQLite だけを使い、クラスは入口から公開され、アカウント情報やキーを含まない`, () => {
  const c = config(file), classes = c.durable_objects.bindings.map((b) => b.class_name);
  a.deepEqual(c.migrations.flatMap((m) => m.new_sqlite_classes ?? []).sort(), [...classes].sort());
  a.ok(c.migrations.every((m) => !m.new_classes)); for (const k of classes) a.equal(typeof ENTRY[file][k], "function", `${k} が入口にない`);
  for (const k of ["account_id", "route", "routes", "secrets_store_secrets"]) a.ok(!(k in c), k);
  for (const k of Object.keys(c.vars)) a.ok(!/key|token|secret|password/i.test(k), `${k} は vars ではなくシークレットに置く`);
  a.equal(c.assets.directory, "./generated/public"); a.equal(c.assets.not_found_handling, "none");
});
t("旧 Worker 用の設定は、名前・入口・クラス名のほかは既定と同じ", () => {
  const now = config("wrangler.jsonc"), old = config("wrangler.legacy.jsonc");
  a.deepEqual({ ...old, name: 0, main: 0, durable_objects: 0, migrations: 0 }, { ...now, name: 0, main: 0, durable_objects: 0, migrations: 0 });
  a.deepEqual(old.durable_objects.bindings.map((b) => b.name), ["LIARS_DICE_ROOM"]); a.equal(old.name, "liars-dice-online");
});
t("ゲームの画面: ほかのゲームやルートのファイルを読まず、自分の置き場所だけを指す", async () => {
  for (const g of GAMES) {
    for (const f of files(at("games", g.id, "public")).filter((x) => x.endsWith(".html"))) for (const [, url] of fs.readFileSync(f, "utf8").matchAll(/(?:href|src)="(\/[^"]*)"/g)) a.ok(url === "/" || url.startsWith(`${baseOf(g)}/`), `${path.relative(ROOT, f)}: ${url}`);
    if (fs.existsSync(at("games", g.id, "public", "base.js"))) a.equal((await import(`../games/${g.id}/public/base.js`)).BASE, baseOf(g));
  }
});
