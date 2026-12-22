import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { demoHistory } from './demo.js';
import { hookLine, hookScript } from './hook.js';
import { cardSvg, habitText, reportText } from './report.js';
import { installApp, installService, removeService } from './service.js';
import { approve, drop, saveDrafts, study, tick } from './shift.js';
import { Store } from './store.js';

const HELP = `secondshift tracks how you work, finds what you repeat, and builds the automations.

  secondshift                     look at the last 7 days, right now
  secondshift --days 30           look at the last month
  secondshift demo                see it work on made-up history

  secondshift start --days 7      keep tracking and building in the background
  secondshift status              what the background job is doing
  secondshift stop                stop it

  secondshift list                every automation
  secondshift show <name>         read the script
  secondshift approve <name>      make it a command you can run
      --schedule                  also run it by itself at your usual time
      --allow-changes             needed to schedule anything that is not read-only
  secondshift run <name> [...]    run an approved automation
  secondshift drop <name>         never suggest it again

  secondshift card [file.svg]     a picture to share: counts only, no commands
  secondshift hook <zsh|bash>     print the shell hook

Everything stays in ~/.secondshift. Nothing is sent anywhere.`;

const say = (s) => process.stdout.write(`${s}\n`);

function change(store, work) {
  if (!store.lock()) throw new Error('the background job is working right now. Try again in a moment');
  try {
    // Read again: the background job may have saved since we started.
    return work(new Store(store.dir));
  } finally { store.unlock(); }
}

export async function main(argv) {
  // Everything after "run <name>" belongs to the automation, including its flags.
  const running = argv[0] === 'run';
  const { values: opt, positionals } = parseArgs({
    args: running ? [] : argv,
    allowPositionals: true,
    options: {
      days: { type: 'string', default: '7' }, schedule: { type: 'boolean' }, 'allow-changes': { type: 'boolean' },
      help: { type: 'boolean', short: 'h' }, version: { type: 'boolean', short: 'v' },
    },
  });
  const [command, name] = running ? argv : positionals;
  const home = os.homedir();
  const dataDir = path.resolve(process.env.SECONDSHIFT_HOME || path.join(home, '.secondshift'));
  const color = Boolean(process.stdout.isTTY) && !process.env.NO_COLOR;
  const days = Number(opt.days);
  if (!Number.isInteger(days) || days < 1 || days > 366) throw new Error('--days must be a whole number from 1 to 366');
  const needName = () => { if (!name) throw new Error(`which one? secondshift ${command} <name>`); return name; };

  if (opt.version) {
    say(JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version);
    return 0;
  }
  if (opt.help || command === 'help') { say(HELP); return 0; }

  switch (command) {
    case undefined: {
      const r = study({ home, dataDir, days });
      say(reportText(r, { color }));
      if (r.patterns.some((p) => !p.problem)) {
        change(new Store(dataDir), (s) => { saveDrafts(s, r.patterns); s.save(); });
        say('Read one: secondshift show <name>. Keep it: secondshift approve <name>.');
      }
      say(`Let it work in the background: secondshift start --days ${days}`);
      return 0;
    }

    case 'demo': {
      const fake = fs.mkdtempSync(path.join(os.tmpdir(), 'secondshift-demo-'));
      try {
        fs.writeFileSync(path.join(fake, '.zsh_history'), demoHistory());
        const r = study({ home: fake, dataDir: path.join(fake, 'data'), days: 14, exists: () => true });
        say('Made-up history, so you can see what it does. Yours: run secondshift');
        say(reportText(r, { color }));
        if (name) { fs.writeFileSync(name, cardSvg(r)); say(`Saved ${name}`); }
      } finally { fs.rmSync(fake, { recursive: true, force: true }); }
      return 0;
    }

    case 'start': {
      const entry = installApp(dataDir);
      change(new Store(dataDir), (s) => {
        s.state.period = { start: Date.now(), days };
        s.state.path = process.env.PATH;
        s.state.lastMined = 0;
        s.save();
      });
      const how = installService({ home, dataDir, entry });
      tick(new Store(dataDir), { home });
      const shell = path.basename(process.env.SHELL ?? '');
      say(how
        ? `Tracking for ${days} days. The background job runs every 5 minutes (${how}).`
        : `Tracking for ${days} days, but this machine has no cron or launchd. Have your scheduler run this every 5 minutes:\n  ${process.execPath} ${entry} tick`);
      if (['zsh', 'bash'].includes(shell)) {
        say(`\nFor better results, add this line to ~/.${shell}rc. It saves the time, folder and result of each command:\n  ${hookLine(shell, process.execPath, entry)}`);
      }
      say('\nCheck on it: secondshift status');
      return 0;
    }

    case 'stop':
      removeService({ home });
      change(new Store(dataDir), (s) => { s.state.period = null; s.save(); });
      say('Stopped. Your automations are still in ~/.secondshift. If you added the hook line to your shell, remove it to stop saving commands.');
      return 0;

    case 'tick': {
      const r = tick(new Store(dataDir), { home });
      if (r.ran.length || r.added.length) say(`ran: ${r.ran.join(', ') || 'none'}; new drafts: ${r.added.join(', ') || 'none'}`);
      return 0;
    }

    case 'status':
    case 'list': {
      const store = new Store(dataDir);
      const { period, lastMined } = store.state;
      if (command === 'status') {
        if (!period) say('Not tracking. Begin with: secondshift start --days 7');
        else {
          const day = Math.min(period.days, Math.floor((Date.now() - period.start) / 86_400_000) + 1);
          say(`Day ${day} of ${period.days}. Last looked: ${lastMined ? new Date(lastMined).toLocaleString() : 'not yet'}.`);
          if (period.lastReport) say(`Last report: ${period.lastReport}`);
        }
      }
      const shown = store.list().filter((a) => a.status !== 'dropped');
      if (!shown.length) say('No automations yet.');
      for (const a of shown) {
        const extra = [`${a.steps} steps`, `seen ${a.runs} times`];
        if (a.schedule) extra.push(`runs ${habitText(a.schedule)}`);
        else if (a.habit) extra.push(`usually ${habitText(a.habit)}`);
        if (a.lastRun) extra.push(`last run ${new Date(a.lastRun.ts).toLocaleString()}, exit code ${a.lastRun.exit}`);
        say(`  ${a.status.padEnd(9)} ${a.name}  (${extra.join(', ')})`);
      }
      return 0;
    }

    case 'show': {
      const store = new Store(dataDir);
      const a = store.find(needName());
      if (a.status === 'dropped') throw new Error(`"${name}" was dropped`);
      say(fs.readFileSync(store.path(a.status === 'draft' ? 'drafts' : 'bin', name), 'utf8'));
      return 0;
    }

    case 'approve': {
      const a = change(new Store(dataDir), (s) =>
        approve(s, needName(), { schedule: opt.schedule, allowChanges: opt['allow-changes'] }));
      say(`Approved. Run it with: secondshift run ${a.usage}`);
      if (a.schedule) say(`It will also run by itself, ${habitText(a.schedule)}, while secondshift start is on.`);
      return 0;
    }

    case 'drop':
      change(new Store(dataDir), (s) => drop(s, needName()));
      say(`Dropped ${name}.`);
      return 0;

    case 'run': {
      const store = new Store(dataDir);
      const a = store.find(needName());
      if (a.status !== 'approved') throw new Error(`approve it first: secondshift approve ${name}`);
      const r = spawnSync('bash', [store.path('bin', name), ...argv.slice(2)], { stdio: 'inherit' });
      return r.status ?? 1;
    }

    case 'card': {
      const file = path.resolve(name ?? 'secondshift.svg');
      fs.writeFileSync(file, cardSvg(study({ home, dataDir, days })));
      say(`Saved ${file}. It shows counts only, never a command.`);
      return 0;
    }

    case 'hook':
      process.stdout.write(hookScript(name, dataDir));
      return 0;

    default:
      throw new Error(`unknown command "${command}". See: secondshift --help`);
  }
}
