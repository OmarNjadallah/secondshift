// Opens the packaged app like a new person would, and checks that it tracks, reports and quits.
// node test/smoke-app.js <path to the program inside the packaged app>
// It removes this computer's own background job, so run it on a build machine, not on your own.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PORT = 9377;
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ss-smoke-'));
const wait = (s) => new Promise((r) => { setTimeout(r, s * 1000); });

async function until(what, check, seconds = 40) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await wait(0.5)) {
    try { const found = await check(); if (found) return found; } catch { /* not ready yet */ }
  }
  throw new Error(`gave up waiting for: ${what}`);
}

const flags = [`--remote-debugging-port=${PORT}`, `--user-data-dir=${path.join(dataDir, 'browser')}`];
if (process.platform === 'linux') flags.push('--no-sandbox');
const app = spawn(path.resolve(process.argv[2]), flags, { env: { ...process.env, SECONDSHIFT_HOME: dataDir }, stdio: 'inherit' });
const ended = new Promise((r) => { app.once('exit', r); });

const targets = async () => (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
try {
  const page = await until('the window', async () => (await targets()).find((t) => t.url.endsWith('ui/index.html')));
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r, no) => { socket.onopen = r; socket.onerror = no; });
  let id = 0;
  const run = (expression) => new Promise((resolve) => {
    const mine = ++id;
    const hear = ({ data }) => {
      const m = JSON.parse(data);
      if (m.id !== mine) return;
      socket.removeEventListener('message', hear);
      resolve(m.result.result?.value);
    };
    socket.addEventListener('message', hear);
    socket.send(JSON.stringify({ id: mine, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
  });

  assert.equal((await run('secondshift.view()')).phase, 'setup');
  assert.equal(fs.existsSync(path.join(dataDir, 'activity')), false, 'nothing is recorded before consent');
  assert.deepEqual(await run('secondshift.act("begin", { agreed: true, days: 7, openAtLogin: false, rate: 40 })'), {});
  const health = await until('a first look at the screen', () => JSON.parse(fs.readFileSync(path.join(dataDir, 'activity/health.json'), 'utf8')));
  console.log('tracker:', JSON.stringify(health));
  if (process.platform !== 'linux') assert.equal(health.error, null);
  assert.equal((await run('secondshift.view()')).phase, 'tracking');
  assert.deepEqual(await run('secondshift.act("report")'), {});
  await until('the report window', async () => (await targets()).some((t) => t.url.endsWith('latest.html')));
  assert.deepEqual(await run('secondshift.act("pause", "open")'), {});
  assert.equal((await run('secondshift.view()')).phase, 'paused');
  assert.equal(fs.existsSync(path.join(dataDir, 'app.pid')), false);
  console.log('The packaged app works: setup, tracking, report and pause.');
} finally {
  app.kill();
  await Promise.race([ended, wait(10)]);
}
process.exit(0);
