// Finds sequences of commands that repeat, and works out which parts change each time.

import { createHash } from 'node:crypto';
import { isInteractive, isLongRunning, simpleCommands, tokenize } from './shell.js';
import { AGENTS } from './sources.js';

const GAP_MS = 15 * 60 * 1000;
const MAX_STEPS = 8;
const MIN_RUNS = 3;
const MIN_DAYS = 2;
// Many shells save no times. Then the order is all there is, so ask for more repeats, and that they are
// spread over more commands than people usually type in one sitting.
const UNDATED_RUNS = 4;
const UNDATED_SPREAD = 100;
const MAX_INPUTS = 3;
// Glances that people sprinkle between real steps. They would hide otherwise identical sequences.
const NOISE = /^(ls|ll|la|l|clear|pwd|history|exit|logout|cls|git status|git st|gst|secondshift\b.*)(\s+-\S+)*$/;

export const dayKey = (ts) => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Automations are bash scripts. These mean something else in PowerShell, so such a command is not reused. */
const onlyPowerShell = (e) => (e.source === 'powershell' || (e.source === 'codex' && process.platform === 'win32')) && /[\\`${}()]|^&/.test(e.cmd);

function isValue(token) {
  if (/^-/.test(token) || /^[|&;<>]/.test(token)) return false;
  return /^\d+$/.test(token) || /^["'].*["']$/s.test(token) || token.includes('/') ||
    /^[0-9a-f]{7,40}$/.test(token) || /^v?\d+\.\d+/.test(token) || /^\d{4}-\d{2}/.test(token) ||
    /^[\w-]+\.[a-z]\w{0,4}$/i.test(token) || /^[A-Z]{2,}-\d+$/.test(token);
}

/** Turn a command into a step: its tokens, which of them are values, and a key that ignores the values. */
export function toStep(event) {
  const tokens = tokenize(event.cmd);
  let first = true;
  let words = [];
  const slots = tokens.map((t) => {
    if (/^(&&|\|\||\||;|&)$/.test(t)) { first = true; words = []; return false; }
    if (first) { if (!/^\w+=/.test(t)) { first = false; words = [t]; } return false; }
    const [program, verb] = words;
    words.push(t);
    if (/^-/.test(t)) return false;
    if (program === 'cd') return true;
    if (program === 'git' && ['checkout', 'switch', 'merge', 'rebase'].includes(verb)) return true;
    // "git push origin <branch>": the remote stays, the branch changes.
    if (program === 'git' && verb === 'push' && words.filter((w) => !/^-/.test(w)).length > 3) return true;
    return isValue(t);
  });
  return { event, tokens, slots, key: tokens.map((t, i) => (slots[i] ? '\u25a1' : t)).join(' ') };
}

/** Split work into stretches that belong together: same session, no long pause, nothing a script could not do. */
export function toSegments(events) {
  const streams = new Map();
  for (const e of events) {
    const id = `${e.source}:${e.session ?? ''}`;
    if (!streams.has(id)) streams.set(id, []);
    streams.get(id).push(e);
  }
  const segments = [];
  for (const stream of streams.values()) {
    let current = [];
    const cut = () => { if (current.length) segments.push(current); current = []; };
    let last = null;
    for (const e of stream) {
      if (last !== null && e.ts - last > GAP_MS) cut();
      last = e.ts;
      // Without times, these are the only signs that one stretch of work ended and another began.
      if (e.ts === null && (isFreshStart(e.cmd) || /^(exit|logout)\b/.test(e.cmd))) cut();
      if (NOISE.test(e.cmd)) continue;
      const step = toStep(e);
      if (e.cmd.includes('\n') || e.cmd.length > 400 || onlyPowerShell(e) || isInteractive(step.tokens) || (e.exit !== null && e.exit !== 0)) {
        cut();
        continue;
      }
      if (current.at(-1)?.event.cmd === e.cmd) continue;
      current.push(step);
      if (isLongRunning(step.tokens)) cut();
    }
    cut();
  }
  return segments;
}

const isFreshStart = (cmd) => /^cd(\s*$|\s+["']?([~/]|\$HOME\b|[A-Za-z]:))/.test(cmd);

const isCd = (key) => /^cd( \u25a1)?$/.test(key);

function periodic(keys) {
  for (let p = 1; p <= keys.length / 2; p++) {
    if (keys.length % p === 0 && keys.every((k, i) => k === keys[i % p])) return true;
  }
  return false;
}

function worthwhile(keys, sample) {
  const real = keys.filter((k) => !isCd(k)).length;
  if (keys.length === 1) return real === 1 && sample[0].tokens.length >= 5 && sample[0].event.cmd.length >= 40;
  return real >= 2 && !isCd(keys.at(-1)) && !periodic(keys);
}

function windows(segments) {
  const found = new Map();
  for (const steps of segments) {
    for (let i = 0; i < steps.length; i++) {
      for (let n = 1; n <= MAX_STEPS && i + n <= steps.length; n++) {
        const run = steps.slice(i, i + n);
        const id = run.map((s) => s.key).join('\n');
        if (!found.has(id)) found.set(id, []);
        found.get(id).push(run);
      }
    }
  }
  return found;
}

/** Keep runs that share no command with each other or with an already chosen pattern. */
function free(runs, claimed) {
  const used = new Set();
  return runs.filter((run) => {
    if (run.some((s) => claimed.has(s.event) || used.has(s.event))) return false;
    run.forEach((s) => used.add(s.event));
    return true;
  });
}

const daysOf = (runs) => new Set(runs.map((r) => dayKey(r[0].event.ts))).size;

function enough(runs) {
  if (!runs.length || runs[0][0].event.ts !== null) return runs.length >= MIN_RUNS && daysOf(runs) >= MIN_DAYS;
  return runs.length >= UNDATED_RUNS && runs.at(-1)[0].event.order - runs[0][0].event.order >= UNDATED_SPREAD;
}

/** Compare every run slot by slot. Values that never change become text, the rest become inputs. */
function describe(runs) {
  const inputs = [];
  const steps = runs[0].map((step, s) => step.tokens.map((token, t) => {
    if (!step.slots[t]) return { text: token };
    const values = runs.map((r) => r[s].tokens[t]);
    if (values.every((v) => v === values[0])) return { text: token, fixed: true };
    const same = inputs.findIndex((i) => i.values.every((v, n) => v === values[n]));
    if (same !== -1) return { input: same };
    inputs.push({ values, example: values.at(-1) });
    return { input: inputs.length - 1 };
  }));
  return { steps, inputs };
}

function habitOf(runs, days) {
  const perDay = new Map();
  for (const r of runs) {
    const { ts } = r[0].event;
    if (!perDay.has(dayKey(ts))) perDay.set(dayKey(ts), new Date(ts));
  }
  const starts = [...perDay.values()];
  if (starts.length < 3) return null;
  const minutes = starts.map((d) => d.getHours() * 60 + d.getMinutes()).sort((a, b) => a - b);
  const minute = minutes[Math.floor(minutes.length / 2)];
  const close = minutes.filter((m) => Math.abs(m - minute) <= 45).length;
  const weekdays = starts.every((d) => d.getDay() % 6 !== 0);
  const active = [...days].filter((k) => !weekdays || new Date(`${k}T12:00`).getDay() % 6 !== 0).length;
  if (close / starts.length < 0.7 || starts.length / active < 0.6) return null;
  return { minute, weekdays };
}

const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

function nameFor(runs) {
  const words = runs[0].filter((s) => !isCd(s.key)).map((s) => {
    const w = simpleCommands(s.tokens)[0] ?? ['step'];
    const plain = w.slice(1).filter((x) => /^[a-z][\w:-]*$/i.test(x));
    const pick = plain[0] === 'run' || plain[0] === 'compose' ? plain[1] ?? plain[0] : plain[0];
    return (pick ?? w[0].split('/').pop()).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  }).filter(Boolean);
  const unique = words.filter((w, i) => words.indexOf(w) === i);
  const chosen = unique.length > 3 ? [unique[0], unique[1], unique.at(-1)] : unique;
  return chosen.join('-').slice(0, 40).replace(/-$/, '') || 'routine';
}

/** `events` either all have a time, or none has. Undated ones carry their place in the history as `order`. */
export function mine(events, { limit = 12 } = {}) {
  const dated = events[0]?.ts !== null;
  const segments = toSegments(events);
  const days = new Set(dated ? events.map((e) => dayKey(e.ts)) : []);
  let candidates = [...windows(segments)]
    .map(([id, runs]) => ({ keys: id.split('\n'), runs }))
    .filter((c) => enough(c.runs) && worthwhile(c.keys, c.runs[0]));
  const claimed = new Set();
  const patterns = [];
  while (patterns.length < limit) {
    candidates = candidates
      .map((c) => ({ ...c, runs: free(c.runs, claimed) }))
      .filter((c) => enough(c.runs))
      .map((c) => ({ ...c, ...describe(c.runs) }))
      .filter((c) => c.inputs.length <= MAX_INPUTS);
    if (!candidates.length) break;
    const score = (c) => c.runs.length * (c.keys.length - 0.5) - c.inputs.length;
    const best = candidates.reduce((a, b) => (score(b) > score(a) ? b : a));
    best.runs.flat().forEach((s) => claimed.add(s.event));
    const cwds = new Set(best.runs.map((r) => r[0].event.cwd));
    patterns.push({
      id: createHash('sha256').update(best.keys.join('\n')).digest('hex').slice(0, 10),
      name: nameFor(best.runs),
      keys: best.keys,
      steps: best.steps,
      inputs: best.inputs.map((i) => ({ example: i.example })),
      runs: best.runs.length,
      days: dated ? daysOf(best.runs) : null,
      // The run itself still costs one command, so only the others are saved.
      saved: best.runs.length * (best.keys.length - 1),
      medianMs: dated ? median(best.runs.map((r) => r.at(-1).event.ts - r[0].event.ts)) : null,
      cwd: cwds.size === 1 ? [...cwds][0] : null,
      habit: dated ? habitOf(best.runs, days) : null,
      agents: best.runs.every((r) => r[0].event.source in AGENTS) ? [...new Set(best.runs.map((r) => r[0].event.source))] : [],
    });
  }
  return patterns;
}

const matches = (pattern, run) => pattern.keys.every((k, s) => k === run[s].key &&
  pattern.steps[s].every((part, t) => !part.fixed || part.text === run[s].tokens[t]));

/**
 * Would these automations have been any use? Learn from the first 70% of active days only,
 * then count how often the result matches work in the days it never saw. Without times, the first 70%
 * of the commands stand in for the days.
 */
export function backtest(events) {
  if (events.length && events[0].ts === null) {
    if (events.length < UNDATED_SPREAD * 2) return null;
    const cut = Math.ceil(events.length * 0.7);
    return { learnCommands: cut, ...check(events.slice(0, cut), events.slice(cut)) };
  }
  const days = [...new Set(events.map((e) => dayKey(e.ts)))].sort();
  if (days.length < 4) return null;
  const learnDays = Math.min(days.length - 1, Math.ceil(days.length * 0.7));
  const cutoff = days[learnDays];
  return {
    learnDays, testDays: days.length - learnDays,
    ...check(events.filter((e) => dayKey(e.ts) < cutoff), events.filter((e) => dayKey(e.ts) >= cutoff)),
  };
}

function check(known, unseen) {
  const learned = mine(known);
  const seen = windows(toSegments(unseen));
  const claimed = new Set();
  let hits = 0;
  let covered = 0;
  const used = new Set();
  for (const p of learned) {
    const runs = free((seen.get(p.keys.join('\n')) ?? []).filter((r) => matches(p, r)), claimed);
    runs.flat().forEach((s) => claimed.add(s.event));
    if (runs.length) used.add(p.id);
    hits += runs.length;
    covered += runs.length * p.keys.length;
  }
  return {
    learned: learned.length, used: used.size, hits, covered, commands: unseen.length,
  };
}
