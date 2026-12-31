// 部屋の設定（両者の名前・種別・作戦文と、観客向けの仕掛け）の検査。
import { HttpError } from "./http.js";
import { isDeskChoice } from "../public/shared/desks.js";
import { LIMITS, SAMPLES } from "../public/shared/plan.js";
import { RIVALS, isRival } from "../public/shared/rivals.js";
import { SIDES } from "../public/shared/rules.js";
import { TRICKS } from "../public/tricks.js";
import { mergeTricks } from "../../../site/tricks.js";

export const KINDS = ["human", "ai", "program"];
const DEFAULT_NAME = { blue: "青軍", orange: "橙軍" };
const bad = (message) => new HttpError(400, "bad_config", message);
// 制御文字と、文字の並びを逆転させる記号を取り除く（名前の偽装を防ぐ）
const cleanName = (t) => t.replace(/[\p{Cc}\p{Cf}\s]+/gu, " ").trim();

export const defaultConfig = () => ({
  blue: { name: DEFAULT_NAME.blue, kind: "human", strategy: SAMPLES[0].text },
  orange: { name: DEFAULT_NAME.orange, kind: "human", strategy: SAMPLES[1].text },
});

export function patchSide(current, patch, side) {
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) throw bad("設定を読み取れません");
  const next = { ...current };
  if (patch.name !== undefined) {
    if (typeof patch.name !== "string") throw bad("名前は文字で入れてください");
    const name = cleanName(patch.name);
    if ([...name].length > LIMITS.name) throw bad(`名前は${LIMITS.name}字以内にしてください`);
    next.name = name || DEFAULT_NAME[side];
  }
  if (patch.kind !== undefined) {
    if (!KINDS.includes(patch.kind)) throw bad("種別は 人・AI・練習プログラム から選んでください");
    next.kind = patch.kind;
  }
  if (patch.rival !== undefined) { // 練習相手を、勝ち抜きの何人目にするか。名前もその相手の物になる
    if (!isRival(patch.rival) || next.kind !== "program") throw bad("練習相手は、一覧から選んでください");
    next.rival = patch.rival; next.name = RIVALS[patch.rival].name;
  } else if (next.kind !== "program") delete next.rival;
  if (patch.strategy !== undefined) {
    if (typeof patch.strategy !== "string") throw bad("作戦は文字で入れてください");
    const strategy = patch.strategy.trim();
    if ([...strategy].length > LIMITS.strategy) throw bad(`作戦は${LIMITS.strategy}字以内にしてください`);
    next.strategy = strategy;
  }
  return next;
}

export function patchBoth(config, body) {
  const next = { ...config };
  for (const side of SIDES) if (body[side] !== undefined) next[side] = patchSide(config[side], body[side], side);
  if (body.desk !== undefined) { if (!isDeskChoice(body.desk)) throw bad("戦場は、一覧から選んでください"); next.desk = body.desk; }
  if (body.tricks !== undefined &&!(next.tricks = mergeTricks(TRICKS, config.tricks, body.tricks))) throw bad("仕掛けの設定を読み取れません");
  return next;
}
