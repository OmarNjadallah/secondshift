// The activity log: what was in front, for how long. One file per day, readable only by you.

import fs from 'node:fs';
import path from 'node:path';
import { dayKey } from '../mine.js';
import { hasSecret } from '../shell.js';
import { replace } from '../store.js';
import { kindOf } from './advise.js';
import { stepOf } from './steps.js';

const IDLE_SECONDS = 120;
// Nobody touches the keyboard while listening, so meetings get longer before they count as away.
const IDLE_IN_MEETING = 45 * 60;

const PRIVATE_APPS = /1password|bitwarden|lastpass|dashlane|keychain|keepass|^passwords$|loginwindow|screensaver/i;
const PRIVATE_SITES = /(^|[.-])(bank|banking|paypal|wise|health|clinic|patient|therapy|dating|tinder|bumble|hinge|grindr|porn\w*|xvideos|xnxx|onlyfans)([.-]|$)|bank\./i;

export function hostOf(url) {
  try {
    const u = new URL(url);
    return /^https?:$/.test(u.protocol) ? u.hostname.replace(/^www\./, '') : null;
  } catch { return null; }
}

const listed = (list, value) => Boolean(value) && list.some((x) => value.toLowerCase().includes(x.toLowerCase()));

/**
 * Decide what may be written down. Private windows and private sites keep only the app name,
 * and full web addresses are never kept, because they often carry keys and document ids.
 * A title is used to sort the time, for example to tell a sheet from a document, and then thrown
 * away. It is only kept if the person turned window titles on.
 * `step` is set only when steps are on: a few common words, such as "new invoice", and never for
 * anything private or a window that might be. Then it is null.
 */
export function clean({ app, title, url, hidden, sure }, exclude = [], keepTitle = false, steps = false) {
  if (!app || /loginwindow|screensaver/i.test(app)) return null;
  const host = hostOf(url);
  if (listed(exclude, app)) return null;
  const secret = hidden || PRIVATE_APPS.test(app) || (host && PRIVATE_SITES.test(host)) ||
    listed(exclude, host) || listed(exclude, title) || (title && hasSecret(title));
  if (secret) return { app, title: null, host: null, kind: kindOf({ app }), ...(steps && { step: null }) };
  return { app, title: (keepTitle && title?.slice(0, 200)) || null, host, kind: kindOf({ app, host, title }),
    ...(steps && { step: host ? (sure ? stepOf(url) : null) : '' }) };
}

const inMeeting = (a) => /zoom|teams|facetime|webex|slack huddle/i.test(a.app) || /^(meet\.google|.*\.zoom)\./.test(`${a.host ?? ''}.`);

/** Builds spans from samples. Call add() for each sample, flush() at the end. */
export class Recorder {
  constructor(write, { exclude = [], every = 10, keepTitles = false, steps = false } = {}) {
    Object.assign(this, { write, exclude, every, keepTitles, steps, open: null, last: null, copies: null });
  }

  add(raw, now) {
    const seen = clean(raw, this.exclude, this.keepTitles, this.steps);
    // Only that something was copied, never what. The number is the computer's own count of copies.
    const copied = this.steps && Number.isFinite(raw.copies) && this.copies !== null && raw.copies !== this.copies;
    this.copies = Number.isFinite(raw.copies) ? raw.copies : null;
    // After sleep the gap is huge. Never credit more than two samples' worth.
    const secs = this.last === null ? this.every : Math.min((now - this.last) / 1000, this.every * 2);
    this.last = now;
    if (!seen || raw.idle > (inMeeting(seen) ? IDLE_IN_MEETING : IDLE_SECONDS)) { this.flush(); return; }
    const o = this.open;
    // A copy is nearly always the last thing before moving on, so it belongs to the place before.
    // If either place is private, it is not noted at all.
    if (copied && o && typeof o.step === 'string' && seen.step !== null) o.copied = true;
    if (o && o.app === seen.app && o.title === seen.title && o.host === seen.host && o.kind === seen.kind && o.step === seen.step && dayKey(o.ts) === dayKey(now)) {
      o.secs += secs;
      if (o.secs >= 300) this.flush();
      return;
    }
    this.flush();
    this.open = { ts: Math.round(now - secs * 1000), secs, ...seen };
  }

  flush() {
    if (this.open) this.write({ ...this.open, secs: Math.round(this.open.secs) });
    this.open = null;
  }
}

export const activityDir = (dataDir) => path.join(dataDir, 'activity');

export function writeSpan(dataDir, span) {
  const dir = activityDir(dataDir);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.appendFileSync(path.join(dir, `${dayKey(span.ts)}.jsonl`), `${JSON.stringify(span)}\n`, { mode: 0o600 });
}

/** Drop old records from the shell hook's log. Checked against the first record, so it rewrites once a day at most. */
function pruneCommands(dataDir, keepDays, now) {
  const file = path.join(dataDir, 'commands.log');
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch { return; }
  const oldest = (now - keepDays * 86_400_000) / 1000;
  if (!(parseInt(text, 10) < oldest - 86_400)) return;
  const kept = text.split('\x1e\n').filter((r) => parseInt(r, 10) >= oldest).map((r) => `${r}\x1e\n`).join('');
  fs.writeFileSync(`${file}.tmp`, kept, { mode: 0o600 });
  replace(`${file}.tmp`, file);
}

/** Delete everything recorded about the person, but keep their settings and automations. */
export function forget(dataDir) {
  for (const part of ['activity', 'commands.log', 'reports', 'runs', 'handoffs']) {
    fs.rmSync(path.join(dataDir, part), { recursive: true, force: true });
  }
}

/** Delete whole days that are older than needed. Returns how many. */
export function prune(dataDir, keepDays, now) {
  pruneCommands(dataDir, keepDays, now);
  const traced = path.join(activityDir(dataDir), 'traced.json');
  if (fs.statSync(traced, { throwIfNoEntry: false })?.mtimeMs < now - keepDays * 86_400_000) fs.rmSync(traced, { force: true });
  let files;
  try { files = fs.readdirSync(activityDir(dataDir)); } catch { return 0; }
  const oldest = `${dayKey(now - keepDays * 86_400_000)}.jsonl`;
  const old = files.filter((f) => /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(f) && f < oldest);
  for (const f of old) fs.rmSync(path.join(activityDir(dataDir), f), { force: true });
  return old.length;
}

export function readSpans(dataDir, since, until) {
  let files;
  try { files = fs.readdirSync(activityDir(dataDir)).sort(); } catch { return []; }
  return files.filter((f) => /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(f) && f >= dayKey(since)).flatMap((f) =>
    fs.readFileSync(path.join(activityDir(dataDir), f), 'utf8').split('\n').flatMap((line) => {
      // A power cut can leave half a line at the end.
      try { return line ? [JSON.parse(line)] : []; } catch { return []; }
    })).filter((s) => s.ts >= since && s.ts <= until);
}
