import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { demoItems } from '../src/demo.js';
import { Recorder, clean, prune, readSpans } from '../src/device/activity.js';
import { page } from '../src/device/page.js';
import { advise } from '../src/device/advise.js';
import { chainText, handwork, stepOf } from '../src/device/steps.js';
import { describe } from '../src/device/windows.js';
import { readItems, readTrace, saveTrace, trace, traceText } from '../src/trace.js';

const T = new Date(2026, 0, 5, 9, 0).getTime();
const HOUR = 3_600_000;
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ss-'));

test('steps are read from any address, not from a list of apps', () => {
  for (const [url, step] of Object.entries({
    'https://erp.nobody-knows.example/sales/orders/create': 'new order',
    'https://books.example/app/invoices/8841/edit': 'edit invoice',
    'https://books.example/app/invoices': 'invoices',
    'https://books.example/app/invoices/8841': 'invoice',
    'https://x.example/CreateIssue.jspa': 'new issue',
    'https://github.com/a/b/issues/new': 'new issue',
    'https://linear.app/acme/team/ENG/new': 'new item',
    'https://mail.google.com/mail/u/0/#inbox/FMfcgz': 'inbox',
    'https://mail.google.com/mail/u/0/#inbox?compose=new': 'new message',
    'https://calendar.google.com/calendar/u/0/r/eventedit': 'new event',
    'https://docs.google.com/spreadsheets/d/1xY/edit#gid=0': 'spreadsheet',
    'https://app.slack.com/client/T01/D02': 'direct message',
    'not an address': '',
  })) assert.equal(stepOf(url), step, url);
});

test('a step never holds a name, a number, a title or a key', () => {
  for (const url of ['https://x.example/bob-smith/divorce-papers', 'https://x.example/files/salary-list-bob', 'https://x.example/?token=abc&q=order',
    'https://notion.so/Order-from-Bob-Smith-0a1b', 'https://x.example/messages/bob.smith@mail.example']) {
    assert.match(stepOf(url), /^(file|message|)$/, url);
  }
});

test('steps are only noted when turned on, and never for private or uncertain windows', () => {
  const raw = { app: 'Google Chrome', url: 'https://x.example/orders/9', title: 'T', sure: true };
  assert.equal('step' in clean(raw), false);
  const step = (extra, exclude = []) => clean({ ...raw, ...extra }, exclude, false, true).step;
  assert.equal(step({}), 'order');
  assert.equal(step({ hidden: true }), null);
  assert.equal(step({ sure: false }), null, 'Safari does not say whether a window is private');
  assert.equal(step({ url: 'https://my.bank.example/transfers/1' }), null);
  assert.equal(step({}, ['x.example']), null);
  const windows = (name) => describe({ exe: 'chrome', window: '1', text: 'T', name, address: 'x.example/orders/9', typing: false, idle: 0, copies: 4 });
  assert.deepEqual([windows('T - Google Chrome').sure, windows('T - Google Chrome (Incognito)').sure], [true, false]);
  assert.equal(windows('T - Google Chrome').copies, 4);
});

test('a copy belongs to the place before the move, and is dropped around private places', () => {
  const record = (steps, looks) => {
    const out = [];
    const r = new Recorder((s) => out.push(s), { steps });
    looks.forEach(([app, copies], i) => r.add({ app, copies, idle: 0 }, T + i * 10_000));
    r.flush();
    return out.map((s) => [s.app, s.copied ?? false]);
  };
  assert.deepEqual(record(true, [['Mail', 5], ['Numbers', 6], ['Mail', 6]]), [['Mail', true], ['Numbers', false], ['Mail', false]]);
  assert.deepEqual(record(true, [['Mail', 5], ['1Password', 6], ['Mail', 7]]), [['Mail', false], ['1Password', false], ['Mail', false]]);
  assert.deepEqual(record(false, [['Mail', 5], ['Numbers', 6]]), [['Mail', false], ['Numbers', false]]);
});

const day = (d, list, secs = 40) => list.map(([place, step, copied], i) => ({
  ts: T + d * 24 * HOUR + i * secs * 1000, secs, app: place.includes('.') ? 'Google Chrome' : place, host: place.includes('.') ? place : null, title: null, step, copied,
}));
const DM = ['chat.example', 'direct message', true];
const NEW = ['tickets.example', 'new issue'];

test('a chain is found in apps nobody listed, with where the copying happens', () => {
  const spans = [0, 1, 2].flatMap((d) => day(d, [DM, NEW, DM, ['shop.example', 'orders'], DM, NEW, DM]));
  const [h, ...rest] = handwork(spans);
  assert.equal(chainText(h), 'chat.example (direct message) \u2192 tickets.example (new issue) \u2192 back');
  assert.deepEqual([h.runs, h.days, h.copied, h.copiedAt, h.secs], [6, 3, 6, 0, 80]);
  assert.equal(rest.length, 0, 'the moves in it are not counted again');
});

test('long chains are kept whole, and ordinary switching is not called handwork', () => {
  const four = [['a.example', ''], ['b.example', ''], ['c.example', ''], ['d.example', '']];
  const [h] = handwork([0, 1, 2, 3].flatMap((d) => day(d, four)));
  assert.equal(h.steps.length, 4);
  const code = Array.from({ length: 12 }, (_, i) => [i % 2 ? 'Code' : 'Terminal', '']);
  assert.deepEqual(handwork([0, 1, 2].flatMap((d) => day(d, code))), []);
  assert.deepEqual(handwork([0, 1, 2, 3].flatMap((d) => day(d, four, 1200))), [], 'twenty minutes in one place is the work itself');
  assert.deepEqual(handwork([0, 1, 2, 3].flatMap((d) => day(d, four)).map(({ step, ...s }) => s)), [], 'nothing without steps on');
});

const item = (app, kind, id, hours, by, text, extra = {}) => ({ app, kind, id, at: T + hours * HOUR, by, text, ...extra });
const run = (items) => trace(readItems(JSON.stringify(items), [...new Set(items.map((x) => x.app))]));

test('work is followed through any apps, by link, number, words or the agent', () => {
  const items = [0, 1, 2, 3].flatMap((i) => [
    item('mail', 'request', `q${i}`, i * 30, 'other', `Please send ${70010 + i} to Omar`, { thread: `t${i}` }),
    item('erp', 'order', `ORD-${i}00`, i * 30 + 1, 'me', `nr ${70010 + i}`),
    item('books', 'invoice', `INV-${i}`, i * 30 + 3, 'me', `for ORD-${i}00`),
    ...(i ? [item('mail', 'request', `r${i}`, i * 30 + 4, 'me', 'done', { thread: `t${i}` })] : []),
  ]);
  const { routes: [r] } = run(items);
  assert.deepEqual(r.steps.map((s) => s.app), ['mail', 'erp', 'books']);
  assert.deepEqual([r.runs, r.of, r.answered, r.wait], [4, 4, 3, 3 * HOUR]);
  const named = [0, 1, 2].flatMap((i) => [item('a', 'x', `s${i}`, i, 'other', 'other words'), item('b', 'y', `d${i}`, i + 0.5, 'me', 'nothing shared', { from: `s${i}` })]);
  assert.equal(run(named).routes[0].agent, 3);
});

test('things that only look related are not joined', () => {
  const near = [0, 1, 2, 3].flatMap((i) => [item('a', 'x', `s${i}`, i, 'other', `please look at the page for team ${'abcd'[i]}`), item('b', 'y', `d${i}`, i + 0.5, 'me', 'lunch menu and holiday plan')]);
  assert.deepEqual(run(near).routes, []);
  const link = [0, 1, 2].flatMap((i) => [item('a', 'x', `s${i}`, i, 'other', 'q', { url: `https://a.example/${i}` }), item('b', 'y', `d${i}`, i + 0.5, 'me', `see https://a.example/${i}9`)]);
  assert.deepEqual(run(link).routes, [], 'one address inside a longer one is not a link');
});

test('what an integration already does is not called handwork', () => {
  const items = [0, 1, 2, 3].flatMap((i) => [item('a', 'x', `s${i}`, i, 'other', `code ${90010 + i}`), item('b', 'y', `d${i}`, i + 0.5, i < 3 ? 'me' : 'auto', `code ${90010 + i}`)]);
  const [r] = run(items).routes;
  assert.deepEqual([r.runs, r.auto, r.of], [3, 1, 3]);
});

test('the same answer written again and again is found', () => {
  const items = ['Sara', 'Lina', 'Adam'].map((n, i) => item('chat', 'message', `m${i}`, i, 'me', `Hi ${n}, you can reset your password from the settings page under security`));
  assert.equal(run(items).repeats[0].runs, 3);
});

test('items need a yes for their app, and mistakes are explained', () => {
  const one = [item('a', 'x', '1', 0, 'me', 't')];
  assert.throws(() => readItems(JSON.stringify(one), []), /a is not connected/);
  assert.throws(() => readItems('{', ['a']), /not JSON/);
  assert.throws(() => readItems(JSON.stringify([{ ...one[0], by: 'Bob' }]), ['a']), /"by" must be/);
  assert.throws(() => readItems(JSON.stringify([{ ...one[0], app: '<b>' }]), ['a']), /app name/);
  assert.throws(() => readItems(JSON.stringify([...one, ...one]), ['a']), /twice/);
});

test('only counts are kept, and they are deleted with the rest', () => {
  const dir = temp();
  const t = trace(readItems(JSON.stringify(demoItems(T)), ['slack', 'linear', 'gmail', 'sheets']));
  assert.match(traceText(t), /message in slack \u2192 ticket in linear\n {4}10 of the 10 .* 8 times you then answered/);
  saveTrace(dir, t);
  const file = path.join(dir, 'activity/traced.json');
  assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /SHOP-|Safari|Customer/);
  assert.deepEqual(readSpans(dir, 0, Infinity), []);
  assert.match(page(advise([{ ts: T, secs: 9000, app: 'Mail', host: null }]), { days: 7, traced: readTrace(dir) }), /message in slack/);
  prune(dir, 180, Date.now() + 200 * 24 * HOUR);
  assert.equal(readTrace(dir), null);
});

test('connect, trace and disconnect from the command line', () => {
  const home = temp();
  const dir = path.join(home, 'data');
  const cli = path.resolve(import.meta.dirname, '../bin/secondshift.js');
  const call = (args, input = '') => spawnSync(process.execPath, [cli, ...args], { input, encoding: 'utf8', env: { ...process.env, HOME: home, USERPROFILE: home, SECONDSHIFT_HOME: dir } });
  const items = JSON.stringify(demoItems());
  assert.match(call(['trace'], items).stderr, /no apps connected/);
  assert.match(call(['connect', 'Slack']).stdout, /Connected slack/);
  assert.match(call(['trace'], items).stderr, /linear is not connected/);
  for (const app of ['linear', 'gmail', 'sheets']) call(['connect', app]);
  assert.match(call(['trace'], items).stdout, /ticket in linear/);
  assert.ok(readTrace(dir));
  assert.match(call(['disconnect', 'slack']).stdout, /deleted the counts/);
  assert.equal(readTrace(dir), null);
  assert.match(call(['connect']).stdout, /gmail, linear, sheets/);
  assert.match(call(['handwork']).stdout, /No steps recorded yet/);
});

test('trace waits for an agent that is still writing', { skip: process.platform === 'win32' && 'needs sh' }, () => {
  const dir = temp();
  fs.writeFileSync(path.join(dir, 'config.json'), '{"connected":["slack","linear","gmail","sheets"]}');
  const cli = path.resolve(import.meta.dirname, '../bin/secondshift.js');
  fs.writeFileSync(path.join(dir, 'items.json'), JSON.stringify(demoItems()));
  const slow = `process.stdout.write('');setTimeout(() => process.stdout.write(require('fs').readFileSync(process.env.ITEMS)), 400)`;
  const r = spawnSync('sh', ['-c', '"$NODE" -e "$SLOW" | "$NODE" "$CLI" trace'], { encoding: 'utf8',
    env: { ...process.env, NODE: process.execPath, SLOW: slow, CLI: cli, ITEMS: path.join(dir, 'items.json'), SECONDSHIFT_HOME: dir } });
  assert.equal(r.stderr, '');
  assert.match(r.stdout, /message in slack → ticket in linear/);
});
