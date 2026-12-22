import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import vm from 'node:vm';
import { script } from '../src/device/sample.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { Recorder, clean, prune, readSpans, writeSpan } from '../src/device/activity.js';
import { advise, hops, kindOf } from '../src/device/advise.js';
import { browserVisits, query, spansFromPoints } from '../src/device/browser.js';
import { BENCHMARKS, BLUEPRINTS } from '../src/device/blueprints.js';
import { filesInOut } from '../src/device/files.js';
import { flowMap } from '../src/device/draw.js';
import { deviceReport, deviceSpans, reportData } from '../src/device/index.js';
import { processes } from '../src/device/process.js';
import { money, page, range, time } from '../src/device/page.js';
import { readHealth, watch } from '../src/device/watch.js';
import { demoSpans } from '../src/demo.js';

const T = new Date(2026, 0, 5, 9, 0).getTime();
// Node 20 does not have it.
const sqlite = process.getBuiltinModule?.('node:sqlite');
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ss-'));
const span = (min, secs, app, host = null, title = null) => ({ ts: T + min * 60_000, secs, app, host, title });

test('private things keep only the app name, and full addresses are never kept', () => {
  const chrome = (url, title = 'T', extra = {}) => clean({ app: 'Google Chrome', url, title, ...extra });
  assert.deepEqual(chrome('https://www.github.com/x?key=1'), { app: 'Google Chrome', title: null, host: 'github.com', kind: 'coding' });
  const hidden = { app: 'Google Chrome', title: null, host: null, kind: 'other' };
  assert.deepEqual(chrome('https://a.co', 'T', { hidden: true }), hidden);
  assert.deepEqual(chrome('https://online.mybank.com/x'), hidden);
  assert.deepEqual(chrome('https://a.co', 'password: hunter22'), hidden);
  assert.deepEqual(clean({ app: '1Password', title: 'Work login' }), { app: '1Password', title: null, host: null, kind: 'other' });
  assert.equal(clean({ app: 'Messages', title: 'x' }, ['messages']), null);
  assert.equal(clean({ app: 'loginwindow' }), null);
});

test('the recorder joins samples, and does not count breaks or sleep', () => {
  const out = [];
  const r = new Recorder((s) => out.push(s));
  const see = (sec, app, idle = 0) => r.add({ app, title: app, idle }, T + sec * 1000);
  see(10, 'A'); see(20, 'A'); see(30, 'B'); see(40, 'B', 500); see(50, 'B', 510); see(8000, 'B'); r.flush();
  assert.deepEqual(out.map((s) => [s.app, s.secs]), [['A', 20], ['B', 10], ['B', 20]]);
  out.length = 0;
  see(8010, 'zoom.us', 900); r.flush();
  assert.equal(out.length, 1, 'listening in a meeting is not a break');
});

test('spans survive a round trip, a broken last line and stay private on disk', () => {
  const dir = temp();
  writeSpan(dir, span(0, 60, 'A'));
  const file = path.join(dir, 'activity/2026-01-05.jsonl');
  fs.appendFileSync(file, '{"ts": 12');
  assert.equal(readSpans(dir, T - 1, T + 1).length, 1);
  // Windows has no modes. There the folder inside your user folder is what keeps others out.
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o077, 0);
});

test('the watcher records, and remembers what macOS blocked', async () => {
  const dir = temp();
  const looks = [{ app: 'A', title: null, idle: 0, blocked: ['titles'] }, { app: 'A', title: null, idle: 0 }];
  await watch({ dataDir: dir, exclude: [], rounds: 2, every: 0.01, look: () => looks.shift() });
  assert.equal(readHealth(dir).blocked.titles, true);
  assert.ok(fs.existsSync(path.join(dir, 'activity')));
});

test('work is sorted by site first, then app, and unknown stays unknown', () => {
  const kind = (app, host, title) => kindOf({ app, host, title });
  assert.equal(kind('Google Chrome', 'docs.google.com', 'Q1 - Google Sheets'), 'sheets');
  assert.equal(kind('Google Chrome', 'docs.google.com', 'Plan - Google Docs'), 'writing');
  assert.equal(kind('Google Chrome', 'mail.google.com'), 'email');
  assert.equal(kind('Google Chrome', 'notgithub.com'), 'research');
  assert.equal(kind('Google Chrome', null), 'other');
  assert.equal(kind('Code', null), 'coding');
  assert.equal(kind('Google Chrome', 'app.qbo.intuit.com'), 'money');
  assert.equal(kind('Google Chrome', 'app.hubspot.com'), 'sales');
  assert.equal(kind('Google Chrome', 'acme.zendesk.com'), 'support');
  assert.equal(kind('Claude', null), 'ai');
});

test('the sums: hours, savings, cost and worth agree with each other', () => {
  const spans = [span(0, 36000, 'Mail'), span(700, 7200, 'Music'), span(900, 3600, 'zoom.us')];
  const a = advise(spans, { rate: 50 });
  assert.equal(a.hours, 13);
  assert.ok(Math.abs(a.saves[0] - 0.7) < 1e-9 && Math.abs(a.saves[1] - 1.8) < 1e-9, 'only email counts');
  assert.ok(Math.abs(a.cost - 10 * (0.15 * 2 + 0.015 * 10)) < 1e-9);
  assert.ok(Math.abs(a.worth[1] - (1.8 * 50 - a.cost)) < 1e-9);
  assert.equal(a.monthly, null, 'one day says nothing about a month');
  assert.equal(advise(spans).worth, null);
  assert.ok(Math.abs(advise(spans, { kinds: { email: { saves: [0.5, 0.5] } } }).saves[0] - 5) < 1e-9);
});

test('hopping between two places is found once per round trip', () => {
  const day = (d) => Array.from({ length: 7 }, (_, i) => span(d * 1440 + i * 2, 120, i % 2 ? 'Mail' : 'Numbers'));
  assert.deepEqual(hops([...day(0), ...day(1)]).map((h) => [h.places, h.trips, h.days]), [[['Mail', 'Numbers'], 6, 2]]);
  assert.equal(hops(day(0)).length, 0, 'one day is not a habit');
});

test('history is read while the browser has it, and long gaps are capped', { skip: sqlite || !spawnSync('sqlite3', ['-version']).error ? false : 'needs SQLite' }, () => {
  const home = temp();
  const dirs = ['Library/Application Support/Google/Chrome/Default', 'AppData/Local/Google/Chrome/User Data/Default'].map((d) => path.join(home, d));
  dirs.forEach((d) => fs.mkdirSync(d, { recursive: true }));
  const at = (min) => (T + min * 60_000 + 11_644_473_600_000) * 1000;
  const sql = `create table urls(id integer, url text, title text); create table visits(id integer, url integer, visit_time integer);
    insert into urls values (1,'https://mail.google.com/a','Inbox'),(2,'https://github.com/x','X');
    insert into visits values (1,1,${at(0)}),(2,2,${at(1)}),(3,1,${at(-9999)});`;
  const file = path.join(dirs[0], 'History');
  if (sqlite) { const db = new sqlite.DatabaseSync(file); db.exec(sql); db.close(); }
  else assert.equal(spawnSync('sqlite3', [file, sql]).status, 0);
  fs.copyFileSync(file, path.join(dirs[1], 'History'));
  const read = (platform) => browserVisits({ home, since: T - 1000, until: T + 3_600_000, platform });
  const visits = read('darwin');
  assert.deepEqual(read('win32'), visits);
  assert.equal(query(path.join(home, 'nothing here'), 'select * from urls'), null);
  assert.deepEqual(visits.map((v) => [Math.round(v.ts), v.host]), [[T, 'mail.google.com'], [T + 60_000, 'github.com']]);
  assert.deepEqual(spansFromPoints(visits).map((s) => s.secs), [60, 180]);
});

test('history is only used for the time before tracking began', () => {
  const dir = temp();
  writeSpan(dir, span(60, 600, 'Mail'));
  const events = [0, 90].map((m) => ({ ts: T + m * 60_000, source: 'zsh', cmd: 'x' })).concat({ ts: T + 1000, source: 'claude', cmd: 'y' });
  const got = deviceSpans({ home: dir, dataDir: dir, since: T - 1, until: T + 7_200_000, events, exclude: [], platform: 'darwin' });
  assert.deepEqual(got.map((s) => s.app), ['Terminal', 'Mail']);
});

test('the page escapes names, leaves out window titles, and works when empty', () => {
  const html = page(advise([span(0, 7200, '<b>Mail</b>', null, 'Secret plan')], { rate: 10 }), { days: 7 });
  assert.doesNotMatch(html, /<b>Mail|Secret plan/);
  assert.match(page(advise([]), { days: 7 }), /Nothing tracked yet/);
  const dir = temp();
  fs.mkdirSync(path.join(dir, 'data'));
  demoSpans().forEach((s) => writeSpan(path.join(dir, 'data'), s));
  const r = deviceReport({ home: dir, dataDir: path.join(dir, 'data'), days: 14, platform: 'linux' });
  assert.match(r.html, /mail\.google\.com and docs|docs\.google\.com and mail/);
});

test('numbers read well', () => {
  assert.deepEqual([time(0.5), time(2), time(1.25)], ['30m', '2h', '1h 15m']);
  assert.deepEqual([money(-3.5), money(1234.4), money(-0.001)], ['\u2212$3.50', '$1,234', '$0.00']);
  assert.equal(range([1, 1], time), '1h');
});

const demoDay = (n) => [0, 1, 2].flatMap((d) => Array.from({ length: n }, (_, i) =>
  span(d * 1440 + i * 10, 600, i % 2 ? 'Mail' : 'Numbers')));

test('the map of today only shows moves that happened', () => {
  const spans = demoDay(6).concat(span(3000 * 10, 7200, 'Pages'));
  const list = processes(spans);
  const records = list.find((p) => p.id === 'records');
  assert.equal(records.hours, 1.5);
  assert.deepEqual(records.map.links, [{ between: ['Mail', 'Numbers'], count: 15 }]);
  assert.deepEqual(records.map.nodes.map((n) => [n.place, n.own]), [['Numbers', true], ['Mail', false]]);
  assert.deepEqual(list.find((p) => p.id === 'documents').map.links, []);
  assert.ok(Math.abs(records.saves[1] - 1.5 * 0.7) < 1e-9);
});

test('the scorecard replays the days without quick looks at messages', () => {
  const spans = [span(0, 1200, 'Code'), span(20, 60, 'Slack'), span(21, 1200, 'Code')];
  const { kpi } = reportData(spans, {}, 7);
  assert.equal(Math.round(kpi.focus.now), 820);
  assert.equal(kpi.focus.target, 2400);
  assert.equal(kpi.switches.target, 0);
  const old = reportData(spans.map((s) => ({ ...s, guessed: true })), {}, 7).kpi;
  assert.equal(old.rhythmKnown, false, 'history cannot tell how long you focused');
});

test('report data for sharing holds no titles or times', () => {
  const text = JSON.stringify(reportData([span(0, 7200, 'Mail', null, 'Secret plan')], {}, 7));
  assert.doesNotMatch(text, /Secret plan|"ts"|"title"/);
});

test('every blueprint can be drawn, and every benchmark names its source', () => {
  for (const [id, b] of Object.entries(BLUEPRINTS)) {
    assert.ok(b.target[0] <= b.target[1] && b.steps.length && b.automate.length && b.prompt && b.first && b.guard, id);
    assert.ok(b.flow.some(([lane, s]) => lane === 'you' && s.startsWith('?')), `${id}: a person decides somewhere`);
    assert.doesNotMatch(flowMap(b.flow, 'x'), /NaN|undefined/);
  }
  for (const b of Object.values(BENCHMARKS)) assert.match(b.url, /^https:/);
});

test('old activity is deleted, recent activity is kept', () => {
  const dir = temp();
  writeSpan(dir, span(0, 60, 'A'));
  writeSpan(dir, span(10 * 1440, 60, 'A'));
  assert.equal(prune(dir, 5, T + 10 * 86_400_000), 1);
  assert.equal(readSpans(dir, 0, Infinity).length, 1);
});

test('window titles are only asked for when turned on', async () => {
  const dir = temp();
  const asked = [];
  const look = (o) => { asked.push(o.windowTitles); return { app: 'A', idle: 0 }; };
  await watch({ dataDir: dir, exclude: [], rounds: 1, look });
  await watch({ dataDir: dir, exclude: [], rounds: 1, look, windowTitles: true });
  assert.deepEqual(asked, [false, true]);
});

test('titles sort the time but are not written down, unless turned on', () => {
  const sheet = { app: 'Google Chrome', url: 'https://docs.google.com/x', title: 'Salaries - Google Sheets', idle: 0 };
  const record = (keepTitles) => {
    const out = [];
    const r = new Recorder((s) => out.push(s), { keepTitles });
    r.add(sheet, T); r.flush();
    return out[0];
  };
  assert.deepEqual([record(false).title, record(false).kind, kindOf(record(false))], [null, 'sheets', 'sheets']);
  assert.equal(record(true).title, 'Salaries - Google Sheets');
});

test('old commands are deleted too, even after stop, and forget removes the rest', () => {
  const home = temp();
  const dir = path.join(home, 'data');
  const log = path.join(dir, 'commands.log');
  const now = Math.floor(Date.now() / 1000);
  const row = (ts, cmd) => `${ts}\x1f0\x1f1\x1f/w\x1f${cmd}\x1e\n`;
  writeSpan(dir, span(0, 60, 'A'));
  writeSpan(dir, { ...span(0, 60, 'A'), ts: Date.now() });
  fs.writeFileSync(log, row(now - 300 * 86_400, 'old one') + row(now, 'new\none'));
  const cli = path.resolve(import.meta.dirname, '../bin/secondshift.js');
  const call = (c) => spawnSync(process.execPath, [cli, c], { encoding: 'utf8', env: { ...process.env, HOME: home, USERPROFILE: home, SECONDSHIFT_HOME: dir } });
  assert.equal(call('list').status, 0);
  assert.equal(fs.readFileSync(log, 'utf8'), row(now, 'new\none'));
  assert.equal(readSpans(dir, 0, Infinity).length, 1);
  assert.equal(call('forget').status, 0);
  assert.equal(fs.existsSync(log) || fs.existsSync(path.join(dir, 'activity')), false);
});

test('files in and out are counted once, without system files or names', () => {
  const search = (home, q) => (q.includes('WhereFroms') ? ['/h/Downloads/a.pdf'] : ['/h/Downloads/a.pdf', '/h/b.xlsx', '/h/Library/c.xlsx', '/h/x/node_modules/r.md', '/h/z.bin']);
  assert.deepEqual(filesInOut({ home: '/h', since: 0, until: 1, platform: 'darwin', search }),
    [{ type: 'PDFs', received: 1, made: 0 }, { type: 'Spreadsheets', received: 0, made: 1 }]);
  assert.equal(filesInOut({ home: '/h', since: 0, until: 1, platform: 'darwin', search: () => null }), null);
});

test('on a Mac, only a window that says it is normal gives its site and title', () => {
  const no = () => { throw new Error('not allowed'); };
  const look = (app, window, titles = true) => {
    const $ = { CGEventSourceSecondsSinceLastEventType: () => 0, NSWorkspace: { sharedWorkspace: { frontmostApplication: { isNil: () => false, localizedName: app } } } };
    const tab = { name: () => 'Page', url: () => 'https://x.example/a' };
    const Application = (name) => (name === 'System Events'
      ? { processes: { whose: () => [{ windows: [{ name: () => 'Title from macOS' }] }] } }
      : { windows: [{ activeTab: tab, ...window }], documents: [tab] });
    return JSON.parse(vm.runInNewContext(script(titles), { ObjC: { import() {}, unwrap: (x) => x }, $, Application }));
  };
  const got = (...a) => { const r = look(...a); return [r.url, r.title, r.hidden]; };
  const shown = ['https://x.example/a', 'Page', false];
  const nothing = [null, null, true];
  assert.deepEqual(got('Google Chrome', { mode: () => 'normal' }), shown);
  assert.deepEqual(got('Arc', { mode: no, incognito: () => false }), shown);
  for (const w of [{ mode: () => 'incognito' }, { mode: no, incognito: () => true }, { mode: no, incognito: no }, {}]) assert.deepEqual(got('Google Chrome', w), nothing);
  for (const app of ['Safari', 'Firefox', 'Tor Browser']) assert.deepEqual(got(app, {}), nothing);
  const denied = look('Google Chrome', { activeTab: { name: no, url: no } });
  assert.deepEqual([denied.blocked, denied.title, denied.url], [['browser'], null, null]);
  assert.equal(look('Notes', {}).title, 'Title from macOS');
});
