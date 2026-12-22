import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { demoFlow } from '../src/demo.js';
import { flow, flowText, follow, howLong, readFlow } from '../src/flow.js';

const at = (h) => new Date(Date.UTC(2026, 0, 5) + h * 3_600_000).toISOString();
const user = (login) => ({ login, type: 'User' });
const review = (login, h, state = 'approved') => ({ event: 'reviewed', user: user(login), submitted_at: at(h), state });
const pull = (number, h, merged, login = 'ana') => ({ number, user: user(login), created_at: at(h), merged_at: merged === null ? null : at(merged) });
const commit = (h) => ({ event: 'committed', author: { date: at(h) } });
const hours = (f) => Object.fromEntries(f.steps.map((s) => [s.key, s.hours]));

test('splits one pull request into steps', () => {
  const item = { pull: pull(1, 5, 40), events: [commit(0), commit(20), review('ben', 15, 'changes_requested'), review('ben', 30)] };
  const f = flow({ name: 'x/y', items: [item], releases: [{ published_at: at(3) }, { published_at: at(100) }] });
  assert.deepEqual(hours(f), { write: 5, review: 10, rework: 15, merge: 10, release: 60 });
  assert.equal(f.toMerge, 40);
  assert.equal(f.waiting, 0.8);
  assert.equal(f.sentBack, 1);
});

test('time as a draft is writing, not waiting', () => {
  const ready = (h) => ({ event: 'ready_for_review', created_at: at(h) });
  assert.deepEqual(hours(flow({ name: 'x', items: [{ pull: pull(1, 5, 40), events: [commit(0), ready(20), review('ben', 24)] }] })),
    { write: 20, review: 4, rework: 0, merge: 16, release: null });
});

test('only a review by another person before the merge counts', () => {
  const p = follow({ pull: pull(1, 1, 10), events: [
    review('ana', 2), { ...review('robo[bot]', 3), user: { login: 'robo[bot]', type: 'Bot' } }, review('ben', 12), { ...review('gone', 4), user: null }] });
  assert.equal(p.firstReview, null);
  assert.deepEqual(p.reviewers, []);
});

test('reads pages, leaves out bots and unmerged work, and keeps the newest merges', async () => {
  const asked = [];
  const old = Array.from({ length: 100 }, (_, i) => pull(i + 10, 1, i === 0 ? 5 : null));
  const ask = async (route) => {
    asked.push(route);
    if (route === 'repos/x/y') return { full_name: 'x/y' };
    if (/\/pulls\?.*&page=1$/.test(route)) return old;
    if (/\/pulls\?/.test(route)) return [pull(1, 1, 50), pull(2, 1, 60), { ...pull(3, 1, 9), user: { login: 'dependabot[bot]', type: 'Bot' } }];
    if (/timeline/.test(route)) return [commit(0)];
    return [{ draft: true, published_at: null }, { published_at: at(70) }];
  };
  const r = await readFlow({ repo: 'x/y', last: 2, ask });
  assert.deepEqual(r.items.map((i) => i.pull.number), [2, 1]);
  assert.equal(r.bots, 1);
  assert.equal(r.releases.length, 1);
  assert.equal(asked.filter((a) => /timeline/.test(a)).length, 2);
});

test('refuses a repository name that is not one', async () => {
  for (const repo of ['x', '--hostname', 'a/b/c', 'a/b?x=1', '../user', 'a/..']) await assert.rejects(readFlow({ repo, ask: async () => ({}) }), /owner\/name/);
});

test('the report never times a person or prints a title', () => {
  const data = demoFlow(Date.UTC(2026, 5, 1));
  data.items[0].pull.title = 'SECRET\x1b[2J';
  const text = flowText(flow(data));
  assert.doesNotMatch(text, /SECRET/);
  assert.match(text, /Wait for a review/);
  assert.match(text, /One person gave \d+% of the reviews/);
  for (const line of text.split('\n').filter((l) => /\b(ana|ben|chidi|dina)\b/.test(l))) assert.match(line, /ana, ben, chidi, dina/);
});

test('few pull requests give no advice, and none is said plainly', () => {
  const one = flow({ name: 'x', items: [{ pull: pull(1, 1, 400), events: [review('ben', 300)] }] });
  assert.deepEqual(one.ideas, []);
  assert.match(flowText(one), /Too few/);
  assert.match(flowText(flow({ name: 'x', items: [] })), /No merged pull requests/);
});

test('writes times people can read', () => {
  assert.deepEqual([0.5, 5.4, 47, 96, null].map(howLong), ['30m', '5h', '47h', '4 days', 'no data']);
});

test('only flow.js may reach the network, and only through gh', () => {
  const files = readdirSync(new URL('../src', import.meta.url), { recursive: true }).filter((f) => String(f).endsWith('.js'));
  for (const f of files) {
    const code = readFileSync(new URL(`../src/${String(f).replace(/\\/g, '/')}`, import.meta.url), 'utf8');
    assert.doesNotMatch(code, /from 'node:(http|https|http2|net|tls|dgram)'|\bfetch\(/, String(f));
    if (!String(f).endsWith('flow.js')) assert.doesNotMatch(code, /(spawn|spawnSync|execFile|run)\('gh'/, String(f));
  }
});
