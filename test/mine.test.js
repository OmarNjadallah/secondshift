import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build, readable } from '../src/build.js';
import { backtest, mine } from '../src/mine.js';

// Monday 5 January 2026, local time.
const at = (day, hour, minute = 0) => new Date(2026, 0, 5 + day, hour, minute).getTime();
const run = (ts, commands, extra = {}) => commands.map((cmd, i) =>
  ({ ts: ts + i * 20_000, cmd, cwd: null, exit: null, session: 'a', source: 'hook', ...extra }));
const exists = () => true;

const ship = (d, msg, branch) => run(at(d, 11, d), ['npm test', 'git add -A', `git commit -m "${msg}"`, `git push -u origin ${branch}`]);

test('finds the longest repeated sequence and turns changing parts into inputs', () => {
  const [p, ...rest] = mine([ship(0, 'one', 'a-x'), ship(1, 'two', 'b-x'), ship(2, 'three', 'c-x')].flat());
  assert.equal(rest.length, 0);
  assert.deepEqual(p.steps.map(readable), ['npm test', 'git add -A', 'git commit -m <1>', 'git push -u origin <2>']);
  assert.equal(p.runs, 3);
  assert.equal(p.saved, 9);
  assert.deepEqual(p.habit, { minute: 661, weekdays: true });
});

test('a value used twice is asked for once', () => {
  const events = ['a-x', 'b-x', 'c-x'].flatMap((b, d) => run(at(d, 9), [`git checkout ${b}`, `git push origin ${b}`]));
  const [p] = mine(events);
  assert.equal(p.inputs.length, 1);
  assert.deepEqual(p.steps.map(readable), ['git checkout <1>', 'git push origin <1>']);
});

test('one busy day is not a habit, and failed runs do not count', () => {
  const busy = [9, 11, 13, 15].flatMap((h) => run(at(0, h), ['make lint', 'make build']));
  assert.equal(mine(busy).length, 0);
  const failing = [0, 1, 2].flatMap((d) => run(at(d, 9), ['make lint', 'make build'], { exit: 1 }));
  assert.equal(mine(failing).length, 0);
});

test('sequences do not cross editors, long pauses or other sessions', () => {
  const broken = [0, 1, 2].flatMap((d) => [
    ...run(at(d, 9), ['make lint', 'vim x', 'make build']),
    ...run(at(d, 12), ['make docs']), ...run(at(d, 13), ['make site']),
    ...run(at(d, 15), ['make one'], { session: 'a' }), ...run(at(d, 15, 1), ['make two'], { session: 'b' }),
  ]);
  assert.equal(mine(broken).length, 0);
});

test('no command is counted in two automations', () => {
  const events = [0, 1, 2, 3].flatMap((d) => run(at(d, 9), ['make a', 'make b', 'make c']));
  const total = mine(events).reduce((n, p) => n + p.runs * p.keys.length, 0);
  assert.equal(total, 12);
});

test('the backtest learns only from days before the ones it checks', () => {
  const same = [0, 1, 2, 3, 4, 5].flatMap((d) => run(at(d, 9), ['make a', 'make b']));
  const r = backtest(same);
  assert.deepEqual([r.learnDays, r.testDays, r.hits, r.covered], [5, 1, 1, 2]);
  const onlyLate = [0, 1, 2, 3].flatMap((d) => run(at(d, 9), [`one${d}`, `two${d}`]))
    .concat([4, 5].flatMap((d) => [9, 12, 15].flatMap((h) => run(at(d, h), ['make a', 'make b']))));
  assert.equal(backtest(onlyLate).hits, 0);
});

test('scripts confirm dangerous steps, check inputs and refuse unknown programs', () => {
  const events = [0, 1, 2].flatMap((d) => run(at(d, 9), ['rm -rf dist', `git checkout b-${d}`], { cwd: "/it's here" }));
  const [p] = mine(events);
  const b = build(p, { exists });
  assert.equal(b.risk, 'danger');
  assert.match(b.script, /read -r -p .*\n.*Stopped.*\nrm -rf dist/);
  assert.match(b.script, /cd -- '\/it'\\''s here'/);
  assert.match(b.script, /"\$#" -ne 1/);
  assert.equal(b.problem, null);
  assert.match(build(p, { exists: (x) => x !== 'git' }).problem, /git is not a program/);
});

const undated = (cmds) => cmds.map((cmd, order) => ({ ts: null, cmd, cwd: null, exit: null, session: null, source: 'zsh', order }));
const other = (n, count) => Array.from({ length: count }, (_, i) => `tool${n}x${i} go`);

test('a history without times still gives routines, but no days, length or schedule', () => {
  const [p, ...rest] = mine(undated([0, 1, 2, 3].flatMap((n) => ['npm test', 'git add -A', `git commit -m "${n}"`, ...other(n, 40)])));
  assert.equal(rest.length, 0);
  assert.deepEqual(p.steps.map(readable), ['npm test', 'git add -A', 'git commit -m <1>']);
  assert.deepEqual([p.runs, p.days, p.medianMs, p.habit], [4, null, null, null]);
});

test('without times, one busy sitting or three repeats are not enough', () => {
  const sitting = Array.from({ length: 10 }, () => ['make lint', 'make build', 'make docs x']).flat();
  assert.equal(mine(undated([...sitting, ...other(0, 200)])).length, 0);
  assert.equal(mine(undated([0, 1, 2].flatMap((n) => ['make lint', 'make build', ...other(n, 90)]))).length, 0);
});

test('without times, going to a folder from the top starts a new stretch', () => {
  const days = [0, 1, 2, 3].flatMap((n) => [...other(n, 40), 'make build', 'make site', 'cd ~/code/shop', 'git pull', 'npm ci']);
  const found = mine(undated(days)).map((p) => p.steps.map(readable));
  assert.deepEqual(found.sort(), [['cd ~/code/shop', 'git pull', 'npm ci'], ['make build', 'make site']]);
});

test('without times, the check learns from the first commands and is tested on the rest', () => {
  const b = backtest(undated(Array.from({ length: 10 }, (_, n) => ['make lint', 'make build', ...other(n, 28)]).flat()));
  assert.deepEqual([b.learnCommands, b.commands, b.learned, b.used, b.hits, b.covered], [210, 90, 1, 1, 3, 6]);
  assert.equal(backtest(undated(other(0, 50))), null);
});
