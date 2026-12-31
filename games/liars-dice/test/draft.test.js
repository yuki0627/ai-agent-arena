// 設定の編集中に、別の画面での変更とぶつかっても、触っていない項目を上書きしないこと。
import t from "node:test";
import a from "node:assert/strict";
import { draft } from "../public/draft.js";

const start = () => draft({ name: "あ", kind: "ai", strategy: "最初" });

t("変えた項目だけを送り、一度送ったものは繰り返さない", () => {
  const d = start(); a.deepEqual(d.take(), {}); d.edit({ kind: "human" }); d.edit({ kind: "program" });
  a.deepEqual(d.take(), { kind: "program" }); d.settle(true); a.deepEqual(d.take(), {}); a.deepEqual(d.now, { name: "あ", kind: "program", strategy: "最初" });
});
t("別の画面での変更は、触っていない項目にだけ反映する。送っている途中の項目も古い値に戻さない", () => {
  const d = start(), server = { name: "外から", kind: "human", strategy: "外の作戦", ready: true };
  d.edit({ name: "自分で" }); d.merge(server); a.deepEqual(d.now, { name: "自分で", kind: "human", strategy: "外の作戦" });
  a.deepEqual(d.take(), { name: "自分で" }); d.merge(server); a.equal(d.now.name, "自分で");
  d.settle(true); d.merge({ ...server, name: "自分で" }); a.equal(d.now.name, "自分で"); d.merge(server); a.equal(d.now.name, "外から");
});
t("入力中の項目は飛ばして、ほかの項目だけに反映する。次に飛ばさず合わせれば追いつく", () => {
  const d = start(), server = { name: "外から", kind: "human", strategy: "外の作戦" };
  d.merge(server, (k) => k === "name"); a.deepEqual(d.now, { ...server, name: "あ" }); a.deepEqual(d.take(), {});
  d.merge(server); a.deepEqual(d.now, server);
});
t("送れなかった項目は次に送り直す。その間に書き足した分は新しい方を送る", () => {
  const d = start(); d.edit({ name: "い", kind: "human" }); d.take(); d.edit({ name: "う" }); d.settle(false);
  a.deepEqual(d.take(), { name: "う", kind: "human" });
});
t("見えない値（undefined）は反映せず、送らないと決めた項目は送らない", () => {
  const d = start(); d.merge({ name: "え", kind: "ai" }); a.equal(d.now.strategy, "最初");
  d.edit({ strategy: "" }); a.deepEqual(d.take((k) => k === "strategy" && !d.now.strategy), {});
});
