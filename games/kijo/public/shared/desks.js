// 戦場の一覧。机ごとに変わる値は、全部ここに置く。形と升目は tools/desk3d.py と tools/desks/ が作る。
// サーバーは grid と places だけを使う。横から回り込む道（commander.js の LANES）は、どの戦場でも同じ所を通れるように作ってある。
import { DESK as breakfast } from "./desks/breakfast.js";
import { DESK as workshop } from "./desks/workshop.js";
import { DESK as night } from "./desk.js";

// grid: 升目 ／ files: 素材の置き場所（table/ の下） ／ places: 実況で名前を呼ぶ物 [名前, x, z]
// flag: 勝った兵士が旗を立てる台の中央・高さと、カメラのある向き（face）と、反対側の、物に隠れない向き（back） ／ big: 戦場の外の背の高い物（x・z・半径・高さ）。カメラがよける
// look: 画面で足す光。lamp 電球の場所 ／ shine つやの色 ／ wood 机のつやの強さ ／ mirror 背景の映り込み ／ sky 背景の [べき・倍率・足す色] ／ sun・hemi・back・front 兵士に当てる光 ／ aim 主な光の狙い ／ shade 影の濃さ ／ far 影の奥行き ／ smoke 煙の色
export const DESKS = {
  night: {
    name: "夜の机", note: "雨の夜。電気スタンドの下", grid: night, files: "",
    places: { book: ["本", 0.33, -1.45], box: ["箱", -0.2, -1.02], cup: ["カップ", 0.3, -0.8], bottle: ["びん", -0.52, -1.55] },
    flag: { x: 0.33, z: -1.45, top: 0.07, face: 0.92, back: 4.32 }, big: [[1.2, -1.72, 0.34, 0.75], [0.86, -2.12, 0.14, 0.4], [-1.45, -1.42, 0.3, 0.4]],
    look: { lamp: [-0.42, 1.16, -1.42], shine: [1, 0.74, 0.45], wood: 0.16, mirror: 1, sky: [2, 1.3, [0.004, 0.006, 0.014]], sun: [0xffc48a, 15, 1.12], aim: [-0.12, 0, -1.14], hemi: [0x5a74b8, 0x8a552c, 1.5], back: [0x5b8cff, 1.1], front: [0x86a8ff, 0.5], shade: 0.62, far: [0.2, 3], smoke: [0.8, 0.6, 0.42] },
  },
  breakfast: {
    name: "朝の食卓", note: "真ん中がよく見通せる", grid: breakfast, files: "breakfast/",
    places: { cereal: ["箱", -0.36, -1.13], milk: ["牛乳", 0.375, -1.27], toast: ["パン", -0.115, -0.775] },
    flag: { x: 0.085, z: -1.475, top: 0.064, face: 1.51, back: 5.52 }, big: [[-1.16, -1.86, 0.35, 0.75], [-0.12, -2.36, 0.24, 0.29], [0.76, -2.16, 0.14, 0.2], [-1.12, -1.02, 0.2, 0.13]],
    look: { lamp: [-2.55, 2.35, -2.55], shine: [1, 0.93, 0.8], wood: 0, mirror: 0.35, sky: [2.2, 0.62, [0.02, 0.03, 0.03]], sun: [0xffe6bd, 34, 0.35], aim: [0.05, 0, -1.05], hemi: [0xcfe2ff, 0xb9c79c, 1.6], back: [0xffffff, 0.5], front: [0xfff2e0, 1.1], shade: 0.45, far: [2, 6], smoke: [0.95, 0.9, 0.82] },
  },
  workshop: {
    name: "工作台", note: "狭い通路と、2つの回り道", grid: workshop, files: "workshop/",
    places: { tools: ["工具箱", -0.215, -1.13], wood: ["角材", 0.222, -1.15], paint: ["ペンキ缶", 0.43, -0.9] },
    flag: { x: 0.03, z: -1.55, top: 0.066, face: 1.51, back: 5.87 }, big: [[-1.1, -1.76, 0.16, 0.3], [1.02, -2.1, 0.09, 0.2], [0.62, -2.6, 0.12, 1.56]],
    look: { lamp: [0.3, 1.28, -1.8], shine: [1, 0.9, 0.72], wood: 0.05, mirror: 0.8, sky: [1.6, 0.9, [0.01, 0.012, 0.014]], sun: [0xffe2b4, 13, 1.17], aim: [0.04, 0, -1.1], hemi: [0xa9c4d6, 0x9a7a50, 1.3], back: [0x9fc4ff, 0.9], front: [0xcfe0ff, 0.7], shade: 0.55, far: [0.2, 3.5], smoke: [0.86, 0.76, 0.6] },
  },
};
const ORDER = Object.keys(DESKS);

// 選べる戦場。「順番に」は、1試合ごとに次の戦場へ替わる
export const DESK_CHOICES = [["turn", "順番に"], ...ORDER.map((id) => [id, DESKS[id].name])];
export const isDeskChoice = (x) => DESK_CHOICES.some(([id]) => id === x);
// no 試合目（1から）の戦場
export const deskFor = (choice, no) => (Object.hasOwn(DESKS, choice) ? choice : ORDER[(Math.max(1, no) - 1) % ORDER.length]);
