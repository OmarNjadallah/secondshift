// The background work: keep watching, keep building, and run what was approved.

import fs from 'node:fs';
import { bash, build, onPath } from './build.js';
import { backtest, dayKey, mine } from './mine.js';
import { reportMarkdown, summarize } from './report.js';
import { collect } from './sources.js';

const DAY = 86_400_000;
const HOUR = 3_600_000;
const RUN_TIMEOUT = 10 * 60 * 1000;
const LATE_MINUTES = 180;

/**
 * Commands without a time are used only when a person asks what they repeat. They can be from any week,
 * so they stay out of the background job and of reports about a number of days.
 */
export function study({ home, dataDir, days, now = Date.now(), exists, useUndated = false }) {
  const data = collect({ home, dataDir, since: now - days * DAY, until: now });
  const found = mine(data.events);
  if (useUndated) found.push(...mine(data.undated).filter((p) => !found.some((f) => f.id === p.id)));
  const patterns = found.map((p) => ({ ...p, ...build(p, { exists }) }));
  return {
    ...data, days, patterns, useUndated, summary: summarize(data.events), backtest: backtest(data.events),
    undatedBacktest: useUndated ? backtest(data.undated) : null,
  };
}

/** Save new drafts. Anything already approved or dropped is left exactly as the person decided. */
export function saveDrafts(store, patterns) {
  const added = [];
  for (const p of patterns) {
    const known = store.state.automations[p.id];
    if (p.problem || (known && known.status !== 'draft')) continue;
    // What is known about its days and usual time is worth more than a count without either.
    if (p.days === null && known?.days) continue;
    let name = known?.name ?? p.name;
    for (let n = 2; store.list().some((a) => a.name === name && a.id !== p.id); n++) name = `${p.name}-${n}`;
    // The usage line inside the script has to carry the final name.
    const final = name === p.name ? p : { ...p, ...build({ ...p, name }, { exists: () => true }) };
    store.write(`drafts/${name}`, final.script, 0o700);
    const { id, runs, days, saved, habit, risk, inputs, usage, agents, cwd } = final;
    store.state.automations[id] = {
      id, name, status: 'draft', runs, days, saved, habit, risk, inputs: inputs.length, usage, agents, cwd,
      steps: p.steps.length, schedule: null, lastRun: null,
    };
    if (!known) added.push(name);
  }
  return added;
}

export function approve(store, name, { schedule = false, allowChanges = false } = {}) {
  const a = store.find(name);
  if (a.status === 'dropped') throw new Error(`"${name}" was dropped`);
  if (schedule) {
    if (a.risk === 'danger') throw new Error(`"${name}" can delete or publish things, so it never runs unattended`);
    if (a.inputs) throw new Error(`"${name}" needs inputs, so it cannot run on a schedule`);
    if (!a.habit) throw new Error(`"${name}" has no regular time yet. Approve it without --schedule to run it by name`);
    if (a.risk === 'changes' && !allowChanges) {
      throw new Error(`"${name}" changes things. Add --allow-changes if you want it to run without you`);
    }
  }
  if (a.status === 'draft') {
    store.write(`bin/${name}`, fs.readFileSync(store.path('drafts', name), 'utf8'), 0o700);
    fs.rmSync(store.path('drafts', name), { force: true });
  }
  a.status = 'approved';
  a.schedule = schedule ? a.habit : a.schedule;
  store.save();
  return a;
}

export function drop(store, name) {
  const a = store.find(name);
  fs.rmSync(store.path('drafts', name), { force: true });
  fs.rmSync(store.path('bin', name), { force: true });
  a.status = 'dropped';
  a.schedule = null;
  store.save();
}

/** Due once a day, from its usual time until three hours later, so a sleeping laptop can catch up. */
export function isDue(automation, now) {
  const s = automation.schedule;
  if (automation.status !== 'approved' || !s) return false;
  const d = new Date(now);
  if (s.weekdays && d.getDay() % 6 === 0) return false;
  if (automation.lastRun && dayKey(automation.lastRun.ts) === dayKey(now)) return false;
  const late = d.getHours() * 60 + d.getMinutes() - s.minute;
  return late >= 0 && late <= LATE_MINUTES;
}

/**
 * When the period is over it writes the report and stops looking, because the person agreed to a set
 * number of days. Automations they scheduled keep running.
 */
export function tick(store, { home, now = Date.now(), exists, onPeriodEnd } = {}) {
  if (!store.state.period) return { ran: [], added: [] };
  if (!store.lock()) return { ran: [], added: [], busy: true };
  try {
    const env = { ...process.env, PATH: store.state.path ?? process.env.PATH };
    const ran = [];
    for (const a of store.list().filter((x) => isDue(x, now))) {
      // Recorded first, so a crash cannot make the same automation run again and again.
      a.lastRun = { ts: now, exit: null };
      store.save();
      const r = bash([store.path('bin', a.name)],
        { cwd: home, env, encoding: 'utf8', timeout: RUN_TIMEOUT, stdio: ['ignore', 'pipe', 'pipe'] });
      a.lastRun.exit = r.status ?? -1;
      store.write(`runs/${a.name}-${dayKey(now)}.log`, `${r.stdout ?? ''}${r.stderr ?? ''}${r.error ? `\n${r.error.message}\n` : ''}`);
      store.save();
      ran.push(a.name);
    }

    let added = [];
    const { period } = store.state;
    if (period.ended) return { ran, added };
    const ended = now >= period.start + period.days * DAY;
    if (ended || now - store.state.lastMined >= HOUR) {
      const result = study({
        home, dataDir: store.dir, days: period.days, now, exists: exists ?? ((p) => onPath(p, env.PATH)),
      });
      added = saveDrafts(store, result.patterns);
      store.state.lastMined = now;
      if (ended) {
        const file = store.write(`reports/${dayKey(now)}.md`, reportMarkdown(result, store.list()));
        period.lastReport = onPeriodEnd?.({ days: period.days, now }) ?? file;
        period.ended = now;
      }
      store.save();
    }
    return { ran, added, finished: ended };
  } finally {
    store.unlock();
  }
}
