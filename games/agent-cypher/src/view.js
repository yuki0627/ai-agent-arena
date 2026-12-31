// 役割ごとに、見せてよいものだけを組み立てる。作戦を守る境目はここ。
//   作戦の文と行動の一覧は、本人と、本人が公開に同意した時（対戦中と結果の画面）にだけ出す。
import { matchLabel, qualifiers, scored, stageMatches, totals, favorites, STAGE } from "./cup.js";
import { ruleText } from "../public/rules.js";

const OPEN_PHASES = ["battle", "result", "table", "vote", "champion"];

function entrant(r, p, here) {
  const l = p.loadout, x = { id: p.id, name: p.name, type: l?.type ?? "standard", bot: !!p.bot, saved: !!l, here: !!here[p.id] };
  if (r.phase !== "lobby") x.stats = l?.stats ?? null;
  if (!p.bot && p.consent && l && OPEN_PHASES.includes(r.phase)) x.plan = { text: l.text, rules: l.rules.map(ruleText) };
  return x;
}
const rows = (m) => (m.ranking ? scored(m).map(({ who, ...r }) => ({ ...r, slot: m.slots[who], damage: Math.round(r.damage / 100), hp: Math.ceil(m.stats[who].hp / 100), outAt: m.stats[who].outAt })) : null);
const neat = (t) => t.map(({ id, points, kills, damage, last, each, place, drawn }) => ({ id, points, kills, damage: Math.round(damage / 100), last, each, place, drawn }));

function cupView(r) {
  const c = r.cup, done = (m) => m.ranking && !(m === c.matches[c.at] && r.phase === "battle");
  const sum = (stage, g) => neat(totals(stageMatches(c, stage, g).filter(done), c.lots));
  const v = { groups: c.groups, qual: c.groups.map((_, g) => sum("qual", g)), semi: [0, 1].map((g) => ({ players: c.semis?.slice(g * 4, g * 4 + 4) ?? [], rows: sum("semi", g) })), finalists: c.finalists, final: sum("final"),
    table: c.table && { kind: c.table.kind, group: c.table.group }, matchNo: c.at + 1, matchTotal: 15 };
  if (c.table?.kind === "qualified") { const q = qualifiers(c); Object.assign(v.table, { firsts: q.firsts, seconds: q.seconds, race: neat(q.race) }); }
  if (["vote", "champion"].includes(r.phase)) { v.champion = c.champion; v.voted = Object.keys(c.votes).length; }
  if (r.phase === "champion") v.favorites = favorites(c.votes);
  return v;
}

// who = { role: "host" | "watch" | "join" | "player", player? }
export function buildView(r, who, { now, here, aiReady }) {
  const v = { role: who.role, mode: r.mode, phase: r.phase, step: r.step, rev: r.rev, now, aiReady, count: r.players.filter((p) => !p.bot).length, capacity: r.capacity };
  if (who.role === "join") return { ...v, full: v.count >= r.capacity, open: r.phase === "lobby" };
  v.entrants = r.players.map((p) => entrant(r, p, here));
  v.canRun = who.role === "host" || !!who.player?.owner;
  if (r.phase === "lobby" && (who.role !== "player" || who.player.owner)) v.joinToken = r.tokens.join;
  if (v.canRun) v.watchToken = r.tokens.watch;
  const m = r.match;
  if (m) {
    v.match = { id: m.id, no: m.no, label: r.cup ? matchLabel(m) : `第${m.no}戦`, stage: r.cup ? STAGE[m.stage] : null, players: m.players, slots: m.slots };
    if (r.phase === "battle") Object.assign(v.match, { startsAt: r.startsAt, endsAt: r.nextAt });
    if (["result"].includes(r.phase)) v.match.rows = rows(m);
  }
  if (r.phase === "edit") v.edit = { until: r.nextAt, who: r.editing };
  if (r.cup) v.cup = cupView(r);
  if (who.player) {
    const p = who.player;
    v.me = { id: p.id, name: p.name, owner: !!p.owner, consent: !!p.consent, loadout: p.loadout, draft: p.draft, canEdit: r.phase === "lobby" || (r.phase === "edit" && r.editing.includes(p.id)), locked: r.phase !== "lobby", vote: r.cup?.votes[p.id] ?? null };
    if (r.phase === "result" && m?.used) { const i = m.players.indexOf(p.id); if (i >= 0) v.me.used = { rules: m.rules[i], ticks: m.used[i] }; }
  }
  return v;
}
