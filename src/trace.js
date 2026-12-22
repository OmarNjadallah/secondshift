// Work carried by hand between any apps, worked out from items the person's own agent read for them.
// The items arrive on standard input and are never written down. Only counts are kept.

import fs from 'node:fs';
import path from 'node:path';
import { activityDir } from './device/activity.js';

const DAY = 86_400_000;
const WINDOW = 7 * DAY;
const MOST = 2000;
const NAME = /^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,39}$/u;

export function appName(name) {
  const n = String(name ?? '').trim().toLowerCase();
  if (!NAME.test(n)) throw new Error('an app name is up to 40 letters, numbers, spaces, dots or dashes');
  return n;
}

const printable = (id) => String(id).replace(/\p{C}/gu, '').slice(0, 80);

/** Check what the agent sent. `connected` is the list of apps the person said yes to. */
export function readItems(text, connected) {
  let data;
  try { data = JSON.parse(text); } catch (e) { throw new Error(`that is not JSON: ${e.message}`); }
  const list = Array.isArray(data) ? data : data?.items;
  if (!Array.isArray(list)) throw new Error('expected a list of items, or { "items": [...] }');
  if (list.length > MOST) throw new Error(`that is ${list.length} items. Send ${MOST} at most, for a shorter period`);
  const ids = new Set();
  return list.map((x, i) => {
    const bad = (why) => new Error(`item ${i + 1}: ${why}`);
    if (!x || typeof x !== 'object') throw bad('is not an object');
    let app;
    let kind;
    try { app = appName(x.app); kind = appName(x.kind ?? 'item'); } catch (e) { throw bad(e.message); }
    if (!connected.includes(app)) throw bad(`${app} is not connected. If the person agrees: secondshift connect ${app}`);
    const at = typeof x.at === 'number' ? x.at : Date.parse(x.at);
    if (!Number.isFinite(at)) throw bad('"at" must be a date, such as 2026-01-05T09:00:00Z');
    if (!['me', 'other', 'auto'].includes(x.by)) throw bad('"by" must be me, other or auto');
    if (x.id === undefined || x.id === '') throw bad('needs an "id"');
    const key = `${app}\n${x.id}`;
    if (ids.has(key)) throw bad(`the id ${x.id} is there twice`);
    ids.add(key);
    // Other people can choose an id, and examples are printed.
    return { key, id: printable(x.id), app, kind, at, by: x.by, thread: x.thread ? `${app}\n${x.thread}` : null, from: x.from ? printable(x.from) : null,
      links: (Array.isArray(x.links) ? x.links : []).map(String), url: x.url ? String(x.url) : null, text: String(x.text ?? '') };
  }).sort((a, b) => a.at - b.at);
}

const tokens = (text) => new Set((text.replace(/https?:\/\/\S+/g, ' ').toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}-]*/gu) ?? []).filter((w) => w.length >= 3));
// Order numbers, amounts and phone numbers are what people copy.
const isNumber = (w) => /\d/.test(w) && w.length >= 5;
const mentions = (text, id) => id.length >= 4 && text.toLowerCase().split(/[^\p{L}\p{N}_-]+/u).includes(id.toLowerCase());
const hasLink = (text, url) => text.split(/[\s<>|()[\]"]+/).some((w) => w.replace(/[.,;:!?]+$/, '') === url);
const what = (x) => `${x.app}\n${x.kind}`;

function matcher(items) {
  const seen = new Map();
  for (const x of items) {
    x.words = tokens(x.text);
    for (const w of x.words) seen.set(w, (seen.get(w) ?? 0) + 1);
  }
  // A word in every message says nothing. A rare one says a lot.
  const worth = (w) => Math.log(1 + items.length / seen.get(w));
  const sum = (ws) => ws.reduce((n, w) => n + worth(w), 0);
  const alike = (a, b) => {
    if (a.words.size < 4 || b.words.size < 4) return 0;
    const shared = [...a.words].filter((w) => b.words.has(w));
    return shared.length < 3 ? 0 : sum(shared) / Math.min(sum([...a.words]), sum([...b.words]));
  };
  const number = (a, b) => [...a.words].some((w) => isNumber(w) && b.words.has(w) && seen.get(w) <= 4);
  return { alike, number };
}

/** Where one item came from: the item it links to, else the one your agent named, else the closest text. */
function sourceOf(x, before, { alike, number }) {
  const linked = before.find((y) => (y.url && (x.links.includes(y.url) || hasLink(x.text, y.url))) || mentions(x.text, y.id));
  if (linked) return { from: linked, why: 'link' };
  const named = x.from && before.find((y) => y.id === x.from || y.key === x.from);
  if (named) return { from: named, why: 'agent' };
  let best = null;
  for (const y of before) {
    const score = (number(x, y) ? 1 : 0) + alike(x, y);
    if (score >= 0.6 && score > (best?.score ?? 0)) best = { from: y, why: 'text', score };
  }
  return best;
}

const middle = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)] : null; };

/**
 * Follow each thing the person made back to where it came from, through any number of apps, and count
 * the routes that repeat. Also counts text they wrote again and again.
 */
export function trace(items, { minRuns = 3 } = {}) {
  const match = matcher(items);
  const parent = new Map();
  for (const [i, x] of items.entries()) {
    if (x.by === 'other') continue;
    const before = items.slice(0, i).filter((y) => x.at - y.at <= WINDOW && y.by !== 'auto' && what(y) !== what(x) && !(x.thread && x.thread === y.thread));
    const hit = sourceOf(x, before, match);
    if (hit) parent.set(x, hit);
  }
  const fed = new Set([...parent.values()].map((p) => p.from));
  const routes = new Map();
  const counted = new Set();
  for (const x of items) {
    if (!parent.has(x) || fed.has(x)) continue;
    const chain = [x];
    const why = [];
    for (let p = parent.get(x); p; p = parent.get(chain[0])) { why.push(p.why); chain.unshift(p.from); }
    // An answer in the first conversation, after the work was carried, closes the loop. It is not a step.
    const [first] = chain;
    const closes = (y) => y.by === 'me' && first.thread && y.thread === first.thread;
    if (chain.length > 2 && closes(chain.at(-1))) { chain.pop(); why.shift(); }
    const last = chain.at(-1);
    if (counted.has(last)) continue;
    counted.add(last);
    const answer = items.some((y) => closes(y) && y.at > last.at && y.at - last.at <= WINDOW);
    const key = chain.map(what).join('\t');
    const r = routes.get(key) ?? { steps: chain.map(({ app, kind }) => ({ app, kind })), runs: 0, auto: 0, answered: 0, link: 0, text: 0, agent: 0, waits: [], ids: [] };
    if (chain.slice(1).some((y) => y.by === 'auto')) r.auto++;
    else {
      r.runs++;
      if (answer) r.answered++;
      r[why.includes('agent') ? 'agent' : why.includes('text') ? 'text' : 'link']++;
      r.waits.push(last.at - first.at);
      r.ids.push(last.id);
    }
    routes.set(key, r);
  }
  const made = new Map();
  for (const x of items) if (x.by === 'me') made.set(what(x), (made.get(what(x)) ?? 0) + 1);

  const groups = [];
  for (const x of items.filter((y) => y.by === 'me' && y.words.size >= 6)) {
    const g = groups.find((y) => what(y[0]) === what(x) && match.alike(y[0], x) >= 0.75);
    if (g) g.push(x); else groups.push([x]);
  }
  return {
    items: items.length,
    apps: [...new Set(items.map((x) => x.app))],
    routes: [...routes.values()].filter((r) => r.runs >= minRuns).map(({ waits, ...r }) => ({
      ...r, wait: middle(waits), of: made.get(`${r.steps.at(-1).app}\n${r.steps.at(-1).kind}`) ?? r.runs,
    })).sort((a, b) => b.runs - a.runs).slice(0, 8),
    repeats: groups.filter((g) => g.length >= minRuns).map((g) => ({ app: g[0].app, kind: g[0].kind, runs: g.length, ids: g.map((x) => x.id) }))
      .sort((a, b) => b.runs - a.runs).slice(0, 5),
  };
}

const wait = (ms) => {
  const m = Math.round(ms / 60_000);
  if (m < 60) return `${Math.max(m, 1)} min`;
  return m < 2880 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} days`;
};
export const routeText = (r) => r.steps.map((s) => `${s.kind} in ${s.app}`).join(' \u2192 ');

/** One sentence for the numbers behind a route. */
export function routeFacts(r) {
  return [
    `${r.runs} of the ${Math.max(r.of, r.runs)} you made there began this way.`,
    r.wait === null ? '' : `Middle wait from first to last: ${wait(r.wait)}.`,
    r.answered ? `${r.answered} times you then answered where it began.` : '',
    r.auto ? `${r.auto} more were already made by an integration.` : '',
  ].filter(Boolean).join(' ');
}
const sure = (r) => [r.link && `${r.link} by a link or number of the item`, r.text && `${r.text} by the same words or numbers`, r.agent && `${r.agent} on your agent's judgement`].filter(Boolean).join(', ');

export function traceText(t) {
  const out = [`Looked at ${t.items} items from ${t.apps.join(', ') || 'no apps'}.`];
  if (!t.routes.length && !t.repeats.length) return `${out[0]}\nNo work carried by hand three times or more.`;
  if (t.routes.length) out.push('', 'Work you carry by hand');
  for (const r of t.routes) out.push(`  ${routeText(r)}`, `    ${routeFacts(r)}`, `    Matched: ${sure(r)}. Examples: ${r.ids.slice(0, 3).join(', ')}`);
  if (t.repeats.length) out.push('', 'Text you keep writing again');
  for (const r of t.repeats) out.push(`  ${r.kind} in ${r.app}, ${r.runs} times. Examples: ${r.ids.slice(0, 3).join(', ')}`);
  return out.join('\n');
}

const file = (dataDir) => path.join(activityDir(dataDir), 'traced.json');

/** What is kept: app names, the agent's word for each kind of item, and counts. No ids and no text. */
export function saveTrace(dataDir, t, now = Date.now()) {
  const bare = ({ ids, ...r }) => r;
  fs.mkdirSync(activityDir(dataDir), { recursive: true, mode: 0o700 });
  fs.writeFileSync(file(dataDir), JSON.stringify({ at: now, items: t.items, apps: t.apps, routes: t.routes.map(bare), repeats: t.repeats.map(bare) }), { mode: 0o600 });
}
export function readTrace(dataDir) {
  try { return JSON.parse(fs.readFileSync(file(dataDir), 'utf8')); } catch { return null; }
}
export const dropTrace = (dataDir) => fs.rmSync(file(dataDir), { force: true });
