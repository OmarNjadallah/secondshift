// Readers for what is already on the machine. Every reader returns
// { ts, cmd, cwd, exit, session, source }, with ts in milliseconds.

import fs from 'node:fs';
import path from 'node:path';
import { hasSecret } from './shell.js';

const event = (source, ts, cmd, extra = {}) =>
  ({ source, ts, cmd: cmd.trim(), cwd: null, exit: null, session: null, ...extra });

/** zsh escapes some bytes as 0x83 followed by the byte XOR 32. */
function unmetafy(buffer) {
  const out = Buffer.alloc(buffer.length);
  let n = 0;
  for (let i = 0; i < buffer.length; i++) {
    out[n++] = buffer[i] === 0x83 && i + 1 < buffer.length ? buffer[++i] ^ 32 : buffer[i];
  }
  return out.subarray(0, n).toString('utf8');
}

export function parseZsh(buffer) {
  const text = unmetafy(Buffer.from(buffer)).replace(/\\\n/g, '\u0000');
  return text.split('\n').filter(Boolean).map((line) => {
    const m = /^: (\d+):\d+;(.*)$/s.exec(line);
    const cmd = (m ? m[2] : line).replace(/\u0000/g, '\n');
    return event('zsh', m ? Number(m[1]) * 1000 : null, cmd);
  });
}

export function parseBash(text) {
  const out = [];
  let ts = null;
  for (const line of text.split('\n')) {
    if (/^#\d{9,}$/.test(line)) { ts = Number(line.slice(1)) * 1000; continue; }
    if (!line.trim()) continue;
    out.push(event('bash', ts, line));
    ts = null;
  }
  return out;
}

export function parseFish(text) {
  const out = [];
  for (const block of text.split(/^- cmd: /m).slice(1)) {
    const [cmd] = block.split('\n');
    const when = /^\s+when: (\d+)/m.exec(block);
    const plain = cmd.replace(/\\(n|\\)/g, (_, c) => (c === 'n' ? '\n' : '\\'));
    out.push(event('fish', when ? Number(when[1]) * 1000 : null, plain));
  }
  return out;
}

/** What PowerShell remembers. It saves no times, so these are only counted, to say that the hook is missing. */
export function parsePowerShell(text) {
  return text.replace(/^\ufeff/, '').replace(/`\r?\n/g, '\u0000').split(/\r?\n/).filter((l) => l.trim())
    .map((line) => event('powershell', null, line.replace(/\u0000/g, '\n')));
}

/** Shell commands Claude Code ran, from its session transcripts. */
export function parseClaude(text) {
  const out = [];
  for (const line of text.split('\n')) {
    if (!line.includes('"tool_use"')) continue;
    let row;
    try { row = JSON.parse(line); } catch { continue; }
    if (row.type !== 'assistant' || !Array.isArray(row.message?.content)) continue;
    for (const block of row.message.content) {
      if (block.type !== 'tool_use' || block.name !== 'Bash' || typeof block.input?.command !== 'string') continue;
      const ts = Date.parse(row.timestamp);
      out.push(event('claude', Number.isNaN(ts) ? null : ts, block.input.command,
        { cwd: row.cwd ?? null, session: row.sessionId ?? null }));
    }
  }
  return out;
}

/** Our own shell hook: fields split by 0x1f, records by 0x1e. */
export function parseHook(text) {
  return text.split('\x1e').map((r) => r.replace(/^\n/, '')).filter(Boolean).flatMap((record) => {
    const [ts, exit, session, cwd, ...cmd] = record.split('\x1f');
    if (!cmd.length || !Number(ts)) return [];
    // PowerShell marks its session, because its commands do not always work in bash.
    return [event(session.startsWith('ps-') ? 'powershell' : 'hook', Number(ts) * 1000, cmd.join('\x1f'), { cwd, session, exit: Number(exit) })];
  });
}

function walk(dir, since) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; }
  return entries.flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return walk(full, since);
    return e.name.endsWith('.jsonl') && fs.statSync(full).mtimeMs >= since ? [full] : [];
  });
}

/** Read everything from the last `days` days. Commands holding secrets are dropped here, before any other code sees them. */
export function collect({ home, dataDir, since, until = Date.now() }) {
  const read = (file, parse, encoding) => {
    try { return parse(fs.readFileSync(file, encoding)); } catch (e) {
      if (e.code === 'ENOENT' || e.code === 'EACCES' || e.code === 'EPERM') return [];
      throw e;
    }
  };
  const hook = read(path.join(dataDir, 'commands.log'), parseHook, 'utf8');
  const history = [
    ...read(path.join(home, '.zsh_history'), parseZsh),
    ...read(path.join(home, '.bash_history'), parseBash, 'utf8'),
    ...read(path.join(home, '.local/share/fish/fish_history'), parseFish, 'utf8'),
    ...read(path.join(home, 'AppData/Roaming/Microsoft/Windows/PowerShell/PSReadLine/ConsoleHost_history.txt'), parsePowerShell, 'utf8'),
  ];
  const claude = walk(path.join(home, '.claude/projects'), since).flatMap((f) => read(f, parseClaude, 'utf8'));

  // With the hook on, the shell also saves the same command. Keep the hook's copy, which knows the folder.
  const seen = new Map();
  for (const e of hook) seen.set(e.cmd, [...(seen.get(e.cmd) ?? []), e.ts]);
  const unique = history.filter((e) => !(seen.get(e.cmd) ?? []).some((ts) => Math.abs(ts - e.ts) <= 5000));

  const all = [...hook, ...unique, ...claude].filter((e) => e.cmd);
  const undated = all.filter((e) => e.ts === null).length;
  const inRange = all.filter((e) => e.ts !== null && e.ts >= since && e.ts <= until);
  const events = inRange.filter((e) => !hasSecret(e.cmd)).sort((a, b) => a.ts - b.ts);
  return { events, undated, withSecrets: inRange.length - events.length };
}
