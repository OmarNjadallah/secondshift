// What someone does inside an app, and which chains of steps they repeat by hand.
// It knows no list of apps. Only common words from an address are kept, so names never are.

import { dayKey } from '../mine.js';
import { kindOf, placeOf } from './advise.js';

const words = (s) => new Set(s.trim().split(/\s+/));
const VERBS = words('new create add compose edit import export upload search review approve checkout reply');
/** Things people work on, in any tool. A word that is not here is never written down. */
const NOUNS = words(`account ad agreement alert analytics answer application appointment approval article asset assignment audience audit
  backlog batch bill billing board booking budget build bug calendar campaign candidate card cart case catalog channel chat claim client
  comment commit company contact contract conversation course coupon customer dashboard database deal delivery deployment design
  discount discussion dispute document draft email employee estimate event expense feedback file folder form forum goal group guide
  inbox incident insight integration inventory invitation invoice issue item job journal kanban lead leave ledger lesson library list listing
  log meeting member message milestone note notification offer opportunity order page partner patch payment payout payroll people
  permission person photo pipeline plan playbook policy post presentation product profile project property proposal purchase queue quote
  receipt reconciliation record refund release reminder report request reservation return room rule run sale schedule sent sequence session
  setting shift shipment site slide spreadsheet sprint statement stock story subscription supplier survey table tag task tax team
  template tenant thread ticket timesheet timeline todo tracking transaction transfer trip unit user vendor video visit warehouse
  webhook website wiki workflow workspace`);
const SAME = { pull: 'pull request', pulls: 'pull requests', people: 'people', browse: 'ticket' };
const NEWS = new Set(['new', 'create', 'add', 'compose']);

function known(word) {
  if (VERBS.has(word) || NOUNS.has(word) || SAME[word]) return word;
  const one = word.endsWith('ies') ? `${word.slice(0, -3)}y` : word.replace(/s$/, '');
  if (NOUNS.has(one)) return word;
  const es = word.replace(/es$/, '');
  return NOUNS.has(es) ? word : null;
}
function single(word) {
  if (NOUNS.has(word) || word.includes(' ')) return word.replace(/^pull requests$/, 'pull request');
  const y = word.replace(/ies$/, 'y');
  if (NOUNS.has(y)) return y;
  const s = word.replace(/s$/, '');
  return NOUNS.has(s) ? s : word.replace(/es$/, '');
}

/** Apps whose addresses use codes where others use words. Optional: without a line here an app still works. */
const CODES = [
  [/^app\.slack\.com$/, /^\/client\/[^/]+\/D/, 'direct message'],
  [/^app\.slack\.com$/, /^\/client\/[^/]+\/C/, 'channel'],
  [/^discord\.com$/, /^\/channels\/@me\//, 'direct message'],
  [/^discord\.com$/, /^\/channels\/\d/, 'channel'],
];

/**
 * "https://x.co/acme/invoices/8841/edit?t=k" becomes "edit invoice". A part of the address counts only
 * when every word in it is a common one, so names, numbers, titles and keys all fall away.
 * Returns '' when the address says nothing.
 */
export function stepOf(url) {
  let u;
  try { u = new URL(url); } catch { return ''; }
  const host = u.hostname.replace(/^www\./, '');
  const code = CODES.find(([h, p]) => h.test(host) && p.test(u.pathname));
  if (code) return code[2];
  // Many apps keep the page after the "#".
  const [hashPath, hashQuery = ''] = u.hash.slice(1).split('?');
  if (/(^|&)compose=/.test(hashQuery)) return 'new message';
  let verb = '';
  const nouns = [];
  let noun = false;
  const address = `${u.pathname}/${hashPath}`.replace(/\/eventedit\b/, '/event/new');
  for (const part of address.split('/').filter(Boolean)) {
    const all = part.replace(/\.(jspa?|aspx?|php|html?|do)$/i, '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().split(/[\s_.-]+/).filter(Boolean);
    const kept = all.length <= 3 ? all.map(known) : [null];
    if (kept.includes(null)) {
      // Something specific after "invoices" means one invoice, not the list.
      if (noun) nouns.push(single(nouns.pop()));
      noun = false;
      continue;
    }
    for (const w of kept) {
      // "/team/ABC/new" makes something inside the team, and does not say what.
      if (NEWS.has(w) && nouns.length && !noun) return 'new item';
      // Google shows "edit" for every open file.
      if (w === 'edit' && host === 'docs.google.com') continue;
      if (VERBS.has(w)) verb = NEWS.has(w) ? 'new' : w;
      else { nouns.push(SAME[w] ?? w); noun = true; }
    }
  }
  const last = [...new Set(nouns)].slice(-2);
  if (verb) return [verb, last.length ? single(last.at(-1)) : ''].join(' ').trim();
  return last.join(' ');
}

const BREAK_MS = 10 * 60_000;
const LONGEST = 6;
// Longer than this in one place is the work itself, not a step on the way.
const STEP_SECS = 600;
const BROWSER = /chrome|safari|firefox|edge|brave|arc|vivaldi|chromium|opera/i;

/** Runs of steps without a long pause. Personal time, private pages and unknown pages end a run. */
function chains(spans) {
  const out = [];
  let run = [];
  let end = -Infinity;
  const close = () => {
    let part = [];
    for (const v of [...run, null]) {
      if (v && v.secs <= STEP_SECS) { part.push(v); continue; }
      if (part.length > 1) out.push(part);
      part = [];
    }
    run = [];
  };
  for (const s of [...spans].sort((a, b) => a.ts - b.ts)) {
    // A span without a step was recorded with steps off, or is private.
    const known = typeof s.step === 'string' && !['personal', 'meetings'].includes(kindOf(s)) && (s.host || !BROWSER.test(s.app));
    if (!known || s.ts - end > BREAK_MS) close();
    end = s.ts + s.secs * 1000;
    if (!known) continue;
    const key = `${placeOf(s)}\n${s.step}`;
    const last = run.at(-1);
    if (last?.key === key) { last.secs += s.secs; last.copied ||= Boolean(s.copied); }
    else run.push({ key, place: placeOf(s), step: s.step, ts: s.ts, secs: s.secs, copied: Boolean(s.copied) });
  }
  close();
  return out;
}

const middle = (xs) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor((s.length - 1) / 2)]; };

/**
 * Chains of two to six steps that keep coming back, in any apps. A chain may end where it began.
 * Each move belongs to one chain only, so nothing is counted twice.
 */
export function handwork(spans, { limit = 5, minRuns = 4, minDays = 2 } = {}) {
  const runs = chains(spans);
  const used = runs.map((r) => new Set());
  const found = new Map();
  runs.forEach((run, r) => {
    for (let i = 0; i < run.length; i++) {
      for (let n = 2; n <= LONGEST && i + n <= run.length; n++) {
        const keys = run.slice(i, i + n).map((v) => v.key);
        // Only the last step may repeat, and only the first. Otherwise it is a smaller chain, done twice.
        if (new Set(keys.slice(0, -1)).size !== n - 1) break;
        if (keys.indexOf(keys[n - 1]) > 0 && keys.indexOf(keys[n - 1]) < n - 1) break;
        const id = keys.join('\t');
        if (!found.has(id)) found.set(id, { n, at: [] });
        found.get(id).at.push([r, i]);
      }
    }
  });
  const free = (c) => {
    const taken = new Set();
    return c.at.filter(([r, i]) => {
      const moves = Array.from({ length: c.n - 1 }, (_, k) => i + k);
      if (moves.some((m) => used[r].has(m) || taken.has(`${r}:${m}`))) return false;
      moves.forEach((m) => taken.add(`${r}:${m}`));
      return true;
    });
  };
  const enough = (at) => at.length >= minRuns && new Set(at.map(([r, i]) => dayKey(runs[r][i].ts))).size >= minDays;
  const score = (c, at) => at.length * (c.n - 1);
  let pool = [...found.values()].filter((c) => enough(c.at));
  const picked = [];
  while (pool.length) {
    pool = pool.map((c) => ({ ...c, at: free(c) })).filter((c) => enough(c.at));
    // On a tie the longer chain says more.
    pool.sort((a, b) => score(b, b.at) - score(a, a.at) || b.n - a.n || a.at[0][0] - b.at[0][0] || a.at[0][1] - b.at[0][1]);
    const best = pool.shift();
    if (!best) break;
    for (const [r, i] of best.at) for (let k = 0; k < best.n - 1; k++) used[r].add(i + k);
    picked.push(best);
  }
  return picked.map(({ n, at }) => {
    const [r0, i0] = at[0];
    const steps = runs[r0].slice(i0, i0 + n).map(({ place, step }) => ({ place, step }));
    const back = runs[r0][i0].key === runs[r0][i0 + n - 1].key;
    const visits = at.map(([r, i]) => runs[r].slice(i, i + n));
    const secs = middle(visits.map((v) => (back ? v.slice(0, -1) : v).reduce((t, x) => t + x.secs, 0)));
    const carried = Array.from({ length: n - 1 }, (_, k) => visits.filter((v) => v[k].copied).length);
    return {
      steps, back, runs: at.length, days: new Set(visits.map((v) => dayKey(v[0].ts))).size, secs,
      copied: visits.filter((v) => v.slice(0, -1).some((x) => x.copied)).length,
      copiedAt: Math.max(...carried) ? carried.indexOf(Math.max(...carried)) : null,
    };
    // Two apps side by side, with nothing copied, is just how people work.
  }).filter((h) => h.copied >= 3 || new Set(h.steps.map((s) => `${s.place}\n${s.step}`)).size >= 3)
    .sort((a, b) => (b.copied >= 3) - (a.copied >= 3) || b.runs * b.secs - a.runs * a.secs).slice(0, limit);
}

export const stepName = ({ place, step }) => (step ? `${place} (${step})` : place);

/** "app.slack.com (direct message) → linear.app (new issue) → back" */
export const chainText = (h) => [...(h.back ? h.steps.slice(0, -1) : h.steps).map(stepName), ...(h.back ? ['back'] : [])].join(' \u2192 ');
