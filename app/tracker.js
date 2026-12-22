// Decides when to watch. It knows nothing about windows or trays, so it can be tested without them.

import fs from 'node:fs';
import path from 'node:path';
import { dayKey } from '../src/mine.js';
import { forget, readSpans } from '../src/device/activity.js';
import { readConfig } from '../src/device/index.js';
import { readHealth } from '../src/device/watch.js';
import { Store } from '../src/store.js';

/** Raise this when the app starts to see more than people agreed to. Everyone is then asked again. */
export const CONSENT = 1;

const DAY = 86_400_000;
const TICK_EVERY = 5 * 60_000;
const STOP_WAIT = 4000;
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) {
    if (e.code === 'ENOENT') return {};
    throw new Error(`cannot read ${file}: ${e.message}`);
  }
}

/** What was in front today, most time first. Sites count under their own name, not the browser's. */
export function summary(spans, show = 6) {
  const totals = new Map();
  for (const s of spans) totals.set(s.host ?? s.app, (totals.get(s.host ?? s.app) ?? 0) + s.secs);
  const all = [...totals].map(([name, secs]) => ({ name, secs })).sort((a, b) => b.secs - a.secs);
  return { secs: all.reduce((n, x) => n + x.secs, 0), top: all.slice(0, show), more: Math.max(0, all.length - show) };
}

export function cleanSettings({ rate, exclude }) {
  const out = {};
  if (rate !== undefined) {
    if (rate !== null && !(Number.isFinite(rate) && rate > 0 && rate < 100_000)) throw new Error('The hourly rate must be a number above 0.');
    out.rate = rate;
  }
  if (exclude !== undefined) {
    if (!Array.isArray(exclude) || exclude.some((x) => typeof x !== 'string')) throw new Error('The list of apps and sites is not valid.');
    // An empty entry would match everything.
    out.exclude = [...new Set(exclude.map((x) => x.trim()).filter(Boolean))];
  }
  return out;
}

export class Tracker {
  /**
   * fork(args) starts app/worker.js and returns { stop(), kill(), done }, where done resolves to
   * { code, out, err }. takeOver() removes the command line tool's own background job.
   */
  constructor({ dataDir, fork, takeOver = () => {}, onChange = () => {}, onReport = () => {}, retry = 5000 }) {
    Object.assign(this, { dataDir, fork, takeOver, onChange, onReport, retry });
    this.app = readJson(path.join(dataDir, 'app.json'));
    this.watcher = null;
    this.ticker = null;
    this.error = null;
    this.failures = 0;
    this.queue = Promise.resolve();
  }

  get agreed() { return this.app.consent?.version === CONSENT; }
  get period() { return new Store(this.dataDir).state.period; }
  get paused() {
    const p = this.app.paused;
    return p && (p.until === null || p.until > Date.now()) ? p : null;
  }

  saveApp(change) {
    this.app = { ...this.app, ...change };
    new Store(this.dataDir).write('app.json', `${JSON.stringify(this.app, null, 2)}\n`);
  }

  /** One change at a time, so a fast "pause, resume" cannot leave two watchers running. */
  serial(work) {
    const run = this.queue.then(work);
    this.queue = run.catch(() => {});
    return run;
  }

  async setPeriod(period) {
    // The background work holds this lock while it looks for routines, usually for a few seconds.
    for (let attempt = 0; attempt < 40; attempt++) {
      if (new Store(this.dataDir).lock()) {
        const store = new Store(this.dataDir);
        try {
          store.state.period = period;
          if (period) store.state.lastMined = 0;
          if (period && process.env.PATH) store.state.path = process.env.PATH;
          store.save();
        } finally { store.unlock(); }
        return;
      }
      await wait(250);
    }
    throw new Error('secondshift is busy right now. Try again in a moment.');
  }

  agree(now = Date.now()) { this.saveApp({ consent: { version: CONSENT, at: new Date(now).toISOString() } }); }

  /** Begin, or keep going when the command line tool had already started a period. */
  start(days) {
    return this.serial(async () => {
      if (!this.agreed) throw new Error('Tracking needs your agreement first.');
      if (![7, 30].includes(days)) throw new Error('Choose 7 or 30 days.');
      if (!this.period || this.period.ended) await this.setPeriod({ start: Date.now(), days });
      this.saveApp({ paused: null });
      await this.settle();
    });
  }

  stop() {
    return this.serial(async () => {
      await this.setPeriod(null);
      this.saveApp({ paused: null });
      await this.settle();
    });
  }

  pause(until) {
    return this.serial(async () => {
      if (until !== null && !(until > Date.now())) throw new Error('Choose a time in the future.');
      this.saveApp({ paused: { until } });
      await this.settle();
    });
  }

  resume() {
    return this.serial(async () => {
      this.saveApp({ paused: null });
      await this.settle();
    });
  }

  /** Call when the app opens, when the computer wakes, and now and then: a pause may be over. */
  check() { return this.serial(() => this.settle()); }

  quit() {
    return this.serial(() => {
      this.endTicks();
      return this.endWatcher();
    });
  }

  saveSettings(raw) {
    return this.serial(async () => {
      const change = cleanSettings(raw);
      const file = path.join(this.dataDir, 'config.json');
      new Store(this.dataDir).write('config.json', `${JSON.stringify({ ...readJson(file), ...change }, null, 2)}\n`);
      // The watcher reads its exclusions once, when it starts.
      if ('exclude' in change && this.watcher) { await this.endWatcher(); await this.settle(); }
    });
  }

  forget() {
    return this.serial(async () => {
      await this.endWatcher();
      await this.ticking;
      forget(this.dataDir);
      await this.settle();
    });
  }

  async report() {
    const { days = 7, ended, lastReport } = this.period ?? {};
    // A finished period keeps its own report. Making it again later would cover the wrong days.
    if (ended && lastReport?.endsWith('.html') && fs.existsSync(lastReport)) return lastReport;
    const { code, err } = await this.fork(['report', '--days', String(days), '--no-open']).done;
    if (code !== 0) throw new Error(err.trim().split('\n').at(-1) || 'The report could not be made.');
    return path.join(this.dataDir, 'reports', 'latest.html');
  }

  async settle() {
    const { period } = this;
    const on = this.agreed && Boolean(period) && !this.paused;
    // Approved automations keep their schedule after the last day, but nothing is recorded any more.
    if (on && !this.ticker) this.beginTicks();
    if (on && !period.ended && !this.watcher) this.beginWatcher();
    if (!on) this.endTicks();
    if (!on || period.ended) await this.endWatcher();
    this.onChange();
  }

  beginTicks() {
    this.takeOver();
    this.ticker = setInterval(() => this.tick(), TICK_EVERY);
    this.tick();
  }

  endTicks() {
    clearInterval(this.ticker);
    this.ticker = null;
  }

  beginWatcher() {
    const watcher = this.fork(['watch']);
    this.watcher = watcher;
    this.since = Date.now();
    fs.writeFileSync(path.join(this.dataDir, 'app.pid'), String(process.pid), { mode: 0o600 });
    watcher.done.then(({ err }) => {
      if (this.watcher !== watcher) return;
      this.watcher = null;
      if (Date.now() - this.since > 60_000) this.failures = 0;
      this.error = err.trim().split('\n').at(-1) || 'The tracker stopped by itself.';
      this.failures++;
      this.again = setTimeout(() => this.check().catch(() => {}), Math.min(this.retry * this.failures, 60_000));
      this.onChange();
    });
  }

  async endWatcher() {
    clearTimeout(this.again);
    const watcher = this.watcher;
    this.watcher = null;
    this.error = null;
    if (watcher) {
      watcher.stop();
      // It cannot listen while macOS shows a permission question, so do not wait forever.
      const ended = await Promise.race([watcher.done.then(() => true), wait(STOP_WAIT)]);
      if (!ended) watcher.kill();
    }
    fs.rmSync(path.join(this.dataDir, 'app.pid'), { force: true });
  }

  /** Looks for new routines, runs approved ones, and makes the report when the period is over. */
  tick() {
    if (this.ticking) return this.ticking;
    const running = Boolean(this.period) && !this.period.ended;
    this.ticking = this.fork(['tick']).done.then(({ code }) => {
      this.ticking = null;
      if (code === 0 && running && this.period?.ended) {
        this.onReport();
        // Not awaited here: forget() waits for this work while it holds the queue.
        this.check().catch(() => {});
      }
      this.onChange();
    });
    return this.ticking;
  }

  /** Everything the window shows. */
  view(now = Date.now()) {
    const { rate, exclude } = readConfig(this.dataDir);
    const { period, paused } = this;
    const today = new Date(now).setHours(0, 0, 0, 0);
    const phase = !this.agreed ? 'setup' : !period ? 'stopped' : period.ended ? 'finished' : paused ? 'paused' : 'tracking';
    const health = phase === 'tracking' && this.watcher ? readHealth(this.dataDir) : null;
    const fresh = health && health.ts >= this.since;
    return {
      phase,
      day: period ? Math.min(period.days, Math.floor((now - period.start) / DAY) + 1) : null,
      days: period?.days ?? null,
      ends: period ? period.ended ?? period.start + period.days * DAY : null,
      pausedUntil: paused?.until ?? null,
      error: phase === 'tracking' ? this.error ?? (fresh ? health.error : null) : null,
      websitesBlocked: Boolean(fresh && health.blocked?.browser),
      today: summary(readSpans(this.dataDir, today, now)),
      date: dayKey(now),
      rate, exclude,
    };
  }
}
