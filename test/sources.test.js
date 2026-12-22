import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { collect, parseBash, parseClaude, parseFish, parseHook, parseZsh } from '../src/sources.js';

test('zsh: dates, multi-line commands and escaped bytes', () => {
  const raw = Buffer.concat([Buffer.from(': 1700000000:3;echo a \\\nb\nplain\n: 1700000005:0;echo '), Buffer.from([0xc3, 0x83, 0x83 ^ 32, 0x0a])]);
  const got = parseZsh(raw);
  assert.equal(got[0].cmd, 'echo a \nb');
  assert.equal(got[0].ts, 1700000000000);
  assert.equal(got[1].ts, null);
  assert.equal(got[2].cmd, 'echo \u00c3');
});

test('bash and fish', () => {
  assert.deepEqual(parseBash('#1700000000\ngit pull\nls\n').map((e) => [e.ts, e.cmd]), [[1700000000000, 'git pull'], [null, 'ls']]);
  const [f] = parseFish('- cmd: echo a\\\\b\n  when: 1700000000\n  paths:\n    - x\n');
  assert.deepEqual([f.ts, f.cmd], [1700000000000, 'echo a\\b']);
});

test('claude: only shell commands, and broken lines are skipped', () => {
  const row = (name, input) => JSON.stringify({ type: 'assistant', timestamp: '2026-01-05T10:00:00Z', cwd: '/w', sessionId: 's',
    message: { content: [{ type: 'tool_use', name, input }] } });
  const got = parseClaude([row('Bash', { command: 'npm test' }), row('Read', { file_path: 'x' }), '{"tool_use" broken'].join('\n'));
  assert.equal(got.length, 1);
  assert.equal(got[0].cwd, '/w');
});

test('hook records keep folder and exit code', () => {
  const [e] = parseHook('1700000000\x1f1\x1f42\x1f/w\x1fnpm test\x1e\n');
  assert.deepEqual([e.exit, e.session, e.cwd, e.cmd], [1, '42', '/w', 'npm test']);
});

test('collect drops secrets, removes hook duplicates and counts undated commands', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ss-'));
  const s = 1700000000;
  fs.writeFileSync(path.join(home, '.zsh_history'), `: ${s}:0;npm test\n: ${s + 9}:0;export TOKEN=abcd1234\n: ${s + 20}:0;git pull\nundated\n`);
  fs.writeFileSync(path.join(home, 'commands.log'), `${s + 1}\x1f0\x1f1\x1f/w\x1fnpm test\x1e\n`);
  const r = collect({ home, dataDir: home, since: 0, until: (s + 100) * 1000 });
  assert.deepEqual(r.events.map((e) => [e.source, e.cmd]), [['hook', 'npm test'], ['zsh', 'git pull']]);
  assert.equal(r.withSecrets, 1);
  assert.equal(r.undated, 1);
});
