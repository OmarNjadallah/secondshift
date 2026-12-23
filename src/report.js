import { readable } from './build.js';
import { dayKey } from './mine.js';
import { simpleCommands, tokenize } from './shell.js';
import { AGENTS } from './sources.js';

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
export const clock = (minute) => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
export const habitText = (h) => `${h.weekdays ? 'weekdays' : 'every day'} around ${clock(h.minute)}`;
const RISK = { reads: 'only reads', changes: 'changes things', danger: 'asks first, can delete or publish' };

const SAVE_TIMES = {
  zsh: 'add this to ~/.zshrc: setopt EXTENDED_HISTORY',
  bash: "add this to ~/.bashrc: HISTTIMEFORMAT='%F %T '",
  powershell: 'add the line that this prints: secondshift start',
};

function span(ms) {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`;
}

export function summarize(events) {
  const perDay = new Map();
  const programs = new Map();
  for (const e of events) {
    perDay.set(dayKey(e.ts), (perDay.get(dayKey(e.ts)) ?? 0) + 1);
    const program = simpleCommands(tokenize(e.cmd))[0]?.[0];
    if (program) programs.set(program, (programs.get(program) ?? 0) + 1);
  }
  return {
    perDay: [...perDay].sort(([a], [b]) => (a < b ? -1 : 1)),
    top: [...programs].sort((a, b) => b[1] - a[1]).slice(0, 5),
    agents: Object.keys(AGENTS).map((a) => [a, events.filter((e) => e.source === a).length]).filter(([, n]) => n),
  };
}

const weekday = (key) => new Date(`${key}T12:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });

export function backtestText(b) {
  const [learned, rest] = b.learnCommands
    ? [plural(b.learnCommands, 'command'), 'the rest']
    : [plural(b.learnDays, 'day'), `the ${plural(b.testDays, 'day')} it had not seen`];
  return b.learned
    ? `Learned from the first ${learned}, then checked against ${rest}: ` +
      `${b.used} of ${plural(b.learned, 'automation')} fit, ${plural(b.hits, 'time')}, covering ${b.covered} of ${plural(b.commands, 'command')}.`
    : `Nothing repeated enough in the first ${learned} to check against the rest.`;
}

const often = (p) => plural(p.runs, 'time') + (p.days === null ? '' : ` on ${plural(p.days, 'day')}`);

function facts(p) {
  const list = [often(p)];
  if (p.steps.length > 1 && p.medianMs !== null) list.push(`${span(p.medianMs)} by hand`);
  if (p.habit) list.push(habitText(p.habit));
  list.push(RISK[p.risk]);
  if (p.agents.length) list.push(`done by ${p.agents.map((a) => AGENTS[a]).join(' and ')}`);
  return list.join(', ');
}

const byAgents = (agents) => agents.map(([a, n]) => `${n} by ${AGENTS[a]}`).join(' and ');

export function reportText(r, { color = false } = {}) {
  const paint = (code, s) => (color ? `\x1b[${code}m${s}\x1b[0m` : s);
  const dim = (s) => paint('2', s);
  const bold = (s) => paint('1', s);
  const amber = (s) => paint('33', s);
  const undated = r.undated.length;
  const looked = undated && r.useUndated;
  const out = ['', bold(looked && !r.events.length ? 'Your saved history' : `Your last ${plural(r.days, 'day')}`), ''];
  if (!r.events.length && !looked) {
    out.push('No commands found.');
    return `${out.join('\n')}\n`;
  }
  const { perDay, top, agents } = r.summary;
  const max = Math.max(...perDay.map(([, n]) => n));
  // A month of bars would push the useful part off the screen.
  for (const [day, n] of perDay.slice(-7)) {
    out.push(`  ${weekday(day).padEnd(12)} ${amber('\u2588'.repeat(Math.max(1, Math.round((n / max) * 28))))} ${n}`);
  }
  if (r.events.length) out.push('', `  ${plural(r.events.length, 'command')}${agents.length ? `, ${byAgents(agents)}` : ''}. Most used: ${top.map(([p]) => p).join(', ')}.`);
  if (looked) {
    out.push(`  ${plural(undated, 'command')} saved by your shell without a time, so ${undated === 1 ? 'it' : 'they'} can be from any week.`);
    // A shell that saves times today can still hold older commands from before that.
    const timed = new Set(r.events.map((e) => e.source));
    for (const [shell, how] of Object.entries(SAVE_TIMES)) {
      if (!timed.has(shell) && !timed.has('hook') && r.undated.some((e) => e.source === shell)) out.push(dim(`  To save times from now on, ${how}`));
    }
  }
  const secrets = r.withSecrets + (looked ? r.undatedSecrets : 0);
  if (secrets) out.push(dim(`  ${plural(secrets, 'command')} looked like they held a password or key and were left out.`));
  if (undated && !looked) out.push(dim(`  ${plural(undated, 'command')} had no time saved and were left out.`));

  const good = r.patterns.filter((p) => !p.problem);
  out.push('', bold(good.length ? `${plural(good.length, 'automation')} ready to build` : 'Nothing repeats enough to automate yet'), '');
  for (const p of good) {
    out.push(`  ${amber(p.name)}  ${dim(facts(p))}`);
    for (const s of p.steps) out.push(`    ${readable(s)}`);
    out.push('');
  }
  for (const p of r.patterns.filter((x) => x.problem)) out.push(dim(`  Skipped ${p.name}: ${p.problem}.`));
  if (good.length) {
    const saved = good.reduce((n, p) => n + p.saved, 0);
    out.push(`${bold(plural(saved, 'command'))} would have run for you.`);
  }
  if (r.backtest) out.push(backtestText(r.backtest));
  if (r.undatedBacktest) out.push(r.events.length ? `For the commands without a time: ${backtestText(r.undatedBacktest).replace(/^./, (c) => c.toLowerCase())}` : backtestText(r.undatedBacktest));
  return `${out.join('\n')}\n`;
}

export function reportMarkdown(r, automations) {
  const out = [`# Shift report, ${plural(r.days, 'day')}`, '',
    `${plural(r.events.length, 'command')}, ${byAgents(r.summary.agents) || 'all by you'}.`, '',
    '| Day | Commands |', '| --- | ---: |', ...r.summary.perDay.map(([d, n]) => `| ${weekday(d)} | ${n} |`), ''];
  if (r.backtest) out.push('## Does it hold up?', '', backtestText(r.backtest), '');
  out.push('## Automations', '');
  const active = automations.filter((a) => a.status !== 'dropped');
  if (!active.length) out.push('Nothing repeated enough yet.');
  for (const a of active) {
    out.push(`- **${a.name}** (${a.status}): ${often(a)}, ${RISK[a.risk]}` +
      `${a.schedule ? `, runs ${habitText(a.schedule)}` : ''}${a.lastRun ? `, last exit code ${a.lastRun.exit}` : ''}`);
  }
  return `${out.join('\n')}\n`;
}

/** A picture to share. It holds counts only, never a command, a name or a folder. */
export function cardSvg(r) {
  const good = r.patterns.filter((p) => !p.problem);
  const saved = good.reduce((n, p) => n + p.saved, 0);
  const days = r.summary.perDay.slice(-31);
  const max = Math.max(1, ...days.map(([, n]) => n));
  const slot = 1040 / Math.max(days.length, 1);
  const width = Math.min(slot - 8, 90);
  const bars = days.map(([, n], i) => {
    const h = Math.max(4, Math.round((n / max) * 150));
    return `<rect x="${(80 + i * slot).toFixed(1)}" y="${530 - h}" width="${width.toFixed(1)}" height="${h}" fill="#f2b84b"/>`;
  }).join('');
  const text = (x, y, size, fill, s, weight = 400) =>
    `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" font-weight="${weight}">${s}</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630" font-family="ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Helvetica, Arial, sans-serif">
<rect width="1200" height="630" fill="#14213a"/>
${text(80, 110, 30, '#b9c4da', `My last ${plural(r.days, 'day')} in the terminal`)}
${text(80, 220, 92, '#ffffff', plural(saved, 'command'), 700)}
${text(80, 275, 34, '#ffffff', 'a script could have run for me')}
${text(80, 322, 26, '#b9c4da', `${plural(good.length, 'automation')} found in ${plural(r.events.length, 'command')}`)}
${bars}
<rect x="80" y="530" width="1040" height="2" fill="#47587c"/>
${text(80, 585, 26, '#b9c4da', 'secondshift')}
</svg>
`;
}
