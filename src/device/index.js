import fs from 'node:fs';
import path from 'node:path';
import { study } from '../shift.js';
import { AGENTS } from '../sources.js';
import { readSpans } from './activity.js';
import { advise } from './advise.js';
import { browserVisits, spansFromPoints } from './browser.js';
import { filesInOut } from './files.js';
import { page } from './page.js';
import { kpis, processes } from './process.js';
import { handwork } from './steps.js';
import { readTrace } from '../trace.js';

export function readConfig(dataDir) {
  const file = path.join(dataDir, 'config.json');
  let c;
  try { c = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) {
    if (e.code !== 'ENOENT') throw new Error(`cannot read ${file}: ${e.message}`);
    c = {};
  }
  return { rate: c.rate ?? null, exclude: c.exclude ?? [], kinds: c.kinds ?? {}, windowTitles: c.windowTitles === true, steps: c.steps === true, connected: c.connected ?? [] };
}

/** Watched time where there is any. Before that, a guess from browser and terminal history. */
export function deviceSpans({ home, dataDir, since, until, events, exclude, platform }) {
  const watched = readSpans(dataDir, since, until);
  const start = watched[0]?.ts ?? until;
  const typed = events.filter((e) => !(e.source in AGENTS) && e.ts < start)
    .map((e) => ({ ts: e.ts, app: 'Terminal', title: null, host: null }));
  const visits = start > since ? browserVisits({ home, since, until: start, exclude, platform }) : [];
  return [...spansFromPoints([...typed, ...visits]), ...watched];
}

/**
 * Everything the report says, as plain data. It holds totals, and names of apps and sites.
 * It never holds window titles, commands, times of day or single visits.
 */
export function reportData(spans, config, days) {
  const advice = advise(spans, config);
  const redesigns = processes(spans, config);
  return { days, advice, redesigns, kpi: kpis(spans, redesigns, advice) };
}

export function deviceReport({ home, dataDir, days, now = Date.now(), exists, platform, sampleData }) {
  const config = readConfig(dataDir);
  const result = study({ home, dataDir, days, now, exists });
  const spans = deviceSpans({ home, dataDir, since: now - days * 86_400_000, until: now, events: result.events, exclude: config.exclude, platform });
  const { advice, redesigns, kpi } = reportData(spans, config, days);
  const files = sampleData ? null : filesInOut({ home, since: now - days * 86_400_000, until: now, platform });
  const html = page(advice, { hand: handwork(spans), traced: readTrace(dataDir), files, days, patterns: result.patterns, sampleData, redesigns, kpi });
  return { advice, redesigns, kpi, result, html };
}
