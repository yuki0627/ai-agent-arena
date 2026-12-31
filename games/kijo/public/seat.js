// 観客のスマホの画面（/games/kijo/seat#<部屋の番号>）。中身は共通の crowdPhone で、見た目だけを机と紙に合わせる（seat.css）。
// 共通のページ（/crowd/kijo/<部屋>）を開いても、同じ席に座れる。
import { crowdPhone } from "/crowd.js";

const root = document.getElementById("seat"), room = location.hash.slice(1), SOLDIER = /^[青橙]\d番$/;

// 声援の画面は「応援する相手を選んでください」から始まる。推しを選んだばかりの人にもう一度選ばせないよう、最初だけ、推しのボタンを代わりに押す。倒れた後は、自分で選び直してもらう
function startWithPick() {
  let pick = null, fresh = false; // pick: 最後に見た、推しの選択 ／ fresh: この試合の声援の画面を、まだ出していない
  const look = () => {
    const picks = [...root.querySelectorAll(".options button")].filter((b) => SOLDIER.test(b.textContent)), targets = [...root.querySelectorAll(".targets button")];
    if (picks.length) { fresh = true; pick = picks.find((b) => b.getAttribute("aria-pressed") === "true")?.textContent ?? null; }
    if (targets.length && fresh) { fresh = false; targets.find((b) => b.textContent === pick && b.getAttribute("aria-pressed") !== "true")?.click(); }
  };
  new MutationObserver(look).observe(root, { childList: true, subtree: true });
}

if (/^[\w-]{22}$/.test(room)) { startWithPick(); crowdPhone({ root, game: "kijo", room }); }
else root.textContent = "URLが途中で切れています。会場のQRコードを、もう一度読み取ってください。";
addEventListener("hashchange", () => location.reload());
