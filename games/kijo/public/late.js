// 観戦の画面は、試合の間だけ、届いた物を全部 AHEAD 秒遅らせて出す。先に stage が見せ場を知り、起きる前にカメラを向けられる
export const AHEAD = 2;
// m を遅らせるか。queued: もう待っている物がある ／ last: 最後に描いた場面
// すぐ出してよい場面は、始まる前（t が 0。紹介で写す兵士）だけ。途中から開いた画面にいまの場面をすぐ出すと、推しと予想を、倒れたのを見てから変えられる
export const waits = (m, { me, playing, queued, last }) => !me && (queued || playing) && !(m.type === "frame" && m.t === 0 && playing && !last);
