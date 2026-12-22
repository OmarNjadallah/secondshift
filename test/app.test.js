import assert from 'node:assert/strict';
import { fork as forkNode } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Tracker, cleanSettings, summary } from '../app/tracker.js';
import { writeSpan } from '../src/device/activity.js';
import { Store } from '../src/store.js';

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ss-app-'));

/** Stands in for the worker, and remembers what was started. */
function fakes() {
  const all = [];
  const fork = (args) => {
    let end;
    const done = new Promise((r) => { end = r; });
    const p = { args, on: true, done, end: (r) => { p.on = false; end({ code: 0, out: '', err: '', ...r }); }, stop: () => p.end(), kill: () => p.end() };
    all.push(p);
    if (args[0] !== 'watch') p.end();
    return p;
  };
  return { all, fork, watching: () => all.filter((p) => p.args[0] === 'watch' && p.on).length };
}

function setup(options = {}) {
  const f = fakes();
  const dataDir = temp();
  const tracker = new Tracker({ dataDir, fork: f.fork, retry: 10, ...options });
  return { ...f, dataDir, tracker };
}

test('nothing is watched before the person agrees', async () => {
  const { tracker, watching } = setup();
  await tracker.check();
  assert.equal(tracker.view().phase, 'setup');
  await assert.rejects(tracker.start(7), /agreement/);
  assert.equal(watching(), 0);
});

test('someone who agreed to an older version is asked again', async () => {
  const dataDir = temp();
  fs.writeFileSync(path.join(dataDir, 'app.json'), '{"consent":{"version":0}}');
  new Store(dataDir).write('state.json', JSON.stringify({ period: { start: Date.now(), days: 7 } }));
  const { fork, watching } = fakes();
  const tracker = new Tracker({ dataDir, fork });
  await tracker.check();
  assert.equal(tracker.view().phase, 'setup');
  assert.equal(watching(), 0);
});

test('start, pause, resume, stop: never more than one watcher', async () => {
  let taken = 0;
  const { tracker, watching, dataDir } = setup({ takeOver: () => { taken++; } });
  tracker.agree();
  await tracker.start(7);
  assert.deepEqual([watching(), taken, tracker.view().phase, tracker.view().day], [1, 1, 'tracking', 1]);
  assert.equal(fs.readFileSync(path.join(dataDir, 'app.pid'), 'utf8'), String(process.pid));
  await Promise.all([tracker.pause(null), tracker.resume(), tracker.check(), tracker.pause(null)]);
  assert.deepEqual([watching(), tracker.view().phase], [0, 'paused']);
  assert.equal(fs.existsSync(path.join(dataDir, 'app.pid')), false);
  await Promise.all([tracker.resume(), tracker.check(), tracker.check()]);
  assert.equal(watching(), 1);
  await tracker.stop();
  assert.deepEqual([watching(), tracker.view().phase], [0, 'stopped']);
});

test('a pause survives a restart and ends by itself', async () => {
  const { tracker, watching, dataDir, fork } = setup();
  tracker.agree();
  await tracker.start(30);
  await tracker.pause(Date.now() + 60);
  const next = new Tracker({ dataDir, fork });
  await next.check();
  assert.equal(watching(), 0);
  await new Promise((r) => { setTimeout(r, 80); });
  await next.check();
  assert.equal(watching(), 1);
  await next.quit();
});

test('a period started from the command line goes on', async () => {
  const { tracker, dataDir } = setup();
  const start = Date.now() - 2 * 86_400_000;
  new Store(dataDir).write('state.json', JSON.stringify({ period: { start, days: 30 } }));
  tracker.agree();
  await tracker.start(7);
  assert.deepEqual([tracker.period.start, tracker.view().day, tracker.view().days], [start, 3, 30]);
  await tracker.quit();
});

test('a watcher that dies is reported and started again', async () => {
  const { tracker, all, watching } = setup();
  tracker.agree();
  await tracker.start(7);
  all.find((p) => p.args[0] === 'watch').end({ code: 1, err: 'cannot read config.json' });
  await new Promise((r) => { setImmediate(r); });
  assert.match(tracker.view().error, /config\.json/);
  await new Promise((r) => { setTimeout(r, 50); });
  assert.equal(watching(), 1);
  await tracker.quit();
});

test('new exclusions restart the watcher, and other settings are kept', async () => {
  const { tracker, all, watching, dataDir } = setup();
  fs.writeFileSync(path.join(dataDir, 'config.json'), '{"kinds":{"sheets":{"saves":[0.2,0.5]}}}');
  tracker.agree();
  await tracker.start(7);
  await tracker.saveSettings({ rate: 40, exclude: [' Messages ', '', 'Messages'] });
  assert.equal(all.filter((p) => p.args[0] === 'watch').length, 2);
  assert.equal(watching(), 1);
  const saved = JSON.parse(fs.readFileSync(path.join(dataDir, 'config.json'), 'utf8'));
  assert.deepEqual(saved, { kinds: { sheets: { saves: [0.2, 0.5] } }, rate: 40, exclude: ['Messages'] });
  await tracker.quit();
  assert.throws(() => cleanSettings({ rate: -1 }), /above 0/);
  assert.throws(() => cleanSettings({ exclude: 'all' }), /not valid/);
});

test('deleting recordings keeps the agreement and carries on', async () => {
  const { tracker, watching, dataDir } = setup();
  tracker.agree();
  await tracker.start(7);
  writeSpan(dataDir, { ts: Date.now() - 1000, secs: 600, app: 'Code', host: null });
  assert.equal(tracker.view(Date.now() + 1).today.secs, 600);
  await tracker.forget();
  assert.equal(tracker.view(Date.now() + 1).today.secs, 0);
  assert.deepEqual([watching(), tracker.view().phase], [1, 'tracking']);
  await tracker.quit();
});

test('after the last day it stops recording, says so once, and keeps that report', async () => {
  let told = 0;
  const { tracker, dataDir, fork, watching } = setup({ onReport: () => { told++; } });
  tracker.agree();
  await tracker.start(7);
  await tracker.ticking;
  assert.equal(told, 0);
  const lastReport = path.join(dataDir, 'latest.html');
  fs.writeFileSync(lastReport, '');
  tracker.fork = (args) => {
    const s = new Store(dataDir);
    s.state.period = { ...s.state.period, ended: Date.now(), lastReport };
    s.save();
    return fork(args);
  };
  await tracker.tick();
  await tracker.check();
  await tracker.tick();
  tracker.fork = fork;
  assert.deepEqual([told, watching(), tracker.view().phase, await tracker.report()], [1, 0, 'finished', lastReport]);
  assert.ok(tracker.ticker, 'approved automations keep their schedule');
  await tracker.start(30);
  assert.deepEqual([watching(), tracker.view().phase, tracker.view().day, tracker.view().days], [1, 'tracking', 1, 30]);
  await tracker.quit();
});

test('today counts a site under its own name', () => {
  const t = summary([{ app: 'Chrome', host: 'a.co', secs: 60 }, { app: 'Code', host: null, secs: 100 }, { app: 'Arc', host: 'a.co', secs: 90 }], 1);
  assert.deepEqual(t, { secs: 250, top: [{ name: 'a.co', secs: 150 }], more: 1 });
});

test('the real worker makes a report, and ends when told to', { timeout: 60_000 }, async () => {
  const dataDir = temp();
  const file = fileURLToPath(new URL('../app/worker.js', import.meta.url));
  const fork = (args) => {
    const child = forkNode(file, args, { env: { ...process.env, SECONDSHIFT_HOME: dataDir }, silent: true });
    let err = '';
    child.stderr.on('data', (d) => { err += d; });
    return { child, stop: () => child.send('stop'), kill: () => child.kill(), done: new Promise((r) => { child.once('exit', (code) => r({ code, out: '', err })); }) };
  };
  const tracker = new Tracker({ dataDir, fork });
  const report = await tracker.report();
  assert.match(fs.readFileSync(report, 'utf8'), /<html/);
  assert.doesNotMatch(fs.readFileSync(report, 'utf8'), /<script/);
  const w = fork(['watch']);
  await new Promise((r) => { setTimeout(r, 1500); });
  w.stop();
  assert.equal((await w.done).code, 0);
});
