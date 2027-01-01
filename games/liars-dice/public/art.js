// 絵はすべてここで描く SVG。色の定義（defs）は1か所にまとめ、installDefs() で最初に1回だけ置く。
import { svg } from "./util.js";

const DEFS = `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
  <linearGradient id="gold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fffbe0"/><stop offset=".3" stop-color="#ffdc68"/><stop offset=".53" stop-color="#f5a81c"/><stop offset=".56" stop-color="#a65a08"/><stop offset=".7" stop-color="#ffc53a"/><stop offset="1" stop-color="#fff2b4"/></linearGradient>
  <linearGradient id="dieFace" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset=".55" stop-color="#eef1fa"/><stop offset="1" stop-color="#c3cbe2"/></linearGradient>
  <linearGradient id="dieInner" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#e3e8f5"/></linearGradient>
  <radialGradient id="pip" cx=".4" cy=".32" r=".75"><stop offset="0" stop-color="#02040a"/><stop offset=".7" stop-color="#141a2e"/><stop offset="1" stop-color="#5a658a"/></radialGradient>
  <radialGradient id="pipOne" cx=".4" cy=".32" r=".75"><stop offset="0" stop-color="#a30a30"/><stop offset=".7" stop-color="#e01e4c"/><stop offset="1" stop-color="#ff8aa5"/></radialGradient>
  <linearGradient id="hidden" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3a4670"/><stop offset="1" stop-color="#171e38"/></linearGradient>
  <linearGradient id="leather" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#2a0f12"/><stop offset=".22" stop-color="#8d3a2c"/><stop offset=".42" stop-color="#5c2320"/><stop offset="1" stop-color="#1b090d"/></linearGradient>
  <linearGradient id="band" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#7a4706"/><stop offset=".22" stop-color="#fff0a8"/><stop offset=".45" stop-color="#f0a824"/><stop offset="1" stop-color="#6b3c04"/></linearGradient>
  <radialGradient id="glow"><stop offset="0" stop-color="#ffd971" stop-opacity=".75"/><stop offset="1" stop-color="#ffb52e" stop-opacity="0"/></radialGradient>
</defs></svg>`;
export const installDefs = () => document.body.prepend(svg(DEFS));

/* ---------- サイコロ ---------- */
const A = 27, M = 50, Z = 73;
const PIPS = { 1: [[M, M]], 2: [[A, A], [Z, Z]], 3: [[A, A], [M, M], [Z, Z]], 4: [[A, A], [Z, A], [A, Z], [Z, Z]], 5: [[A, A], [Z, A], [M, M], [A, Z], [Z, Z]], 6: [[A, A], [Z, A], [A, M], [Z, M], [A, Z], [Z, Z]] };
const pips = (n, r = 9.5) => PIPS[n].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="${n === 1 ? r * 1.65 : r}" fill="url(#${n === 1 ? "pipOne" : "pip"})"/>`).join("");
const body = (fill, inner) => `<rect class="edge" x="3" y="13" width="94" height="92" rx="23"/><rect x="3" y="2" width="94" height="94" rx="23" fill="url(#${fill})"/>${inner}`;

export const die = (n, cls = "") => svg(`<svg class="die ${cls}" viewBox="0 0 100 108" role="img" aria-label="${n}の目">${body("dieFace", `<rect x="9" y="7" width="82" height="82" rx="18" fill="url(#dieInner)"/><g transform="translate(0 -2)">${pips(n)}</g>`)}</svg>`);
export const mystery = () => svg(`<svg class="die secret" viewBox="0 0 100 108" role="img" aria-label="見えないサイコロ">${body("hidden", '<rect x="9" y="7" width="82" height="82" rx="18" fill="none" stroke="#fff" stroke-opacity=".16" stroke-width="2"/><text x="50" y="68" text-anchor="middle" class="display" font-size="54" fill="#cfd8f5">？</text>')}</svg>`);
// 宣言の個数に足りなかった分の空き枠
export const emptySlot = () => svg('<svg class="die slot" viewBox="0 0 100 108" aria-hidden="true"><rect x="6" y="6" width="88" height="92" rx="21" fill="none" stroke="#93a1c2" stroke-width="4" stroke-dasharray="10 9"/></svg>');

// 斜めから見た立方体。正方形の面を3つの行列で張り付ける
const FACES = [["matrix(.866 .5 -.866 .5 0 -100)", "#ffffff"], ["matrix(.866 .5 0 1 -86.6 -50)", "#d3daec"], ["matrix(.866 -.5 0 1 0 0)", "#a3aecb"]];
const cube = (faces, x, y, s, spin = 0) => `<g transform="translate(${x} ${y}) rotate(${spin}) scale(${s})">${FACES.map(([m, fill], i) => `<g transform="${m}"><rect width="100" height="100" rx="13" fill="${fill}" stroke="${fill}" stroke-width="3"/>${pips(faces[i], 9)}</g>`).join("")}</g>`;

/* ---------- 中央のカップ。「嘘」の印が闘技場の紋章 ---------- */
export const cupScene = () => svg(`<svg class="cup" viewBox="0 0 600 470" aria-hidden="true">
  <ellipse cx="300" cy="392" rx="290" ry="72" fill="url(#glow)"/>
  <ellipse cx="300" cy="398" rx="212" ry="38" fill="#000" opacity=".55"/>
  <path d="M196 44 Q300 12 404 44 L456 372 Q300 428 144 372Z" fill="url(#leather)"/>
  <path d="M196 44 Q300 12 404 44 Q300 74 196 44Z" fill="#a9503c"/>
  <path d="M190 80 Q300 112 410 80 L414 108 Q300 141 186 108Z" fill="url(#band)"/>
  <path d="M150 335 Q300 392 450 335 L456 372 Q300 428 144 372Z" fill="url(#band)"/>
  <circle cx="300" cy="226" r="78" fill="#1b090d"/><circle cx="300" cy="226" r="70" fill="none" stroke="url(#gold)" stroke-width="7"/>
  <text x="300" y="262" text-anchor="middle" class="display" font-size="98" fill="url(#gold)">嘘</text>
  ${cube([5, 3, 6], 108, 368, 0.62, -8)}${cube([1, 4, 2], 494, 372, 0.66, 9)}${cube([6, 2, 3], 392, 424, 0.43, -4)}
</svg>`);

/* ---------- 両端のモンスター ---------- */
const mirror = (x) => `${x}<g transform="matrix(-1 0 0 1 300 0)">${x}</g>`;
// 青: 狐面の計算獣
const FOX = `<svg class="beast blue" viewBox="0 0 300 340" aria-hidden="true">
  ${mirror('<polygon points="28,4 118,92 52,158" fill="#0b5d8a"/><polygon points="44,36 100,94 62,136" fill="#00d4ff" opacity=".55"/><polygon points="50,158 18,232 74,262" fill="#083a5c"/>')}
  <polygon points="150,80 118,92 52,158 48,214 100,286 150,334" fill="#1286b8"/><polygon points="150,80 182,92 248,158 252,214 200,286 150,334" fill="#0a5480"/>
  ${mirror('<polygon points="52,158 118,92 128,170" fill="#25b4e6" opacity=".55"/><polygon points="48,214 112,232 100,286" fill="#062b47" opacity=".8"/><polygon class="eye" points="72,176 136,206 120,220 84,206"/>')}
  <polygon points="150,80 168,150 150,196 132,150" fill="#8df0ff"/><polygon points="150,206 178,284 150,334 122,284" fill="#d9f8ff"/><polygon points="150,310 164,322 150,336 136,322" fill="#04101f"/>
  <path d="M100 286 L62 312 M200 286 L238 312 M108 264 L58 280 M192 264 L242 280" stroke="#8df0ff" stroke-width="3" fill="none"/>
</svg>`;
// 赤: 牙をむく鬼
const ONI = `<svg class="beast red" viewBox="0 0 300 340" aria-hidden="true">
  ${mirror('<path d="M112 86 Q50 74 36 2 Q74 52 138 60Z" fill="#ffd9a0"/><path d="M112 86 Q50 74 36 2 Q58 62 120 74Z" fill="#c98a4a"/><polygon points="52,150 10,132 40,206" fill="#7d0f33"/>')}
  <polygon points="150,58 96,78 52,140 50,232 100,304 150,332" fill="#d81f50"/><polygon points="150,58 204,78 248,140 250,232 200,304 150,332" fill="#940f38"/>
  ${mirror('<polygon points="60,146 140,184 138,204 66,172" fill="#4a0520"/><polygon class="eye" points="74,184 134,210 116,222 82,208"/><polygon points="52,228 92,240 100,304" fill="#5c0828" opacity=".8"/>')}
  <polygon points="150,86 164,132 150,172 136,132" fill="#ffcf4a"/><polygon points="150,192 172,232 128,232" fill="#5c0828"/>
  <polygon points="88,248 212,248 190,300 110,300" fill="#1a0210"/>
  ${mirror('<polygon points="100,300 122,300 104,232" fill="#fff3dc"/><polygon points="126,248 146,248 136,266" fill="#fff3dc"/>')}
</svg>`;
// 崖っぷちの姿。後ろに炎を背負い、目の色が変わる（style.css の .awake）
const AURA = '<polygon class="aura" points="150,-58 176,6 214,-44 226,24 280,-22 272,52 334,40 296,112 350,134 300,182 342,236 282,250 300,318 226,300 150,352 74,300 0,318 18,250 -42,236 0,182 -50,134 4,112 -34,40 28,52 20,-22 74,24 86,-44 124,6"/>';
export const beast = (side, awake = false) => { const art = side === "blue" ? FOX : ONI; return svg(awake ? art.replace('class="beast ', 'class="beast awake ').replace(">", `>${AURA}`) : art); };

/* ---------- タイトルロゴ ---------- */
// textLength で幅を固定するので、書体の読み込みに失敗しても枠からはみ出さない
function lettering(text, x, y, size, width) {
  const at = (dy, attrs) => `<text x="${x}" y="${y + dy}" font-size="${size}" textLength="${width}" lengthAdjust="spacingAndGlyphs" text-anchor="middle" ${attrs}>${text}</text>`;
  const depth = [18, 15, 12, 9, 6, 3].map((d) => at(d, `fill="#5b2b04" stroke="${d === 18 ? "#05060c" : "#5b2b04"}" stroke-width="${d === 18 ? 24 : 17}"`)).join("");
  return depth + at(0, 'fill="#05060c" stroke="#05060c" stroke-width="20"') + at(0, 'fill="url(#gold)" stroke="#fff6cf" stroke-width="2"');
}
const LOGO = {
  wide: `<svg class="logo wide" viewBox="0 0 1400 230" role="img" aria-label="ライアーズダイス"><g class="display" stroke-linejoin="round">${lettering("ライアーズダイス", 700, 166, 146, 1150)}</g>${cube([1, 5, 3], 62, 118, 0.52, -12)}${cube([6, 4, 2], 1338, 118, 0.52, 12)}</svg>`,
  tall: `<svg class="logo tall" viewBox="0 0 800 420" role="img" aria-label="ライアーズダイス"><g class="display" stroke-linejoin="round">${lettering("ライアーズ", 400, 168, 152, 750)}${lettering("ダイス", 400, 368, 176, 520)}</g>${cube([1, 5, 3], 72, 306, 0.6, -12)}${cube([6, 4, 2], 728, 306, 0.6, 12)}</svg>`,
};
export const logo = (shape) => svg(LOGO[shape]);
