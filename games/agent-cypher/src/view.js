// 役割ごとに、見せてよいものだけを組み立てる。作戦を守る境目はここ。
//   作戦の文と行動の一覧は、本人と、本人が公開に同意した時にだけ出す。
//   同意した人の分も、出すのは文だけで、自分が出た戦いの結果と、優勝した時の表彰に限る。
import { showDefaults } from "../public/shows.js";
import { cupMatches, guessHits, guessMatch, guessRace, matchLabel, qualifiers, rightOnes, scored, seers, settled, stageMatches, totals, favorites, STAGE } from "./cup.js";

const told = (r, key, now) => now >= (r.award?.[key] ?? 0);
const planIsOpen = (r, id, now) => (r.phase === "result" ? !!r.match?.players.includes(id) : r.phase === "champion" && r.cup.champion === id && told(r, "champion", now));

function entrant(r, p, here, now) {
  const l = p.loadout, x = { id: p.id, name: p.name, type: l?.type ?? "standard", bot: !!p.bot, saved: !!l, here: !!here[p.id] };
  if (r.phase !== "lobby") x.stats = l?.stats ?? null;
  // 公開してよいかは、今の同意（live）だけで決める。画面の同意の欄が空なのに、前の作りの同意で公開しないように
  if (!p.bot && p.live && l && planIsOpen(r, p.id, now)) x.plan = { text: l.text };
  return x;
}
const rows = (m) => (m.ranking ? scored(m).map(({ who, ...r }) => ({ ...r, slot: m.slots[who], damage: Math.round(r.damage / 100), hp: Math.ceil(m.stats[who].hp / 100), outAt: m.stats[who].outAt })) : null);
// 効いた一行。いちばんダメージを与えた行の、本人が書いた文。公開してよいと答えた人の分だけ
function bestLine(r, m, id) {
  const p = r.players.find((x) => x.id === id), i = m.players.indexOf(id), dealt = m.dealt?.[i]; if (!p || p.bot || !p.live || !dealt) return null;
  const sum = m.stats[i].damage, n = dealt.indexOf(Math.max(...dealt)), text = m.rules[i][n]?.source?.trim().replace(/[。、]+$/u, "");
  return sum > 0 && dealt[n] >= sum * 0.2 && text ? { text, share: Math.round((dealt[n] / sum) * 100) } : null; // 2割に届かない行と、だれにもダメージを与えなかった時は「効いた」とは言えない
}
const neat = (t) => t.map(({ id, points, kills, damage, last, each, place, drawn }) => ({ id, points, kills, damage: Math.round(damage / 100), last, each, place, drawn }));

// 決勝の点を、下の順位から1人ずつ開く。2戦目までの点は最初から見せ、3戦目の点は、発表した人の分だけ送る
const TIE = [["kills", "撃破数の差"], ["damage", "与えたダメージの差"], ["last", "3戦目の順位の差"]];
function raceView(r, now) {
  const fights = stageMatches(r.cup, "final"), end = totals(fights, r.cup.lots), all = told(r, "champion", now), [a, b] = end;
  const v = { on: told(r, "race", now), rows: fights[0].players.map((id) => ({ id, each: end.find((x) => x.id === id).each.slice(0, 2) })), open: Object.fromEntries(end.filter((x) => all || (x.place > 2 && told(r, `place${x.place}`, now))).map((x) => [x.id, { place: x.place, last: x.each[2], points: x.points }])) };
  if (all && a.points === b.points) v.tie = TIE.find(([k]) => a[k] !== b[k])?.[1] ?? "抽選";
  return v;
}
function cupView(r, now) {
  const c = r.cup, done = (m) => m.ranking && !(m === c.matches[c.at] && r.phase === "battle");
  const sum = (stage, g) => neat(totals(stageMatches(c, stage, g).filter(done), c.lots));
  // 準決勝の組と、準決勝・決勝の開始位置は、その戦いの紹介まで画面へ送らない。作戦を直す人が、位置を知ってから書けてしまう
  const v = { groups: c.groups, qual: c.groups.map((_, g) => sum("qual", g)), semi: (c.groups.length < 5 ? [] : [0, 1]).map((g) => ({ players: c.at >= 10 + g ? c.semis.slice(g * 4, g * 4 + 4) : [], rows: sum("semi", g) })), finalists: c.finalists, final: sum("final"),
    table: c.table && { kind: c.table.kind, group: c.table.group }, matchNo: c.at + 1, matchTotal: cupMatches(c) };
  if (c.table?.kind === "qualified") { const q = qualifiers(c); Object.assign(v.table, { firsts: q.firsts, seconds: q.seconds, race: neat(q.race) }); }
  // 優勝者と合計点は、表彰まで画面へ送らない。最後の戦いの結果の画面では、その戦いの順位だけを出す
  if (r.phase === "vote" || (r.phase === "result" && c.at === cupMatches(c) - 1)) v.final = [];
  if (r.phase === "vote") v.voted = Object.keys(c.votes).length;
  // 表彰は、それぞれを発表する時刻（award）が来るまで、誰の画面にも送らない
  if (r.phase === "champion") { v.award = r.award; if (r.award?.race) v.race = raceView(r, now); if (told(r, "champion", now)) v.champion = c.champion; else v.final = []; if (told(r, "favorite", now)) v.favorites = favorites(c.votes); if (told(r, "seers", now)) v.seers = seers(c); }
  const open = guessMatch(c, r.phase, r.editing), m = open ?? (["battle", "result"].includes(r.phase) ? c.matches[c.at] : null);
  if (m) { // 誰が誰を選んだかは、本人にしか見せない。みんなには、それぞれ何人が選んだかだけ
    const picks = Object.values(m.guesses ?? {}), players = r.phase === "edit" ? r.editing : m.players; v.guess = { open: !!open, players, count: Object.fromEntries(players.map((id) => [id, picks.filter((x) => x === id).length])) };
    // 結果の画面では、当てた人の名前だけを出す。外した人が誰を選んだかは出さない
    if (r.phase === "result") Object.assign(v.guess, { total: picks.length, right: rightOnes(m, m.guesses), calls: Object.keys(m.calls ?? {}).length, called: rightOnes(m, m.calls) });
  }
  if (r.phase === "table") v.guessRace = guessRace(c).filter((x) => x.place <= 3).slice(0, 5);
  return v;
}

// who = { role: "host" | "watch" | "join" | "player", player? }
export function buildView(r, who, { now, here, aiReady, canEdit }) {
  const v = { role: who.role, mode: r.mode, phase: r.phase, step: r.step, rev: r.rev, now, aiReady, count: r.players.filter((p) => !p.bot).length, capacity: r.capacity };
  if (who.role === "join") return { ...v, full: v.count >= r.capacity, open: r.phase === "lobby" };
  v.entrants = r.players.map((p) => entrant(r, p, here, now));
  v.canRun = who.role === "host" || !!who.player?.owner;
  if (r.mode === "cup") v.show = { ...showDefaults(), ...r.show };
  if (r.phase === "lobby" && (who.role !== "player" || who.player.owner)) v.joinToken = r.tokens.join;
  if (v.canRun) v.watchToken = r.tokens.watch;
  const m = r.match, climb = m ? m.climb : r.mode === "battle" && r.phase === "lobby" ? { at: 0, lap: 1, ...r.climb } : null; if (climb && v.count === 1) v.climb = climb; // 一人で遊ぶ時の勝ち抜き
  if (m) {
    v.match = { id: m.id, no: m.no, label: r.cup ? matchLabel(m) : `第${m.no}戦`, stage: r.cup ? STAGE[m.stage] : null, players: m.players, slots: m.slots, arena: m.arena ?? null };
    if (r.phase === "battle") Object.assign(v.match, { startsAt: r.startsAt, endsAt: r.nextAt });
    if (r.phase === "battle") v.match.roars = { on: !!m.stands && { ...showDefaults(), ...r.show }.roar, list: m.players.flatMap((id, who) => (m.roars?.[id] ? [{ who, ...m.roars[id] }] : [])) };
    // 最終対決の予想。始まる時刻までは、残る2機が分かってしまうので送らない。誰が誰を選んだかは、本人にしか見せない
    if (r.phase === "battle" && m.duel && now >= m.duel.from) { const picks = Object.values(m.calls ?? {}); v.match.duel = { ...m.duel, count: m.duel.bots.map((id) => picks.filter((x) => x === id).length) }; }
    if (r.phase === "result") {
      v.match.rows = rows(m); for (const x of v.match.rows) { const best = x.dq ? null : bestLine(r, m, x.id); if (best) x.best = best; }
      if (r.cup && { ...showDefaults(), ...r.show }.secret && r.cup.at === cupMatches(r.cup) - 1 && !settled(r.cup)) { v.match.sealed = true; for (const x of v.match.rows) delete x.points; } // 最後の戦いの点は、表彰まで伏せる
    }
  }
  if (r.phase === "gift") v.gift = { until: r.nextAt, picked: m.gift ?? null, votes: m.gift ? m.votes : null }; // 途中の割れ方は送らない
  if (m && r.phase !== "ready") v.match.gift = m.gift ?? null;
  // 観客席の鍵。会場の画面の鍵は観戦と司会者へ、手元の鍵は、出番でない人と、もう脱落した人にだけ渡す
  if (r.seats && r.phase !== "lobby") { if (who.role !== "player") v.crowd = { room: r.id, key: r.seats.screen }; else if (m && ((r.phase === "gift" && !m.players.includes(who.player.id)) || (r.phase === "battle" && m.outs && (!m.players.includes(who.player.id) || now >= (m.outs[who.player.id] ?? Infinity))))) v.crowd = { room: r.id, key: r.seats.keys[who.player.id] ?? null }; }
  if (r.phase === "edit") v.edit = { until: r.nextAt, who: r.editing, arena: r.cup?.matches[r.cup.at + 1]?.arena ?? null }; // 次の戦場。壁に隠れる作戦などを、直せるうちに知らせる
  if (r.cup) v.cup = cupView(r, now);
  if (who.player) {
    const p = who.player;
    // 同意の欄は、戦闘中も含む今の同意（live）だけを入れておく。前の作りの同意しかない人が、読まずに保存し直しただけで、戦闘中に文が出ないように
    v.me = { id: p.id, name: p.name, owner: !!p.owner, consent: !!p.live, loadout: p.loadout, draft: p.draft, canEdit, locked: r.phase !== "lobby", vote: r.cup?.votes[p.id] ?? null };
    if (v.cup?.guess) { const g = guessMatch(r.cup, r.phase, r.editing) ?? r.cup.matches[r.cup.at]; Object.assign(v.me, { guess: g.guesses?.[p.id] ?? null, call: ["battle", "result"].includes(r.phase) ? g.calls?.[p.id] ?? null : null, hits: ["battle"].includes(r.phase) ? null : guessHits(r.cup)[p.id] ?? 0 }); }
    if (["lobby", "edit"].includes(r.phase)) v.me.last = p.last ?? null;
    if (r.phase === "result" && m?.used) { const i = m.players.indexOf(p.id); if (i >= 0) v.me.used = { rules: m.rules[i], ticks: m.used[i], shade: m.shade?.[i] ?? [] }; }
  }
  return v;
}
