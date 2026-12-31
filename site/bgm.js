// BGM の共通部品。ゲームからは /sound.js の createSound を使う（声・効果音・BGM の3つを、1つの「音」のパネルにまとめる）。
// 曲の一覧は /bgm/tracks.json。1行足せば曲が増える。声（/voice.js）が流れている間は、自動で音量を下げる。
const DUCK = 0.3; // 声の間の音量
const FADE = 0.5; // 曲を替える・止める時に、小さくしていく長さ（秒）
export const NONE = "none";

const read = (key) => { try { return JSON.parse(localStorage.getItem(key)) ?? {}; } catch { return {}; } };
const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* 覚えられないだけ */ } };

// audience: 会場で映す画面なら true。最初から鳴らすのはこの画面だけにする
// track: このゲームの最初の曲（tracks.json の id）。遊ぶ人が選んだ後は、選んだ曲を全部のゲームで使う
// 返り値: el = 入切・曲・音量、hush(秒) = その間だけ音を消す（ダウトの後の静けさなど）、level(0〜1) = 場面に合わせた大きさ、suggest(曲の id) = 場面に合わせた曲、pause()・resume() = 止める・また始める、open() = 音が出る状態か
export function createBgm({ audience = false, track = null } = {}) {
  const key = `arena-bgm-${audience ? "audience" : "player"}`, saved = read(key);
  let on = typeof saved.on === "boolean" ? saved.on : audience, volume = saved.volume >= 0 && saved.volume <= 1 ? saved.volume : 0.35, picked = typeof saved.track === "string" ? saved.track : null;
  let audio = null, master = null, scene = null, duck = null, speaking = false, list = [], playing = null, turn = 0, mood = 1, quiet = 0, hint = null;

  const Context = window.AudioContext ?? window.webkitAudioContext, isOpen = () => audio?.state === "running";
  const slide = (param, value, seconds) => param?.setTargetAtTime(value, audio.currentTime, seconds / 3);
  const now = () => list.find((x) => x.id === picked) ?? list.find((x) => x.id === hint) ?? list.find((x) => x.id === track) ?? list[0];
  // 一覧や曲を読み込めなくても、BGM が鳴らないだけで、ゲームは止めない
  let known = null, asking = false, again = false, paused = false;
  const get = () => fetch("/bgm/tracks.json").then((r) => (r.ok ? r.json() : [])).then((x) => { list = x; fill(); }).catch(() => {});
  // 読み込んでいる途中でもう一度頼まれたら、失敗した時に取り直す。頼まれていなければ、くり返さない
  async function fetchList() { do { again = false; await get(); } while (again && !list.length); asking = false; }
  function ask() { if (list.length) return; if (asking) { again = true; return; } asking = true; known = fetchList(); }
  ask();

  // ブラウザは、画面が一度押されるまで音を出させない
  function wake() {
    if (!on || paused || !Context) return Promise.resolve();
    if (!audio) try {
      audio = new Context(); [master, scene, duck] = [volume, mood, speaking ? DUCK : 1].map((v) => { const g = audio.createGain(); g.gain.value = v; return g; });
      duck.connect(scene); scene.connect(master); master.connect(audio.destination); audio.onstatechange = draw;
    } catch { audio = null; }
    return Promise.resolve(audio && !isOpen() ? audio.resume() : null).catch(() => {}).then(() => { draw(); return start(); });
  }
  function fadeOut() {
    if (!playing) return;
    const { source, out } = playing; playing = null; slide(out.gain, 0, FADE);
    try { source.stop(audio.currentTime + FADE * 2); } catch { /* もう止まっている */ }
  }
  // 選んだ曲だけを読み込んで、繰り返す。loop は、繰り返す範囲（秒）。前後に続きの音が付いているので、端末ごとの mp3 の頭のずれがあっても途切れない
  async function start() {
    await known; const t = now(); if (!on || paused || !isOpen() || !t) return;
    const mine = ++turn; if (playing?.id === t.id) return; // 読み込んでいる間に元の曲へ戻された時は、後から届いた曲を鳴らさない
    try {
      const res = await fetch(`/bgm/${t.file}`), buffer = res.ok && await audio.decodeAudioData(await res.arrayBuffer());
      if (!buffer || mine !== turn || !on || playing?.id === t.id) return;
      fadeOut(); const source = audio.createBufferSource(), out = audio.createGain();
      source.buffer = buffer; source.loop = true; if (t.loop) [source.loopStart, source.loopEnd] = t.loop;
      out.gain.value = 0; source.connect(out); out.connect(duck); source.start(0, t.loop?.[0] ?? 0); slide(out.gain, 1, FADE); playing = { id: t.id, source, out };
    } catch { /* BGM が鳴らないだけ */ }
  }
  function halt() { turn++; fadeOut(); }

  for (const type of ["click", "keydown"]) addEventListener(type, () => { if (on && !isOpen()) wake(); });
  // 裏に回ったタブでは止める。会場の PC で次の部屋を開いた時に、前の部屋の曲と重ならないようにする
  const rest = () => { audio?.suspend?.()?.catch?.(() => {}); }, back = () => { if (on && audio && !document.hidden) audio.resume?.()?.then?.(start)?.catch?.(() => {}); };
  addEventListener("pagehide", rest); addEventListener("pageshow", back); addEventListener("visibilitychange", () => (document.hidden ? rest() : back()));
  addEventListener("arena-voice", (e) => { speaking = !!e.detail?.speaking; slide(duck?.gain, speaking ? DUCK : 1, speaking ? 0.2 : 0.8); });

  /* ---------- 操作 ---------- */
  const el = document.createElement("div"), button = document.createElement("button"), select = document.createElement("select"), slider = document.createElement("input");
  el.className = "voice bgm"; button.type = "button"; button.className = "btn small plain"; select.setAttribute("aria-label", "BGM の曲");
  for (const [k, v] of Object.entries({ type: "range", min: "0", max: "100", "aria-label": "BGM の音量" })) slider.setAttribute(k, v);
  slider.value = String(Math.round(volume * 100));
  const option = (value, text) => { const o = document.createElement("option"); o.value = value; o.textContent = text; return o; };
  function fill() { select.replaceChildren(option(NONE, "なし"), ...list.map((x) => option(x.id, x.name))); draw(); }
  function draw() { button.textContent = on ? "🎵 BGM ON" : "🎵 BGM OFF"; button.setAttribute("aria-pressed", String(on)); slider.hidden = !on; select.value = on && now() ? now().id : NONE; }
  const save = () => write(key, { on, volume, ...(picked && { track: picked }) });
  async function set(next) { on = next; save(); draw(); if (on) await wake(); else halt(); }
  button.addEventListener("click", () => set(!on));
  select.addEventListener("change", () => { if (select.value === NONE) return set(false); picked = select.value; return set(true); });
  slider.addEventListener("input", () => { volume = Math.min(1, Math.max(0, Number(slider.value) / 100)); if (master) master.gain.value = volume; save(); });
  el.append(button, select, slider); fill();

  function hush(seconds) { clearTimeout(quiet); slide(scene?.gain, 0, 0.15); quiet = setTimeout(() => slide(scene?.gain, mood, 0.6), seconds * 1000); }
  function level(x) { mood = Math.min(1, Math.max(0, x)); slide(scene?.gain, mood, 1); }
  // 場面に合わせて曲を替える（決勝・表彰など）。null で、このゲームの最初の曲に戻す。遊ぶ人が自分で曲を選んだ後は、選んだ曲のまま
  function suggest(id) { if (id === hint) return; hint = id; draw(); start(); }
  // しばらく曲を止める・また始める（部屋を作れず、同じ道具でもう一度始める時など）。遊ぶ人の設定は変えない。止めている間に押されても鳴らない。
  // resume は、前に読み込めなかった一覧と曲も取り直す。押された時の処理の中で、await より前に呼ぶ
  function pause() { paused = true; halt(); }
  function resume() { paused = false; ask(); wake(); }
  // 部屋に入れなくなり、パネルが画面から消える時に呼ぶ。設定は変えない。この後は resume でも始まらない
  function end() { on = false; draw(); halt(); }
  return { el, hush, level, suggest, pause, resume, end, open: isOpen, on: () => on };
}
