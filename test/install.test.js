import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const skip = process.platform === 'win32' ? 'install.ps1 is tested in CI' : false;

test('install.sh installs a working command', { skip }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ss-install-'));
  const tgz = path.join(dir, 'main.tar.gz');
  // The same shape as GitHub's download: everything inside one folder.
  fs.mkdirSync(path.join(dir, 'secondshift-main'));
  for (const f of ['bin', 'src', 'package.json']) fs.cpSync(path.join(root, f), path.join(dir, 'secondshift-main', f), { recursive: true });
  execFileSync('tar', ['-czf', tgz, '-C', dir, 'secondshift-main']);
  const env = { ...process.env, SECONDSHIFT_FROM: `file://${tgz}`, npm_config_prefix: path.join(dir, 'global') };
  const r = spawnSync('sh', [path.join(root, 'install.sh')], { env, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const version = execFileSync(path.join(dir, 'global/bin/secondshift'), ['--version'], { encoding: 'utf8' });
  assert.equal(version.trim(), JSON.parse(read('package.json')).version);
});

test('install.sh runs nothing when its own download stops halfway', { skip }, () => {
  const half = read('install.sh').split('\nmain\n')[0];
  assert.equal(execFileSync('sh', { input: half, encoding: 'utf8' }), '');
});

test('the skill and the plugin match the package', () => {
  const { name, version } = JSON.parse(read('package.json'));
  const plugin = JSON.parse(read('.claude-plugin/plugin.json'));
  assert.deepEqual([plugin.name, plugin.version], [name, version]);
  assert.match(read('SKILL.md'), new RegExp(`^---\nname: ${name}\ndescription: .{50,1000}\n---\n`));
});

test('every command the skill uses exists', () => {
  const cli = read('src/cli.js');
  const used = new Set([...read('SKILL.md').matchAll(/`?CLI ([a-z]+)/g)].map((m) => m[1]));
  assert.ok(used.size > 5);
  for (const c of used) assert.ok(cli.includes(`case '${c}'`) || cli.includes(`argv[0] === '${c}'`), c);
});
