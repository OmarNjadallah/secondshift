import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

const script = new URL('../install.sh', import.meta.url).pathname;
const skip = process.platform === 'win32' ? 'install.ps1 is tested by the release build' : false;

// Stands in for the Mac commands, so the steps can be checked on any system.
function setup({ machine = 'arm64', sum } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'secondshift-install-'));
  const at = (...p) => path.join(dir, ...p);
  for (const d of ['bin', 'release', 'apps', 'home']) fs.mkdirSync(at(d));
  const zip = `secondshift-mac-${machine === 'arm64' ? 'arm64' : 'x64'}.zip`;
  fs.writeFileSync(at('release', zip), 'app');
  fs.writeFileSync(at('release', 'SHA256SUMS.txt'), `${sum ?? createHash('sha256').update('app').digest('hex')}  ${zip}\n`);
  const fake = {
    uname: `[ "$1" = -m ] && echo ${machine} || echo Darwin`,
    sysctl: 'exit 1',
    pkill: 'exit 1',
    ditto: 'mkdir -p "$4/secondshift.app" && cp "$3" "$4/secondshift.app/new"',
    open: `echo "$1" > "${at('opened')}"`,
  };
  for (const [name, body] of Object.entries(fake)) fs.writeFileSync(at('bin', name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  const env = { ...process.env, HOME: at('home'), PATH: `${at('bin')}:${process.env.PATH}`, SECONDSHIFT_FROM: `file://${at('release')}`, SECONDSHIFT_APPS: at('apps') };
  return { at, run: () => spawnSync('sh', [script], { env, encoding: 'utf8' }) };
}

for (const machine of ['arm64', 'x86_64']) {
  test(`install.sh replaces the old app and opens the new one on ${machine}`, { skip }, () => {
    const { at, run } = setup({ machine });
    fs.mkdirSync(at('apps', 'secondshift.app'));
    fs.writeFileSync(at('apps', 'secondshift.app', 'old'), '');
    const r = run();
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(fs.readdirSync(at('apps', 'secondshift.app')), ['new']);
    assert.equal(fs.readFileSync(at('opened'), 'utf8').trim(), at('apps', 'secondshift.app'));
  });
}

test('install.sh keeps the old app when the checksum is wrong', { skip }, () => {
  const { at, run } = setup({ sum: 'f'.repeat(64) });
  fs.mkdirSync(at('apps', 'secondshift.app'));
  fs.writeFileSync(at('apps', 'secondshift.app', 'old'), '');
  const r = run();
  assert.equal(r.status, 1);
  assert.match(r.stderr, /checksum/);
  assert.deepEqual(fs.readdirSync(at('apps', 'secondshift.app')), ['old']);
});

test('install.sh runs nothing when its own download stops halfway', { skip }, () => {
  const half = fs.readFileSync(script, 'utf8').split('\nfail() {')[0];
  assert.equal(execFileSync('sh', { input: half, encoding: 'utf8' }), '');
});
