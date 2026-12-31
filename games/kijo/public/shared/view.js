// 見本の机を写したカメラの位置と、机の上の点が画面のどこに写るか（9:16 の画面の左上が 0,0、右下が 1,1）。
import { startPose } from "../solo/kijo/track.js";

const TILT = Math.atan2(1, 0.9);
export const POSE = startPose([0, -Math.cos(TILT), -Math.sin(TILT)]);
export const FOCAL = 0.72; // 焦点距離 ÷ 画面の長い辺
export const ASPECT = 9 / 16;
export const HEIGHT_STEP = 0.002; // 升目の高さの刻み

export function onScreen(x, y, z) {
  const { R, t } = POSE;
  const cx = R[0] * x + R[1] * y + R[2] * z + t[0], cy = R[3] * x + R[4] * y + R[5] * z + t[1], depth = R[6] * x + R[7] * y + R[8] * z + t[2];
  return depth < 0.2 || depth > 2 ? null : { u: ((cx / depth) * FOCAL) / ASPECT + 0.5, v: (cy / depth) * FOCAL + 0.5, depth };
}
