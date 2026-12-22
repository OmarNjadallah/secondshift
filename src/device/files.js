// Work going in and out, as counts by type. macOS already indexes files. On Windows the user folder is
// looked through when a report is made. So nothing has to be watched.
// File names are read to skip system folders, and are never kept.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const TYPES = [
  ['Documents', /\.(docx?|pages|rtf|md|txt|odt)$/i],
  ['PDFs', /\.pdf$/i],
  ['Spreadsheets', /\.(xlsx?|numbers|csv|tsv|ods)$/i],
  ['Slides and designs', /\.(pptx?|key|fig|sketch|psd|ai)$/i],
  ['Images', /\.(png|jpe?g|heic|gif|webp|svg)$/i],
  ['Video and audio', /\.(mov|mp4|m4a|mp3|wav)$/i],
];
const SKIP = /\/(Library|node_modules|\.[^/]+|build|dist|target|venv|Caches)\//;

function find(home, query) {
  const r = spawnSync('mdfind', ['-onlyin', home, query], { encoding: 'utf8', timeout: 60_000, maxBuffer: 1 << 28 });
  return r.error || r.status !== 0 ? null : r.stdout.split('\n').filter(Boolean);
}

const SKIP_FOLDER = /^(\..*|AppData|node_modules|build|dist|target|venv)$/i;
const MOST = 300_000;

/** Windows marks a file that came from the internet or a mail with a hidden "Zone.Identifier" note. */
const cameIn = (file) => fs.existsSync(`${file}:Zone.Identifier`);

/** Files with a type we count, as [received, changed]. Links are not followed. */
export function walk(home, since, until, isReceived = cameIn) {
  const received = [];
  const changed = [];
  const folders = [home];
  for (let seen = 0; folders.length && seen < MOST;) {
    const folder = folders.pop();
    let entries;
    try { entries = fs.readdirSync(folder, { withFileTypes: true }); } catch { continue; }
    seen += entries.length;
    for (const e of entries) {
      const file = path.join(folder, e.name);
      if (e.isDirectory() && !SKIP_FOLDER.test(e.name)) folders.push(file);
      if (!e.isFile() || !TYPES.some(([, r]) => r.test(e.name))) continue;
      let s;
      try { s = fs.statSync(file); } catch { continue; }
      const within = (ms) => ms >= since && ms <= until;
      if (!within(s.birthtimeMs) && !within(s.mtimeMs)) continue;
      const came = isReceived(file);
      if (came && within(s.birthtimeMs)) received.push(file);
      else if (within(s.mtimeMs)) changed.push(file);
    }
  }
  return [received, changed].map((list) => list.map((f) => f.replaceAll('\\', '/')));
}

export function countTypes(paths, home) {
  const counts = new Map();
  for (const p of paths) {
    if (SKIP.test(p.slice(home.length))) continue;
    const type = TYPES.find(([, r]) => r.test(p))?.[0];
    if (type) counts.set(type, (counts.get(type) ?? 0) + 1);
  }
  return counts;
}

/** Returns [{ type, received, made }], or null where there is no file index to ask. */
export function filesInOut({ home, since, until, platform = process.platform, search = find }) {
  if (platform === 'win32') return tally(...walk(home, since, until), home);
  if (platform !== 'darwin') return null;
  const when = (field) => `${field} >= $time.iso(${new Date(since).toISOString()}) && ${field} <= $time.iso(${new Date(until).toISOString()})`;
  // macOS notes where a file came from when it is downloaded or received.
  const received = search(home, `kMDItemWhereFroms == "*" && ${when('kMDItemFSCreationDate')}`);
  const changed = search(home, when('kMDItemFSContentChangeDate'));
  return received && changed ? tally(received, changed, home) : null;
}

function tally(received, changed, home) {
  const from = new Set(received);
  const inCounts = countTypes(received, home);
  const outCounts = countTypes(changed.filter((p) => !from.has(p)), home);
  return TYPES.map(([type]) => ({ type, received: inCounts.get(type) ?? 0, made: outCounts.get(type) ?? 0 }))
    .filter((t) => t.received || t.made);
}
