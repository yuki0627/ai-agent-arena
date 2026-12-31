// 入口。URL の形で、どの画面を開くかを決める。# の後ろは入室の鍵で、サーバーのログには残らない。
import { BASE } from "./base.js";
import { enterJoin, home } from "./home.js";
import { enterPlayer } from "./player.js";
import { enterStage, lost } from "./stage.js";
import { h } from "./util.js";

const root = document.getElementById("app");
function show() {
  const path = location.pathname.slice(BASE.length), m = path.match(/^\/(host|watch|join|play)\/([\w-]{22})$/), token = location.hash.slice(1);
  if (m) ({ host: enterStage, watch: enterStage, join: enterJoin, play: enterPlayer })[m[1]](root, m[2], token);
  else if (path === "/" || path === "") home(root, enter);
  else root.replaceChildren(lost("このページはありません", "ゲームの入口から開き直してください。"));
}
// 入口から部屋の画面へは、読み込み直さずに移る。読み込み直すと、押した合図が消えて、1戦目が無音で始まる
function enter(url) {
  history.pushState(null, "", url); scrollTo(0, 0);
  root.replaceChildren(h("main", { class: "phone" }, h("p", { class: "waiting" }, "部屋を開いています…"))); show();
}
show();
// 戻る・進むと、鍵の書き換えは、読み込み直す。前の画面のつなぎ・タイマー・音が、そのまま残らないように
addEventListener("popstate", () => location.reload());
addEventListener("hashchange", () => location.reload());
