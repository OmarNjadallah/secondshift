import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import zlib from 'node:zlib';
import { collect, parseBash, parseClaude, parseCodex, parseFish, parseHook, parseZsh } from '../src/sources.js';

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

const codexCall = (id, name, args, more = {}) => ({ timestamp: '2026-01-05T10:00:01.000Z', type: 'response_item',
  payload: { type: 'function_call', name, arguments: JSON.stringify(args), call_id: id, ...more } });
const codexDone = (id, output) => ({ timestamp: '2026-01-05T10:00:02.000Z', type: 'response_item', payload: { type: 'function_call_output', call_id: id, output } });
const codexStart = { timestamp: '2026-01-05T10:00:00.000Z', type: 'session_meta', payload: { id: 's1', cwd: '/w' } };
const lines = (...rows) => rows.map((r) => (typeof r === 'string' ? r : JSON.stringify(r))).join('\n');

test('codex: each name of its shell tool, with folder and exit code', () => {
  const got = parseCodex(lines(codexStart,
    codexCall('a', 'exec_command', { cmd: 'npm test', workdir: 'web' }),
    codexDone('a', 'Wall time: 1.0000 seconds\nProcess exited with code 1\nOutput:\nProcess exited with code 0'),
    codexCall('b', 'shell', { command: ['bash', '-lc', 'git status'] }),
    codexDone('b', [{ type: 'input_text', text: 'Exit code: 0\nWall time: 1 seconds\nOutput:\nclean' }]),
    { timestamp: '2026-01-05T10:00:03Z', type: 'turn_context', payload: { cwd: '/other' } },
    { timestamp: '2026-01-05T10:00:04Z', type: 'response_item', payload: { type: 'local_shell_call', call_id: 'c', action: { type: 'exec', command: ['bash', '-lc', 'ls'] } } },
    codexCall('d', 'shell', { command: ['grep', 'two words', 'x'] }),
    codexCall('e', 'exec_command', { cmd: 'other tool' }, { namespace: 'mcp__x' }),
    codexCall('f', 'update_plan', { plan: [] }),
    '{"function_call" broken'));
  assert.deepEqual(got.map((e) => [e.cmd, e.cwd && e.cwd.replace(/^[A-Z]:/, '').replaceAll('\\', '/'), e.exit]), [['npm test', '/w/web', 1], ['git status', '/w', 0], ['ls', '/other', null]]);
});

test('codex: a forked session does not count twice, and compressed ones are read', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ss-'));
  const day = path.join(home, '.codex/sessions/2026/01/05');
  fs.mkdirSync(day, { recursive: true });
  const first = codexCall('a', 'exec_command', { cmd: 'npm test' });
  fs.writeFileSync(path.join(day, 'rollout-2.jsonl'), lines(codexStart, { ...first, timestamp: '2026-01-05T12:00:00Z' }));
  fs.writeFileSync(path.join(day, 'rollout-3.jsonl'), lines(codexStart, first));
  if (zlib.zstdCompressSync) fs.writeFileSync(path.join(day, 'rollout-1.jsonl.zst'), zlib.zstdCompressSync(Buffer.from(lines(codexStart, codexCall('z', 'exec_command', { cmd: 'git pull' })))));
  const { events } = collect({ home, dataDir: home, since: 0 });
  assert.deepEqual(events.map((e) => e.cmd).sort(), zlib.zstdCompressSync ? ['git pull', 'npm test'] : ['npm test']);
  assert.equal(events.find((e) => e.cmd === 'npm test').ts, Date.parse('2026-01-05T10:00:01Z'));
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
  assert.deepEqual(r.undated.map((e) => e.cmd), ['undated']);
});

test('undated commands keep their order, without secrets and without what the hook already saved', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ss-'));
  fs.writeFileSync(path.join(home, '.bash_history'), 'npm test\ngit pull\nexport DB_PASS=abc\nnpm test\n');
  fs.writeFileSync(path.join(home, 'commands.log'), '1700000000\x1f0\x1f1\x1f/w\x1fnpm test\x1e\n');
  const r = collect({ home, dataDir: home, since: 0 });
  assert.deepEqual(r.undated.map((e) => [e.cmd, e.order]), [['npm test', 0], ['git pull', 1]]);
  assert.equal(r.undatedSecrets, 1);
});

test('only the newest undated commands are read', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ss-'));
  fs.writeFileSync(path.join(home, '.zsh_history'), Array.from({ length: 2500 }, (_, i) => `run ${i}\n`).join(''));
  const { undated } = collect({ home, dataDir: home, since: 0 });
  assert.deepEqual([undated.length, undated[0].cmd, undated.at(-1).cmd], [2000, 'run 500', 'run 2499']);
});
