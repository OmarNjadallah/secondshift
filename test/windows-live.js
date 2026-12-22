// Run by hand or in CI on a real Windows machine: node test/windows-live.js
// Opens Edge and Chrome, normal and private, and checks what the tracker sees. It closes only what it opened.

import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { sample } from '../src/device/sample.js';
import { closeWindows } from '../src/device/windows.js';

const server = http.createServer((_, res) => res.end('<title>Quarterly plan</title>hello')).listen(0, '127.0.0.1');
await new Promise((r) => { server.once('listening', r); });
const url = `http://localhost:${server.address().port}/`;
const wait = (s) => new Promise((r) => { setTimeout(r, s * 1000); });

async function look(program, flag) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ss-live-'));
  const child = spawn(program, [`--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--new-window', ...flag, url], { stdio: 'ignore' });
  try {
    let seen;
    for (let i = 0; i < 20; i++) {
      await wait(1.5);
      seen = await sample({ timeout: 60_000 });
      if (/Edge|Chrome/.test(seen.app ?? '') && (seen.hidden || seen.url)) break;
    }
    return seen;
  } finally {
    spawnSync('taskkill', ['/f', '/t', '/pid', String(child.pid)]);
    await wait(2);
  }
}

try {
  const folders = [process.env.ProgramFiles, process.env['ProgramFiles(x86)']];
  let checked = 0;
  for (const [file, flag] of [['Microsoft/Edge/Application/msedge.exe', '--inprivate'], ['Google/Chrome/Application/chrome.exe', '--incognito']]) {
    const program = folders.map((f) => path.join(f, file)).find((f) => fs.existsSync(f));
    if (!program) continue;
    const normal = await look(program, []);
    console.log(file, normal);
    assert.equal(new URL(normal.url).hostname, 'localhost');
    assert.deepEqual([normal.hidden, normal.sure, 'copies' in normal], [false, true, false]);
    const secret = await look(program, [flag]);
    console.log(file, flag, secret);
    assert.deepEqual([secret.hidden, secret.url, secret.title], [true, null, null]);
    checked++;
  }
  assert.ok(checked, 'no browser found');
  const copies = async () => (await sample({ timeout: 60_000, steps: true })).copies;
  const before = await copies();
  assert.equal(await copies(), before, 'looking is not copying');
  spawnSync('clip.exe', { input: 'a secret' });
  assert.ok(await copies() > before, 'a copy is noticed');
  console.log('What the tracker sees is right.');
} finally {
  closeWindows();
  server.close();
}
