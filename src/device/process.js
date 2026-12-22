// Turns tracked time into processes: how each one runs today, and the numbers to steer by.

import { KINDS, PRICE, kindOf, placeOf } from './advise.js';
import { BLUEPRINTS } from './blueprints.js';
import { dayKey } from '../mine.js';

const LINK_MS = 10 * 60_000;
const BREAK_MS = 5 * 60_000;
const NOT_WORK = new Set(['personal', 'other']);
const MESSAGES = new Set(['email', 'chat']);
// A redesigned process has AI do more of the work, so it reads and writes more. Our assumption.
const REDESIGN_TOKENS = 2;

/** Places in the order they were used, with the pause before each. Repeats in a row become one visit. */
function visits(spans) {
  const out = [];
  let end = null;
  for (const s of [...spans].sort((a, b) => a.ts - b.ts)) {
    const gap = end === null ? Infinity : s.ts - end;
    const last = out.at(-1);
    if (last && last.place === placeOf(s) && last.kind === kindOf(s) && gap <= BREAK_MS) last.secs += s.secs;
    else out.push({ place: placeOf(s), kind: kindOf(s), ts: s.ts, secs: s.secs, gap });
    end = s.ts + s.secs * 1000;
  }
  return out;
}

/** How a process runs today: the places it uses, and how often you move between them. Observed, not assumed. */
function mapOf(kinds, all) {
  const places = new Map();
  const links = new Map();
  const at = (v) => {
    if (!places.has(v.place)) places.set(v.place, { place: v.place, secs: 0, visits: 0, own: false, moves: 0 });
    return places.get(v.place);
  };
  all.forEach((v, i) => {
    const own = kinds.includes(v.kind);
    if (own) {
      const p = at(v);
      p.own = true; p.secs += v.secs; p.visits += 1;
    }
    const before = all[i - 1];
    if (!before || v.gap > LINK_MS || before.place === v.place || NOT_WORK.has(v.kind) || NOT_WORK.has(before.kind)) return;
    if (!own && !kinds.includes(before.kind)) return;
    const key = [before.place, v.place].sort().join('\n');
    links.set(key, (links.get(key) ?? 0) + 1);
    at(before).moves += 1;
    at(v).moves += 1;
  });
  const list = [...places.values()];
  const nodes = [
    ...list.filter((p) => p.own).sort((a, b) => b.secs - a.secs).slice(0, 3),
    // Neighbours outside the process show where work comes from and goes to.
    ...list.filter((p) => !p.own && p.moves >= 3).sort((a, b) => b.moves - a.moves).slice(0, 2),
  ];
  const names = nodes.map((n) => n.place);
  return {
    nodes,
    links: [...links].map(([k, count]) => ({ between: k.split('\n'), count }))
      .filter((l) => l.between.every((p) => names.includes(p))).sort((a, b) => b.count - a.count),
  };
}

export function processes(spans, { rate = null, limit = 4 } = {}) {
  const all = visits(spans);
  const work = all.filter((v) => !NOT_WORK.has(v.kind)).reduce((n, v) => n + v.secs, 0);
  return Object.entries(BLUEPRINTS).map(([id, plan]) => {
    const mine = all.filter((v) => plan.kinds.includes(v.kind));
    const hours = mine.reduce((n, v) => n + v.secs, 0) / 3600;
    const saves = plan.target.map((t) => t * hours);
    const cost = REDESIGN_TOKENS * mine.reduce((n, v) => {
      const [read, written] = KINDS[v.kind].tokens;
      return n + (v.secs / 3600) * (read * PRICE.input + written * PRICE.output) / 1000;
    }, 0);
    const map = mapOf(plan.kinds, all);
    return {
      id, ...plan, hours, share: work ? hours * 3600 / work : 0, saves, cost,
      worth: rate ? saves.map((h) => h * rate - cost) : null, map, visits: mine.length,
    };
  }).filter((p) => p.hours >= 0.5 && p.share >= 0.05).sort((a, b) => b.saves[1] - a.saves[1]).slice(0, limit);
}

/** Average unbroken time on one kind of work, and how often the place changes in an hour. */
function rhythm(list) {
  const stretches = [];
  let kind = null;
  for (const v of list) {
    if (NOT_WORK.has(v.kind)) { kind = null; continue; }
    if (v.kind === kind && v.gap <= BREAK_MS) stretches[stretches.length - 1] += v.secs;
    else stretches.push(v.secs);
    kind = v.kind;
  }
  const work = list.filter((v) => !NOT_WORK.has(v.kind));
  const hours = work.reduce((n, v) => n + v.secs, 0) / 3600;
  const switches = work.filter((v, i) => i && v.gap <= BREAK_MS && v.place !== work[i - 1].place).length;
  return { focus: stretches.length ? stretches.reduce((a, b) => a + b, 0) / stretches.length : 0, switches: hours ? switches / hours : 0 };
}

/**
 * Today against a 90-day target. The focus and switching targets are a replay of the same days,
 * with short visits to email and chat taken out, as if they were handled in batches.
 */
export function kpis(spans, list, advice) {
  const all = visits(spans);
  const work = all.filter((v) => !NOT_WORK.has(v.kind));
  const total = work.reduce((n, v) => n + v.secs, 0);
  if (!total) return null;
  const days = new Set(work.map((v) => dayKey(v.ts))).size;
  const sum = (kinds) => work.filter((v) => kinds.includes(v.kind)).reduce((n, v) => n + v.secs, 0);
  const batched = all.filter((v) => !(MESSAGES.has(v.kind) && v.secs <= 300));
  const now = rhythm(all);
  const then = rhythm(batched);
  const saved = [0, 1].map((i) => list.reduce((n, p) => n + p.saves[i], 0));
  const together = sum(['chat', 'meetings']) / days;
  const cut = (i) => (sum(['chat']) * BLUEPRINTS.requests.target[i] + sum(['meetings']) * BLUEPRINTS.meetings.target[i]) / days;
  const guessed = spans.filter((s) => s.guessed).reduce((n, s) => n + s.secs, 0) / spans.reduce((n, s) => n + s.secs, 0);
  return {
    // History has no real durations, so rhythm worked out from it would be fiction.
    rhythmKnown: guessed < 0.5,
    focus: { now: now.focus, target: Math.max(now.focus, then.focus) },
    switches: { now: now.switches, target: Math.min(now.switches, then.switches) },
    together: { now: together, target: [together - cut(1), together - cut(0)] },
    aiShare: { now: sum(['ai']) / total },
    // Ninety days is enough to prove one redesign, not all of them.
    saved: { target: [advice.saves[0], Math.max(advice.saves[0], list[0]?.saves[0] ?? 0)].map((h) => h * 3600 / total) },
    redesign: { saves: saved, share: saved.map((h) => h * 3600 / total), cost: list.reduce((n, p) => n + p.cost, 0) },
  };
}
