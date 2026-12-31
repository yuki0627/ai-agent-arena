// 部屋の設定（ルールと両者の名前・種別・作戦）の検査。
import { SIDES } from "./engine.js";
import { HttpError } from "./http.js";
import { PRESETS, LIMITS } from "../public/presets.js";
import { TRICKS } from "../public/tricks.js";
import { mergeTricks, startOf } from "../../../site/tricks.js";

const KINDS = ["human", "ai", "program"], MODES = ["rounds", "dice"];
const DEFAULT_NAME = { blue: "青コーナー", red: "赤コーナー" };
const bad = (message) => new HttpError(400, "bad_config", message);

// 制御文字と、文字の並びを逆転させる記号を取り除く（名前の偽装を防ぐ）
const cleanName = (t) => t.replace(/[\u202a-\u202e\u2066-\u2069]/g, "").replace(/[\p{Cc}\s]+/gu, " ").trim();

export function defaultConfig() {
  const agent = (p) => ({ name: p.name, kind: "ai", strategy: p.strategy, intro: "" });
  return { mode: "rounds", tricks: startOf(TRICKS), sides: { blue: agent(PRESETS[0]), red: agent(PRESETS[1]) } };
}

export function patchAgent(agent, patch, side) {
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) throw bad("プレイヤーの設定を読み取れません");
  const next = { ...agent };
  if (patch.name !== undefined) {
    if (typeof patch.name !== "string") throw bad("名前は文字で入れてください");
    const name = cleanName(patch.name);
    if ([...name].length > LIMITS.name) throw bad(`名前は${LIMITS.name}字以内にしてください`);
    next.name = name || DEFAULT_NAME[side];
  }
  // みんなに見えるキャッチコピー。空なら、見本か種別のものを出す（view.js の catchOf）
  if (patch.intro !== undefined) {
    if (typeof patch.intro !== "string") throw bad("キャッチコピーは文字で入れてください");
    const intro = cleanName(patch.intro);
    if ([...intro].length > LIMITS.intro) throw bad(`キャッチコピーは${LIMITS.intro}字以内にしてください`);
    next.intro = intro;
  }
  if (patch.kind !== undefined) {
    if (!KINDS.includes(patch.kind)) throw bad("種別は 人・AI・練習プログラム から選んでください");
    next.kind = patch.kind;
  }
  if (patch.strategy !== undefined) {
    if (typeof patch.strategy !== "string") throw bad("作戦は文字で入れてください");
    const strategy = patch.strategy.trim();
    if ([...strategy].length > LIMITS.strategy) throw bad(`作戦は${LIMITS.strategy}字以内にしてください`);
    next.strategy = strategy;
  }
  return next;
}

// 観戦（ホスト）用。body = { mode?, tricks?, blue?, red? }
export function patchAll(config, body) {
  const next = { mode: config.mode, tricks: mergeTricks(TRICKS, config.tricks, body.tricks), sides: { ...config.sides } };
  if (!next.tricks) throw bad("仕掛けの設定を読み取れません");
  if (body.mode !== undefined) {
    if (!MODES.includes(body.mode)) throw bad("ルールは 3本先取・サイコロ減少 から選んでください");
    next.mode = body.mode;
  }
  for (const side of SIDES) if (body[side] !== undefined) next.sides[side] = patchAgent(config.sides[side], body[side], side);
  return next;
}
