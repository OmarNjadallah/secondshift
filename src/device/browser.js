// Browser history that is already on the machine, so the first report does not have to wait a week.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { clean } from './activity.js';

const FOLDERS = {
  darwin: {
    'Google Chrome': 'Library/Application Support/Google/Chrome',
    Arc: 'Library/Application Support/Arc/User Data',
    'Brave Browser': 'Library/Application Support/BraveSoftware/Brave-Browser',
    'Microsoft Edge': 'Library/Application Support/Microsoft Edge',
  },
  win32: {
    'Google Chrome': 'AppData/Local/Google/Chrome/User Data',
    'Microsoft Edge': 'AppData/Local/Microsoft/Edge/User Data',
    'Brave Browser': 'AppData/Local/BraveSoftware/Brave-Browser/User Data',
    Vivaldi: 'AppData/Local/Vivaldi/User Data',
    Chromium: 'AppData/Local/Chromium/User Data',
  },
  linux: { 'Google Chrome': '.config/google-chrome', Chromium: '.config/chromium', 'Brave Browser': '.config/BraveSoftware/Brave-Browser' },
};
// Chrome counts microseconds from 1601.
const EPOCH = 11_644_473_600_000;
const toChrome = (ms) => Math.round((ms + EPOCH) * 1000);

/** Node's own SQLite. Null on versions that do not have it yet. */
function sqlite() {
  // It prints a warning about being new, which means nothing to the person reading the report.
  const warn = process.emitWarning;
  process.emitWarning = () => {};
  try { return process.getBuiltinModule?.('node:sqlite') ?? null; } catch { return null; } finally { process.emitWarning = warn; }
}

/** Rows, or null when the file cannot be read. */
export function query(file, sql, lib = sqlite()) {
  // "immutable" reads past the lock a running browser holds, and never writes.
  const source = `${pathToFileURL(file)}?immutable=1`;
  if (lib) {
    let db;
    try {
      db = new lib.DatabaseSync(source, { readOnly: true });
      return db.prepare(sql).all();
    } catch { /* Older versions do not take an address. Try the program instead. */ } finally { db?.close(); }
  }
  const r = spawnSync('sqlite3', ['-json', source, sql], { encoding: 'utf8', maxBuffer: 1 << 28, windowsHide: true });
  if (r.error || r.status !== 0) return null;
  return r.stdout.trim() ? JSON.parse(r.stdout) : [];
}

export function browserVisits({ home, since, until, exclude = [], platform = process.platform }) {
  const visits = [];
  for (const [app, folder] of Object.entries(FOLDERS[platform] ?? {})) {
    const root = path.join(home, folder);
    let profiles;
    try { profiles = fs.readdirSync(root).filter((d) => d === 'Default' || /^Profile \d+$/.test(d)); } catch { continue; }
    for (const profile of profiles) {
      const file = path.join(root, profile, 'History');
      if (!fs.existsSync(file)) continue;
      // In milliseconds, because the full number is too large for JavaScript.
      const sql = `select v.visit_time / 1000 as t, u.url as url, u.title as title from visits v join urls u on u.id = v.url
        where v.visit_time between ${toChrome(since)} and ${toChrome(until)} order by v.visit_time`;
      for (const row of query(file, sql) ?? []) {
        const seen = clean({ app, title: row.title, url: row.url }, exclude);
        if (seen) visits.push({ ts: row.t - EPOCH, ...seen });
      }
    }
  }
  return visits;
}

const LONGEST = 180;

/** History says when something was opened, not for how long. Count until the next event, three minutes at most. */
export function spansFromPoints(points) {
  const sorted = [...points].sort((a, b) => a.ts - b.ts);
  return sorted.map((p, i) => {
    const next = sorted[i + 1];
    const secs = next ? Math.min((next.ts - p.ts) / 1000, LONGEST) : LONGEST;
    return { ...p, secs: Math.round(secs), guessed: true };
  }).filter((s) => s.secs > 0);
}
