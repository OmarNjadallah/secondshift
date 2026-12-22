// Readers for what is already on the machine. Every reader returns
// { ts, cmd, cwd, exit, session, source }, with ts in milliseconds.

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { hasSecret } from './shell.js';

/** Coding agents whose commands are read. Their events carry the key as `source`. */
export const AGENTS = { claude: 'Claude Code', codex: 'Codex' };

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

const json = (text) => { try { return JSON.parse(text); } catch { return null; } };

/** Codex has called its shell tool several things, with the command as text or as a list of words. */
function codexCommand(p) {
  let args = null;
  if (p.type === 'local_shell_call') args = p.action;
  else if (p.type === 'function_call' && !p.namespace && ['exec_command', 'shell_command', 'shell', 'container.exec'].includes(p.name)) args = json(p.arguments);
  const said = args?.cmd ?? args?.command;
  const folder = args?.workdir ?? args?.working_directory ?? null;
  if (typeof said === 'string') return { cmd: said, folder };
  // As a list it is nearly always ["bash", "-lc", "the command"]. Other lists have lost their quotes, so they are left out.
  if (Array.isArray(said) && said.length === 3 && /(^|\/)(ba|z)?sh$/.test(said[0]) && /^-l?c$/.test(said[1])) return { cmd: String(said[2]), folder };
  return null;
}

/** Shell commands Codex ran, from its session files. `call` tells copies apart, because a forked session repeats its parent. */
export function parseCodex(text) {
  const out = new Map();
  let cwd = null;
  let session = null;
  for (const line of text.split('\n')) {
    if (!/"(session_meta|turn_context|function_call|function_call_output|local_shell_call)"/.test(line)) continue;
    const row = json(line);
    const p = row?.payload;
    if (!p) continue;
    if (row.type === 'session_meta') session ??= p.id ?? null;
    if (row.type === 'session_meta' || row.type === 'turn_context') cwd = p.cwd ?? cwd;
    if (row.type !== 'response_item') continue;
    if (p.type === 'function_call_output' && out.has(p.call_id)) {
      const said = Array.isArray(p.output) ? p.output.map((o) => o.text ?? '').join('\n') : String(p.output ?? '');
      // Only the lines Codex itself writes above the output, or a command could print its own.
      const code = /^(?:Exit code:|Process exited with code) (-?\d+)$/m.exec(said.split(/^Output:$/m)[0]);
      if (code) out.get(p.call_id).exit = Number(code[1]);
      continue;
    }
    const ran = codexCommand(p);
    if (!ran) continue;
    const ts = Date.parse(row.timestamp);
    const call = p.call_id ?? p.id ?? `${session}:${out.size}`;
    const folder = ran.folder ? path.resolve(cwd ?? '/', ran.folder) : cwd;
    out.set(call, event('codex', Number.isNaN(ts) ? null : ts, ran.cmd, { cwd: folder, session, call }));
  }
  return [...out.values()];
}

/** Codex compresses old sessions. Node can open those from version 22.15 on, and skips them before that. */
function codexText(buffer, file) {
  if (!file.endsWith('.zst')) return buffer.toString('utf8');
  try { return zlib.zstdDecompressSync(buffer).toString('utf8'); } catch { return ''; }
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

function walk(dir, since, name = /\.jsonl$/) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; }
  return entries.flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return walk(full, since, name);
    return name.test(e.name) && fs.statSync(full).mtimeMs >= since ? [full] : [];
  });
}

// Old habits stop mattering, and without times there is no other way to tell which are old.
const MOST_UNDATED = 2000;

/** With the hook on, the shell saves the same command again, without a time. Take away one copy for each. */
function withoutHooked(undated, hook) {
  const left = new Map();
  for (const e of hook) left.set(e.cmd, (left.get(e.cmd) ?? 0) + 1);
  return undated.reverse().filter((e) => {
    const n = left.get(e.cmd) ?? 0;
    if (n) left.set(e.cmd, n - 1);
    return !n;
  }).reverse();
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
  const codex = new Map();
  for (const folder of ['sessions', 'archived_sessions']) {
    for (const f of walk(path.join(home, '.codex', folder), since, /^rollout-.*\.jsonl(\.zst)?$/)) {
      for (const e of read(f, (b) => parseCodex(codexText(b, f)))) {
        const known = codex.get(e.call);
        if (!known || (e.ts ?? Infinity) < (known.ts ?? Infinity)) codex.set(e.call, e);
      }
    }
  }

  // With the hook on, the shell also saves the same command. Keep the hook's copy, which knows the folder.
  const seen = new Map();
  for (const e of hook) seen.set(e.cmd, [...(seen.get(e.cmd) ?? []), e.ts]);
  const unique = history.filter((e) => !(seen.get(e.cmd) ?? []).some((ts) => Math.abs(ts - e.ts) <= 5000));

  const all = [...hook, ...unique, ...claude, ...codex.values()].filter((e) => e.cmd);
  const loose = withoutHooked(all.filter((e) => e.ts === null), hook);
  const recent = [...new Set(loose.map((e) => e.source))].flatMap((s) => loose.filter((e) => e.source === s).slice(-MOST_UNDATED));
  const undated = recent.filter((e) => !hasSecret(e.cmd)).map((e, order) => ({ ...e, order }));
  const inRange = all.filter((e) => e.ts !== null && e.ts >= since && e.ts <= until);
  const events = inRange.filter((e) => !hasSecret(e.cmd)).sort((a, b) => a.ts - b.ts);
  return {
    events, undated, withSecrets: inRange.length - events.length, undatedSecrets: recent.length - undated.length,
  };
}
