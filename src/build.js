// Turns a pattern into a bash script, and checks it before anyone is offered it.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { riskOf, simpleCommands, tokenize, worstRisk } from './shell.js';

const BUILTINS = new Set(['cd', 'echo', 'export', 'test', '[', '[[', 'set', 'unset', 'source', '.', 'eval',
  'printf', 'read', 'true', 'false', 'wait', 'pushd', 'popd', 'type', 'command', 'time', 'umask', 'exec', '(', '{', '!']);

export function onPath(program, searchPath = process.env.PATH ?? '') {
  if (BUILTINS.has(program) || program.includes('/') || program.startsWith('$')) return true;
  return searchPath.split(path.delimiter).some((dir) => {
    try { fs.accessSync(path.join(dir, program), fs.constants.X_OK); return true; } catch { return false; }
  });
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
  else if (spawnSync('bash', ['-n'], { input: script }).status !== 0) problem = 'it is not valid bash';
  return { script, usage, risk: worstRisk(risks), problem };
}
