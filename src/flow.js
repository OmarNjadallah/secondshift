// Follows one workflow across a team: a pull request, from first commit to release.
// It uses only what everyone on the repository can already see, saves nothing, and never times a person.

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const HOUR = 3_600_000;
const PAGES = 5;
const run = promisify(execFile);

/** The one place that reaches GitHub. It runs the person's own `gh`, so secondshift never holds a token. */
async function gh(route) {
  try {
    const { stdout } = await run('gh', ['api', '--method', 'GET', route], { maxBuffer: 1 << 28, windowsHide: true });
    return JSON.parse(stdout);
  } catch (e) {
    if (e.code === 'ENOENT') throw new Error('this needs the GitHub command line. Install it from https://cli.github.com, then run: gh auth login');
    throw new Error(`GitHub did not answer: ${(e.stderr || e.message).trim().split('\n').at(-1)}`);
  }
}

const isBot = (user) => !user || user.type === 'Bot' || /\[bot\]$/.test(user.login);
const ms = (date) => (date ? Date.parse(date) : null);

/** With no name it uses the repository of the current folder, which `gh` fills in for {owner}/{repo}. */
export async function readFlow({ repo, last = 30, ask = gh }) {
  if (repo && !/^[\w-]+\/(?!\.\.?$)[\w.-]+$/.test(repo)) throw new Error('name the repository like this: owner/name');
  const base = `repos/${repo ?? '{owner}/{repo}'}`;
  const { full_name: name } = await ask(base);

  const merged = [];
  let bots = 0;
  for (let page = 1; page <= PAGES && merged.length < last; page++) {
    const pulls = await ask(`${base}/pulls?state=closed&sort=updated&direction=desc&per_page=100&page=${page}`);
    for (const p of pulls.filter((x) => x.merged_at)) {
      if (isBot(p.user)) bots++;
      else merged.push(p);
    }
    if (pulls.length < 100) break;
  }
  // GitHub cannot sort by merge date, so take the newest merges out of the recently touched ones.
  const pulls = merged.sort((a, b) => ms(b.merged_at) - ms(a.merged_at)).slice(0, last);

  const timeline = async (number) => {
    const events = [];
    for (let page = 1; page <= PAGES; page++) {
      const more = await ask(`${base}/issues/${number}/timeline?per_page=100&page=${page}`);
      events.push(...more);
      if (more.length < 100) break;
    }
    return events;
  };
  const items = [];
  for (let i = 0; i < pulls.length; i += 5) {
    items.push(...await Promise.all(pulls.slice(i, i + 5).map(async (pull) => ({ pull, events: await timeline(pull.number) }))));
  }
  const releases = (await ask(`${base}/releases?per_page=100`)).filter((r) => !r.draft && r.published_at);
  return { name, items, releases, bots };
}

/** One pull request as moments in time. Reviews by bots, by the author, or after the merge do not count. */
export function follow({ pull, events }, releases = []) {
  const merged = ms(pull.merged_at);
  const reviews = events
    .filter((e) => e.event === 'reviewed' && !isBot(e.user) && e.user.login !== pull.user.login && ms(e.submitted_at) <= merged)
    .map((e) => ({ ts: ms(e.submitted_at), by: e.user.login, state: String(e.state).toLowerCase() }))
    .sort((a, b) => a.ts - b.ts);
  const commits = events.filter((e) => e.event === 'committed').map((e) => ms(e.author?.date)).filter(Boolean);
  const opened = ms(pull.created_at);
  const started = Math.min(opened, ...commits);
  // A draft is still being written. It is ready when it leaves draft for the last time before a review.
  const firstReview = reviews[0]?.ts ?? null;
  const readied = events.filter((e) => e.event === 'ready_for_review').map((e) => ms(e.created_at))
    .filter((t) => t <= (firstReview ?? merged));
  const ready = Math.max(opened, ...readied);
  const lastReview = reviews.at(-1)?.ts ?? null;
  const released = releases.map((r) => ms(r.published_at)).filter((t) => t >= merged).sort((a, b) => a - b)[0] ?? null;
  return {
    author: pull.user.login, reviewers: reviews.map((r) => r.by),
    sentBack: reviews.some((r) => r.state === 'changes_requested'),
    started, ready, firstReview, lastReview, merged, released,
  };
}

const STEPS = [
  { key: 'write', name: 'Write the change', wait: false, who: 'authors', from: (p) => p.started, to: (p) => p.ready },
  { key: 'review', name: 'Wait for a review', wait: true, who: 'reviewers', from: (p) => p.ready, to: (p) => p.firstReview },
  { key: 'rework', name: 'Rework after review', wait: false, from: (p) => p.firstReview, to: (p) => p.lastReview },
  { key: 'merge', name: 'Wait to be merged', wait: true, from: (p) => p.lastReview, to: (p) => p.merged },
  { key: 'release', name: 'Wait for a release', wait: true, from: (p) => p.merged, to: (p) => p.released },
];

export function median(list) {
  if (!list.length) return null;
  const s = [...list].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

export function flow({ name, items, releases = [], bots = 0 }) {
  const followed = items.map((i) => follow(i, releases));
  const people = (key) => [...new Set(followed.flatMap((p) => p[key]))].sort((a, b) => a.localeCompare(b));
  const who = { authors: people('author'), reviewers: people('reviewers') };
  const steps = STEPS.map((s) => {
    const spans = followed.filter((p) => s.from(p) !== null && s.to(p) !== null).map((p) => (s.to(p) - s.from(p)) / HOUR);
    return { key: s.key, name: s.name, wait: s.wait, who: s.who ? who[s.who] : [], hours: median(spans), total: spans.reduce((a, b) => a + b, 0), count: spans.length };
  });
  const all = steps.reduce((n, s) => n + s.total, 0);
  const given = followed.flatMap((p) => p.reviewers);
  const most = Math.max(0, ...who.reviewers.map((r) => given.filter((x) => x === r).length));
  const reviewed = followed.filter((p) => p.firstReview !== null);
  const result = {
    name, bots, count: followed.length, steps,
    toMerge: median(followed.map((p) => (p.merged - p.started) / HOUR)),
    waiting: all ? steps.filter((s) => s.wait).reduce((n, s) => n + s.total, 0) / all : 0,
    unreviewed: followed.length - reviewed.length,
    sentBack: reviewed.length ? followed.filter((p) => p.sentBack).length / reviewed.length : 0,
    // One very busy reviewer is a risk for the team. The number is shown, the name is not.
    topReviewer: given.length >= 10 && who.reviewers.length > 1 ? most / given.length : null,
  };
  return { ...result, ideas: ideas(result) };
}

/** What to change first, longest wait first. These are ideas to try, so they carry no savings numbers. */
function ideas({ steps, sentBack, topReviewer, count }) {
  if (count < 5) return [];
  const step = Object.fromEntries(steps.map((s) => [s.key, s]));
  const list = [];
  const add = (size, ai, text) => list.push({ size, ai, text });
  if (step.review.hours >= 4) add(step.review.total, true, 'Have an AI reviewer comment as soon as a pull request opens. People then review a cleaner change, and still decide.');
  if (sentBack >= 0.3) add(step.rework.total, true, 'Have a coding agent check each change against your usual review comments before a person is asked.');
  if (step.merge.hours >= 4) add(step.merge.total, false, 'Turn on auto-merge, so an approved change goes in once its checks pass. No AI needed.');
  if (step.release.hours >= 24) add(step.release.total, true, 'Release on a schedule, with AI drafting the notes from the merged changes and a person approving them.');
  if (topReviewer >= 0.5) add(0, false, 'Share out reviews. One person gives at least half of them, so work stops when they are away.');
  return list.sort((a, b) => b.size - a.size).slice(0, 3);
}

export function howLong(hours) {
  if (hours === null) return 'no data';
  if (hours < 1) return `${Math.round(hours * 60)}m`;
  if (hours < 48) return `${Math.round(hours)}h`;
  return `${Math.round(hours / 24)} days`;
}

const names = (list) => (list.length > 5 ? `${list.slice(0, 5).join(', ')} and ${list.length - 5} more` : list.join(', '));
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function flowText(f, { color = false } = {}) {
  const paint = (code, s) => (color ? `\x1b[${code}m${s}\x1b[0m` : s);
  const dim = (s) => paint('2', s);
  const bold = (s) => paint('1', s);
  if (!f.count) return `\nNo merged pull requests by people found in ${f.name}.\n`;
  const out = ['', bold(`How a change moves through ${f.name}`), dim(`The last ${plural(f.count, 'merged pull request')}. Times are medians, nights and weekends included.`), ''];
  const longest = Math.max(...f.steps.map((s) => s.hours ?? 0), 0.01);
  for (const s of f.steps) {
    if (s.hours === null) { out.push(dim(`  ${s.name.padEnd(20)} no data`)); continue; }
    if (s.key === 'rework' && s.hours === 0) { out.push(`  ${s.name.padEnd(20)} ${''.padEnd(24)} ${'none'.padStart(7)}${dim('   most pass the first time')}`); continue; }
    const bar = (s.wait ? '\u2591' : '\u2588').repeat(Math.max(1, Math.round((s.hours / longest) * 24)));
    out.push(`  ${s.name.padEnd(20)} ${paint(s.wait ? '31' : '33', bar.padEnd(24))} ${howLong(s.hours).padStart(7)}${s.who.length ? dim(`   ${names(s.who)}`) : ''}`);
  }
  out.push('', dim('  \u2588 someone may be working on it   \u2591 it waits'), '');
  out.push(`  First commit to merge: ${bold(howLong(f.toMerge))}. Across all of them, ${bold(`${Math.round(f.waiting * 100)}%`)} of the time was waiting.`);
  if (f.unreviewed) out.push(`  ${plural(f.unreviewed, 'change')} went in without a review by another person.`);
  if (f.topReviewer) out.push(`  One person gave ${Math.round(f.topReviewer * 100)}% of the reviews.`);
  if (f.bots) out.push(dim(`  ${plural(f.bots, 'pull request')} by bots left out.`));
  if (f.ideas.length) {
    out.push('', bold('Try first'), '');
    f.ideas.forEach((idea, i) => out.push(`  ${i + 1}. ${idea.text}`));
    out.push('', dim('  These are ideas, not measured savings. Run this again in a month to see what changed.'));
  } else if (f.count < 5) out.push('', dim('  Too few pull requests to suggest anything yet.'));
  return `${out.join('\n')}\n`;
}
