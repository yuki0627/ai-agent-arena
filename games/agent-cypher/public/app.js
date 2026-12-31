// 入口。URL の形で、どの画面を開くかを決める。# の後ろは入室の鍵で、サーバーのログには残らない。
import { BASE } from "./base.js";
import { enterJoin, home } from "./home.js";
import { enterPlayer } from "./player.js";
import { enterStage, lost } from "./stage.js";

const root = document.getElementById("app"), path = location.pathname.slice(BASE.length), m = path.match(/^\/(host|watch|join|play)\/([\w-]{22})$/), token = location.hash.slice(1);
if (m) ({ host: enterStage, watch: enterStage, join: enterJoin, play: enterPlayer })[m[1]](root, m[2], token);
else if (path === "/" || path === "") home(root);
else root.replaceChildren(lost("このページはありません", "ゲームの入口から開き直してください。"));
addEventListener("hashchange", () => location.reload());
