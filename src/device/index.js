import fs from 'node:fs';
import path from 'node:path';
import { study } from '../shift.js';
import { readSpans } from './activity.js';
import { advise } from './advise.js';
import { browserVisits, spansFromPoints } from './browser.js';
import { page } from './page.js';

export function readConfig(dataDir) {
  const file = path.join(dataDir, 'config.json');
  let c;
  try { c = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) {
    if (e.code !== 'ENOENT') throw new Error(`cannot read ${file}: ${e.message}`);
    c = {};
  }
  return { rate: c.rate ?? null, exclude: c.exclude ?? [], kinds: c.kinds ?? {} };
}

/** Watched time where there is any. Before that, a guess from browser and terminal history. */
export function deviceSpans({ home, dataDir, since, until, events, exclude, platform }) {
  const watched = readSpans(dataDir, since, until);
  const start = watched[0]?.ts ?? until;
  const typed = events.filter((e) => e.source !== 'claude' && e.ts < start)
    .map((e) => ({ ts: e.ts, app: 'Terminal', title: null, host: null }));
  const visits = start > since ? browserVisits({ home, since, until: start, exclude, platform }) : [];
  return [...spansFromPoints([...typed, ...visits]), ...watched];
}

export function deviceReport({ home, dataDir, days, now = Date.now(), exists, platform, sampleData }) {
  const config = readConfig(dataDir);
  const result = study({ home, dataDir, days, now, exists });
  const spans = deviceSpans({ home, dataDir, since: now - days * 86_400_000, until: now, events: result.events, exclude: config.exclude, platform });
  const advice = advise(spans, config);
  return { advice, result, html: page(advice, { days, patterns: result.patterns, sampleData }) };
}
