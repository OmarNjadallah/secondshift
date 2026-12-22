import fs from 'node:fs';
import path from 'node:path';
import { Recorder, activityDir, writeSpan } from './activity.js';
import { sample } from './sample.js';

const EVERY = 10;
const wait = (s) => new Promise((r) => { setTimeout(r, s * 1000); });

/** What the last sample could and could not see, so `status` can explain a missing permission. */
export function writeHealth(dataDir, health) {
  fs.mkdirSync(activityDir(dataDir), { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(activityDir(dataDir), 'health.json'), JSON.stringify(health), { mode: 0o600 });
}

export function readHealth(dataDir) {
  try { return JSON.parse(fs.readFileSync(path.join(activityDir(dataDir), 'health.json'), 'utf8')); } catch { return null; }
}

/** Calls `then` when the process that started this one is gone. */
export function whenOrphaned(then, parent = process.ppid, every = 1000) {
  const timer = setInterval(() => {
    try { process.kill(parent, 0); } catch (e) { if (e.code === 'ESRCH') { clearInterval(timer); then(); } }
  }, every);
  timer.unref();
  return () => clearInterval(timer);
}

export async function watch({ dataDir, exclude, windowTitles = false, steps = false, look = sample, rounds = Infinity, every = EVERY }) {
  const recorder = new Recorder((span) => writeSpan(dataDir, span), { exclude, every, keepTitles: windowTitles, steps });
  let stopping = false;
  const stop = () => { stopping = true; recorder.flush(); process.exit(0); };
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
  // Windows has no SIGTERM. This is what arrives when the console closes or you sign out.
  process.once('SIGHUP', stop);
  // Task Scheduler only ends the program it started, which is the hidden console around this one.
  const forgetParent = process.platform === 'win32' ? whenOrphaned(stop) : () => {};
  const blocked = {};
  for (let n = 0; n < rounds && !stopping; n++) {
    // macOS shows its permission questions on the first look, and waits for the answer.
    // On Windows the first look also starts the helper.
    const seen = await look({ timeout: n === 0 ? 120_000 : 8000, windowTitles, steps });
    const now = Date.now();
    if (seen.error) recorder.flush();
    else {
      recorder.add(seen, now);
      if (seen.title) { blocked.titles = false; if (seen.url) blocked.browser = false; }
      for (const b of seen.blocked ?? []) blocked[b] = true;
    }
    if (n % 6 === 0) writeHealth(dataDir, { ts: now, error: seen.error ?? null, blocked });
    if (n + 1 < rounds) await wait(every);
  }
  recorder.flush();
  process.off('SIGTERM', stop);
  process.off('SIGINT', stop);
  process.off('SIGHUP', stop);
  forgetParent();
}
