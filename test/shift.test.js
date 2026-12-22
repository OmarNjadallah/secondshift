import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { bash } from '../src/build.js';
import { demoHistory } from '../src/demo.js';
import { cardSvg, reportMarkdown, reportText } from '../src/report.js';
import { cronLine, plist, withoutCron } from '../src/service.js';
import { approve, drop, isDue, saveDrafts, study, tick } from '../src/shift.js';
import { Store } from '../src/store.js';

const DAY = 86_400_000;
// Friday 16 January 2026, 08:00 local.
const NOW = new Date(2026, 0, 16, 8, 0).getTime();

/** A home folder with two weeks of a 09:00 habit that only reads, and one that writes. */
function setup() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ss-'));
  const lines = [];
  for (let back = 10; back >= 1; back--) {
    const d = new Date(NOW - back * DAY);
    if (d.getDay() % 6 === 0) continue;
    d.setHours(9, 0, 0, 0);
    const s = d.getTime() / 1000;
    lines.push([s, 'df | cat'], [s + 5, 'date'], [s + 10, 'uptime | cat']);
    lines.push([s + 7200, 'date'], [s + 7205, 'whoami'], [s + 7210, 'df']);
    lines.push([s + 18000, 'touch made-by-shift'], [s + 18005, 'date -u']);
  }
  fs.writeFileSync(path.join(home, '.zsh_history'), lines.map(([t, c]) => `: ${t}:0;${c}`).join('\n') + '\n');
  const store = new Store(path.join(home, 'data'));
  saveDrafts(store, study({ home, dataDir: store.dir, days: 14, now: NOW, exists: () => true }).patterns);
  store.save();
  return { home, store };
}
const named = (store, risk) => store.list().find((a) => a.risk === risk && (risk !== 'reads' || a.steps === 3));

test('drafts never run, and approval is needed for each kind of schedule', () => {
  const { store } = setup();
  const reads = named(store, 'reads');
  const changes = named(store, 'changes');
  assert.equal(isDue(reads, NOW + 5 * 3_600_000), false);
  assert.throws(() => approve(store, changes.name, { schedule: true }), /--allow-changes/);
  approve(store, changes.name, { schedule: true, allowChanges: true });
  approve(store, reads.name, { schedule: true });
  assert.ok(store.find(reads.name).schedule);
  reads.risk = 'danger';
  assert.throws(() => approve(store, reads.name, { schedule: true, allowChanges: true }), /never runs unattended/);
});

test('the background job runs an approved automation once a day, at its time, and logs it', () => {
  const { home, store } = setup();
  const a = named(store, 'changes');
  approve(store, a.name, { schedule: true, allowChanges: true });
  store.state.period = { start: NOW, days: 14 };
  const time = (h, m = 0, day = 0) => new Date(2026, 0, 16 + day, h, m).getTime();
  const go = (now) => tick(store, { home, now, exists: () => true }).ran;
  assert.deepEqual(go(time(13, 30)), []);
  assert.deepEqual(go(time(14, 1)), [a.name]);
  assert.ok(fs.existsSync(path.join(home, 'made-by-shift')));
  assert.equal(a.lastRun.exit, 0);
  assert.match(fs.readFileSync(store.path('runs', `${a.name}-2026-01-16.log`), 'utf8'), /> touch made-by-shift/);
  assert.deepEqual(go(time(14, 6)), [], 'not twice in a day');
  assert.deepEqual(go(time(14, 1, 1)), [], 'not on Saturday');
  assert.deepEqual(go(time(18, 0, 3)), [], 'not hours late');
  assert.deepEqual(go(time(14, 1, 3)), [a.name], 'again on Monday');
});

test('the background job drafts, writes a report when the period ends, and then stops', () => {
  const { home, store } = setup();
  store.state.automations = {};
  store.state.period = { start: NOW - 14 * DAY, days: 14 };
  assert.ok(tick(store, { home, now: NOW, exists: () => true }).added.length);
  assert.match(fs.readFileSync(store.state.period.lastReport, 'utf8'), /# Shift report/);
  assert.equal(store.state.period.ended, NOW);
  store.state.automations = {};
  assert.deepEqual(tick(store, { home, now: NOW + DAY, exists: () => true }).added, [], 'no more studying afterwards');
});

test('what you dropped stays dropped, and what you approved is not rewritten', () => {
  const { home, store } = setup();
  const [a, b] = store.list();
  approve(store, a.name);
  fs.writeFileSync(store.path('bin', a.name), 'edited by hand');
  drop(store, b.name);
  assert.deepEqual(saveDrafts(store, study({ home, dataDir: store.dir, days: 14, now: NOW, exists: () => true }).patterns), []);
  assert.equal(fs.readFileSync(store.path('bin', a.name), 'utf8'), 'edited by hand');
  assert.equal(fs.existsSync(store.path('drafts', b.name)), false);
});

test('a second process waits its turn, and a dead one does not block', () => {
  const { store } = setup();
  assert.ok(store.lock());
  assert.equal(new Store(store.dir).lock(), false);
  store.unlock();
  fs.writeFileSync(store.path('lock'), '999999999');
  assert.ok(store.lock());
});

test('the shared picture holds no command, name or folder', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ss-'));
  fs.writeFileSync(path.join(home, '.zsh_history'), demoHistory());
  const svg = cardSvg(study({ home, dataDir: path.join(home, 'data'), days: 14, exists: () => true }));
  assert.doesNotMatch(svg, /git|npm|docker|shop|checkout|cart/);
});

test('background job definitions are escaped, and other cron lines survive', () => {
  const line = cronLine('/n/node', "/it's/100%/x.js", '/d');
  assert.match(line, /100\\%/);
  assert.equal(withoutCron(`0 1 * * * backup\n${line}\n`), '0 1 * * * backup');
  assert.match(plist('/a&b', '/x', '/d'), /\/a&amp;b/);
});

test('the bash hook records folder, exit code and command', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ss-'));
  const cli = path.join(path.dirname(fileURLToPath(import.meta.url)), '../bin/secondshift.js');
  const env = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, HOME: home, SECONDSHIFT_HOME: path.join(home, 'data'), PS1: '$ ' };
  fs.mkdirSync(path.join(home, 'data'));
  const hook = spawnSync(process.execPath, [cli, 'hook', 'bash'], { env, encoding: 'utf8' }).stdout;
  fs.writeFileSync(path.join(home, 'rc'), hook);
  const input = 'cd /tmp\nfalse\necho "a  b"\nexit\n';
  bash(['--noprofile', '--rcfile', path.join(home, 'rc'), '-i'], { env, input, encoding: 'utf8' });
  const rows = fs.readFileSync(path.join(home, 'data/commands.log'), 'utf8').split('\x1e\n').filter(Boolean).map((r) => r.split('\x1f'));
  assert.deepEqual(rows.map((r) => [r[1], r[3] === '/tmp', r[4]]), [['0', false, 'cd /tmp'], ['1', true, 'false'], ['0', true, 'echo "a  b"']]);
});

test('the command line works end to end on a real history file', () => {
  const { home } = setup();
  fs.rmSync(path.join(home, 'data'), { recursive: true });
  const recent = [1, 2, 3].flatMap((n) => {
    const s = Math.floor((Date.now() - n * DAY) / 1000);
    return [`: ${s}:0;touch from-script`, `: ${s + 5}:0;date -u`];
  });
  fs.writeFileSync(path.join(home, '.zsh_history'), `${recent.join('\n')}\n`);
  const cli = path.join(path.dirname(fileURLToPath(import.meta.url)), '../bin/secondshift.js');
  const call = (...args) => spawnSync(process.execPath, [cli, ...args], { cwd: home, encoding: 'utf8', env: { ...process.env, HOME: home, USERPROFILE: home, SECONDSHIFT_HOME: path.join(home, 'data') } });
  const first = call();
  assert.equal(first.status, 0, first.stderr);
  const name = /^ {2}(\S+) {2}3 times/m.exec(first.stdout)[1];
  assert.match(call('show', name).stdout, /touch from-script/);
  assert.equal(call('run', name).status, 1, 'a draft cannot be run');
  assert.equal(call('approve', name).status, 0);
  assert.equal(call('run', name).status, 0);
  assert.ok(fs.existsSync(path.join(home, 'from-script')));
  assert.match(call('nonsense').stderr, /unknown command/);
});

test('on macOS the watcher is kept alive, and the job is timed', () => {
  assert.match(plist('/n', '/x', '/d', 'watch'), /dev\.secondshift\.watch[\s\S]*<string>watch<\/string>[\s\S]*KeepAlive/);
  assert.match(plist('/n', '/x', '/d'), /dev\.secondshift\.tick[\s\S]*StartInterval/);
});

test('a scheduled automation keeps running after the tracking period', () => {
  const { home, store } = setup();
  const a = named(store, 'changes');
  approve(store, a.name, { schedule: true, allowChanges: true });
  store.state.period = { start: NOW - 20 * DAY, days: 14, ended: NOW - DAY };
  assert.deepEqual(tick(store, { home, now: new Date(2026, 0, 16, 14, 1).getTime(), exists: () => true }).ran, [a.name]);
});

test('a shell that saves no times still gets an answer when asked, and nothing in the background', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ss-'));
  fs.writeFileSync(path.join(home, '.zsh_history'), demoHistory(NOW).replace(/^: \d+:0;/gm, ''));
  const look = (useUndated) => study({ home, dataDir: path.join(home, 'data'), days: 7, now: NOW, exists: () => true, useUndated });
  assert.deepEqual(look(false).patterns, []);
  const r = look(true);
  assert.ok(r.patterns.some((p) => p.name === 'lint-test-push'));
  const text = reportText(r);
  assert.match(text, /Your saved history/);
  assert.match(text, /setopt EXTENDED_HISTORY/);
  assert.doesNotMatch(text, /null|NaN|1970|last 7 days/);

  // Someone who already saves times is not told to turn it on.
  fs.appendFileSync(path.join(home, '.zsh_history'), `: ${NOW / 1000 - 60}:0;npm test\n`);
  assert.doesNotMatch(reportText(look(true)), /EXTENDED_HISTORY/);

  // A dated draft knows more, so an undated count does not replace it.
  const store = new Store(path.join(home, 'data'));
  const p = r.patterns.find((x) => x.name === 'lint-test-push');
  saveDrafts(store, [{ ...p, days: 5, habit: { minute: 600, weekdays: true } }]);
  saveDrafts(store, [p]);
  assert.equal(store.find('lint-test-push').days, 5);
  saveDrafts(store, r.patterns);
  assert.doesNotMatch(reportMarkdown(r, store.list()), /null/);
});
