// Turns a pattern into a bash script, and checks it before anyone is offered it.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { riskOf, simpleCommands, tokenize, worstRisk } from './shell.js';

const BUILTINS = new Set(['cd', 'echo', 'export', 'test', '[', '[[', 'set', 'unset', 'source', '.', 'eval',
  'printf', 'read', 'true', 'false', 'wait', 'pushd', 'popd', 'type', 'command', 'time', 'umask', 'exec', '(', '{', '!']);

const WINDOWS = process.platform === 'win32';

/**
 * The bash that runs automations. On Windows that is the one inside Git for Windows. Never the "bash"
 * Windows itself has, because that one opens Linux, with other files and programs. Null if there is none.
 */
export function findBash({ windows = WINDOWS, env = process.env, exists = fs.existsSync } = {}) {
  if (!windows) return 'bash';
  const { join } = path.win32;
  const roots = (env.PATH ?? env.Path ?? '').split(';').filter((d) => /\\git\\(cmd|bin|mingw64\\bin)\\?$/i.test(d))
    .map((d) => d.replace(/\\(cmd|bin|mingw64\\bin)\\?$/i, ''));
  if (env.ProgramFiles) roots.push(join(env.ProgramFiles, 'Git'));
  if (env.LOCALAPPDATA) roots.push(join(env.LOCALAPPDATA, 'Programs', 'Git'));
  return roots.map((r) => join(r, 'bin', 'bash.exe')).find((f) => exists(f)) ?? null;
}

const NO_BASH = 'it needs Git for Windows, from https://git-scm.com';

/** Run bash, or say what is missing. */
export function bash(args, options = {}) {
  const program = findBash();
  if (!program) return { status: null, error: new Error(NO_BASH) };
  return spawnSync(program, args, { windowsHide: true, ...options });
}

export function onPath(program, searchPath = process.env.PATH ?? '') {
  if (BUILTINS.has(program) || program.includes('/') || program.startsWith('$')) return true;
  const folders = searchPath.split(path.delimiter);
  let endings = [''];
  if (WINDOWS) {
    endings = ['', ...(process.env.PATHEXT ?? '.EXE;.CMD;.BAT').split(';')];
    // Git for Windows brings ls, cat and the rest, and its bash can find them there.
    const found = findBash();
    if (found) folders.push(path.join(found, '../../usr/bin'));
  }
  return folders.some((dir) => endings.some((end) => {
    try { fs.accessSync(path.join(dir, program + end), fs.constants.X_OK); return true; } catch { return false; }
  }));
}

const quote = (s) => `'${s.replace(/'/g, `'\\''`)}'`;
const render = (step, input) => step.map((p) => (p.text !== undefined ? p.text : input(p.input))).join(' ');

/** How a person reads the step: inputs shown as <1>, <2>. */
export const readable = (step) => render(step, (i) => `<${i + 1}>`);

export function build(pattern, { exists = onPath } = {}) {
  const lines = pattern.steps.map((step) => render(step, (i) => `"$${i + 1}"`));
  const risks = lines.map(riskOf);
  const usage = [pattern.name, ...pattern.inputs.map((i) => i.example)].join(' ');
  const out = [
    '#!/usr/bin/env bash',
    '# Built by secondshift from commands you repeated. Read it before you approve it.',
    'set -e',
    '',
  ];
  if (pattern.inputs.length) {
    out.push(`if [ "$#" -ne ${pattern.inputs.length} ]; then`);
    out.push(`  printf 'usage: %s\\n' ${quote(usage)} >&2`, '  exit 2', 'fi', '');
  }
  if (pattern.cwd) out.push(`cd -- ${quote(pattern.cwd)}`, '');
  lines.forEach((line, i) => {
    out.push(`printf '\\n> %s\\n' ${quote(readable(pattern.steps[i]))}`);
    if (risks[i] === 'danger') {
      out.push(`read -r -p 'This step can delete or publish things. Run it? [y/N] ' reply </dev/tty`);
      out.push('[ "$reply" = y ] || { echo "Stopped."; exit 1; }');
    }
    out.push(line);
  });
  const script = `${out.join('\n')}\n`;

  const programs = lines.flatMap((l) => simpleCommands(tokenize(l)).map((w) => w[0]));
  const missing = [...new Set(programs.filter((p) => !exists(p)))];
  let problem = null;
  if (missing.length) problem = `${missing.join(', ')} is not a program on this machine, so it is probably a shell alias`;
  else {
    const check = bash(['-n'], { input: script });
    if (check.status !== 0) problem = check.error?.message ?? 'it is not valid bash';
  }
  return { script, usage, risk: worstRisk(risks), problem };
}
