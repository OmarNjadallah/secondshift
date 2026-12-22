// Work going in and out, as counts by type. macOS already indexes files, so nothing has to be watched.
// File names are read to skip system folders, and are never kept.

import { spawnSync } from 'node:child_process';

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
  if (platform !== 'darwin') return null;
  const when = (field) => `${field} >= $time.iso(${new Date(since).toISOString()}) && ${field} <= $time.iso(${new Date(until).toISOString()})`;
  // macOS notes where a file came from when it is downloaded or received.
  const received = search(home, `kMDItemWhereFroms == "*" && ${when('kMDItemFSCreationDate')}`);
  const changed = search(home, when('kMDItemFSContentChangeDate'));
  if (!received || !changed) return null;
  const from = new Set(received);
  const inCounts = countTypes(received, home);
  const outCounts = countTypes(changed.filter((p) => !from.has(p)), home);
  return TYPES.map(([type]) => ({ type, received: inCounts.get(type) ?? 0, made: outCounts.get(type) ?? 0 }))
    .filter((t) => t.received || t.made);
}
