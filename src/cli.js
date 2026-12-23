import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { readHealth, watch } from './device/watch.js';
import { deviceReport, readConfig } from './device/index.js';
import { range, roughly, time } from './device/page.js';
import { bash } from './build.js';
import { demoFlow, demoHistory, demoItems, demoSpans } from './demo.js';
import { forget, prune, readSpans, writeSpan } from './device/activity.js';
import { flow, flowText, readFlow } from './flow.js';
import { handoff } from './handoff.js';
import { chainText, handwork, stepName } from './device/steps.js';
import { appName, dropTrace, readItems, readTrace, saveTrace, trace, traceText } from './trace.js';
import { hookLine, hookScript } from './hook.js';
import { cardSvg, habitText, reportText } from './report.js';
import { installApp, installService, removeService } from './service.js';
import { approve, drop, saveDrafts, study, tick } from './shift.js';
import { Store } from './store.js';

const HELP = `secondshift tracks how you work, shows what AI could do for you, and builds automations.

  secondshift report              where your time went, and what AI could save you
      --days 30                   look at the last month instead of 7 days
      --rate 40                   what an hour of your time is worth, in dollars
  secondshift                     the terminal only: routines you repeat
  secondshift demo                see it work on made-up data

  secondshift flow [owner/repo]   how a pull request moves through your team, and where it waits
      --last 30                   how many merged pull requests to look at
      --demo                      a made-up team

  secondshift handwork            steps you repeat by hand, in any app or website
      --demo                      a made-up person
  secondshift connect <app>       let your AI agent bring items from an app, such as slack or linear
  secondshift disconnect <app>    take that back
  secondshift trace < items.json  find work you carry between connected apps (your agent runs this)

  secondshift handoff             pass work to a teammate's agent, with both of you approving it

  secondshift start --days 7      keep tracking and building in the background
      --steps                     also note steps, such as "new invoice", and that you copied (off by default)
      --no-steps                  turn that off again
      --terminal-only             do not track apps, windows and websites
  secondshift status              what the background job is doing
  secondshift stop                stop it
  secondshift forget              delete everything it recorded about you

  secondshift list                every automation
  secondshift show <name>         read the script
  secondshift approve <name>      make it a command you can run
      --schedule                  also run it by itself at your usual time
      --allow-changes             needed to schedule anything that is not read-only
  secondshift run <name> [...]    run an approved automation
  secondshift drop <name>         never suggest it again

  secondshift card [file.svg]     a picture to share: counts only, no commands
  secondshift hook <zsh|bash|powershell>  print the shell hook

Leave something out: add "exclude": ["app or site"] to ~/.secondshift/config.json, then start again.
Everything stays in ~/.secondshift, and nothing you did is sent anywhere.
Only "flow" goes online: it reads the repository through your own gh command, and saves nothing.`;

const KEEP_DAYS = 180;
const say = (s) => process.stdout.write(`${s}\n`);

const reportFile = (dataDir) => path.join(dataDir, 'reports', 'latest.html');

function makeReport({ home, dataDir, days, now }) {
  const r = deviceReport({ home, dataDir, days, now });
  new Store(dataDir).write('reports/latest.html', r.html);
  return r;
}

function setConfig(dataDir, patch) {
  const file = path.join(dataDir, 'config.json');
  const saved = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  new Store(dataDir).write('config.json', `${JSON.stringify({ ...saved, ...patch }, null, 2)}\n`);
}

function handText(list) {
  if (!list.length) return 'No chain of steps repeated four times or more, on two days or more.';
  const lines = list.flatMap((h) => [`  ${chainText(h)}`,
    `    ${h.runs} times on ${h.days} days, about ${time(h.secs / 3600)} each${h.copied ? `. You copied something in ${h.copied} of them${h.copiedAt === null ? '' : `, mostly in ${stepName(h.steps[h.copiedAt])}`}` : ''}`]);
  return ['Steps you repeat by hand', ...lines].join('\n');
}

function change(store, work) {
  if (!store.lock()) throw new Error('the background job is working right now. Try again in a moment');
  try {
    // Read again: the background job may have saved since we started.
    return work(new Store(store.dir));
  } finally { store.unlock(); }
}

export async function main(argv) {
  if (argv[0] === 'handoff') {
    return handoff(argv.slice(1), { say, dataDir: path.resolve(process.env.SECONDSHIFT_HOME || path.join(os.homedir(), '.secondshift')) });
  }
  // Everything after "run <name>" belongs to the automation, including its flags.
  const running = argv[0] === 'run';
  const { values: opt, positionals } = parseArgs({
    args: running ? [] : argv,
    allowPositionals: true,
    options: {
      days: { type: 'string', default: '7' }, schedule: { type: 'boolean' }, 'allow-changes': { type: 'boolean' },
      'terminal-only': { type: 'boolean' }, steps: { type: 'boolean' }, 'no-steps': { type: 'boolean' }, rate: { type: 'string' }, last: { type: 'string', default: '30' }, demo: { type: 'boolean' }, 'no-open': { type: 'boolean' },
      'data-dir': { type: 'string' }, help: { type: 'boolean', short: 'h' }, version: { type: 'boolean', short: 'v' },
    },
  });
  const [command, name] = running ? argv : positionals;
  const home = os.homedir();
  const dataDir = path.resolve(opt['data-dir'] || process.env.SECONDSHIFT_HOME || path.join(home, '.secondshift'));
  const color = Boolean(process.stdout.isTTY) && !process.env.NO_COLOR;
  const days = Number(opt.days);
  if (!Number.isInteger(days) || days < 1 || days > 366) throw new Error('--days must be a whole number from 1 to 366');
  const needName = () => { if (!name) throw new Error(`which one? secondshift ${command} <name>`); return name; };

  if (opt.version) {
    say(JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version);
    return 0;
  }
  if (opt.help || command === 'help') { say(HELP); return 0; }

  // On every command, not only in the background job, so it also happens after `stop`.
  // 180 days is long enough to compare a 90-day target with the days before it.
  prune(dataDir, KEEP_DAYS, Date.now());

  switch (command) {
    case undefined: {
      const r = study({ home, dataDir, days, useUndated: true });
      say(reportText(r, { color }));
      if (r.patterns.some((p) => !p.problem)) {
        change(new Store(dataDir), (s) => { saveDrafts(s, r.patterns); s.save(); });
        say('Read one: secondshift show <name>. Keep it: secondshift approve <name>.');
      }
      say(`Let it work in the background: secondshift start --days ${days}`);
      return 0;
    }

    case 'report': {
      if (opt.rate !== undefined) {
        const rate = Number(opt.rate);
        if (!(rate > 0)) throw new Error('--rate must be a number above 0');
        setConfig(dataDir, { rate });
      }
      const { advice, result } = makeReport({ home, dataDir, days });
      change(new Store(dataDir), (s) => { saveDrafts(s, result.patterns); s.save(); });
      say(advice.hours ? `Tracked ${time(advice.hours)}. AI could save you ${range(advice.saves, roughly)}.` : 'Nothing tracked yet. Begin with: secondshift start');
      say(`Report: ${reportFile(dataDir)}`);
      if (!opt['no-open']) {
        if (process.platform === 'darwin') spawnSync('open', [reportFile(dataDir)]);
        if (process.platform === 'win32') spawnSync('explorer.exe', [reportFile(dataDir)]);
      }
      return 0;
    }

    case 'watch': {
      const { exclude, windowTitles, steps } = readConfig(dataDir);
      await watch({ dataDir, exclude, windowTitles, steps });
      return 0;
    }

    case 'demo': {
      const fake = fs.mkdtempSync(path.join(os.tmpdir(), 'secondshift-demo-'));
      try {
        fs.writeFileSync(path.join(fake, '.zsh_history'), demoHistory());
        const r = study({ home: fake, dataDir: path.join(fake, 'data'), days: 14, exists: () => true });
        say('Made-up history, so you can see what it does. Yours: run secondshift');
        say(reportText(r, { color }));
        if (name?.endsWith('.html')) {
          const data = path.join(fake, 'data');
          fs.rmSync(path.join(fake, '.zsh_history'));
          for (const s of demoSpans()) writeSpan(data, s);
          fs.writeFileSync(path.join(data, 'config.json'), '{"rate":40}');
          fs.writeFileSync(name, deviceReport({ home: fake, dataDir: data, days: 14, exists: () => true, sampleData: true }).html);
          say(`Saved ${name}`);
        } else if (name) { fs.writeFileSync(name, cardSvg(r)); say(`Saved ${name}`); }
        else say('The full report, as a page: secondshift demo report.html');
      } finally { fs.rmSync(fake, { recursive: true, force: true }); }
      return 0;
    }

    case 'flow': {
      const last = Number(opt.last);
      if (!Number.isInteger(last) || last < 1 || last > 200) throw new Error('--last must be a whole number from 1 to 200');
      if (opt.demo) say('Made-up team, so you can see what it does. Yours: run secondshift flow inside a repository');
      say(flowText(flow(opt.demo ? demoFlow() : await readFlow({ repo: name, last })), { color }));
      return 0;
    }

    case 'handwork': {
      if (opt.demo) {
        say('Made-up person, so you can see what it does.');
        say(handText(handwork(demoSpans())));
        say(`\n${traceText(trace(readItems(JSON.stringify(demoItems()), ['slack', 'linear', 'gmail', 'sheets'])))}`);
        return 0;
      }
      const now = Date.now();
      const spans = readSpans(dataDir, now - days * 86_400_000, now);
      say(spans.some((s) => 'step' in s) ? handText(handwork(spans)) : 'No steps recorded yet. If you want them: secondshift start --steps');
      const kept = readTrace(dataDir);
      if (kept) say('\nWork you carry between connected apps is in the report: secondshift report');
      return 0;
    }

    case 'connect':
    case 'disconnect': {
      const { connected } = readConfig(dataDir);
      if (!name) { say(connected.length ? `Connected: ${connected.join(', ')}` : 'No apps connected.'); return 0; }
      const app = appName(positionals.slice(1).join(' '));
      setConfig(dataDir, { connected: [...connected.filter((a) => a !== app), ...(command === 'connect' ? [app] : [])].sort() });
      if (command === 'disconnect') {
        dropTrace(dataDir);
        say(`Disconnected ${app}, and deleted the counts from connected apps. To stop your agent from reading it at all, remove it in your agent's own settings too.`);
        return 0;
      }
      say(`Connected ${app}. When you ask, your AI agent may now read it with the access you gave that agent, and compare it with your other connected apps.`);
      say('Your agent, and the AI service behind it, will see what it reads. secondshift keeps only counts. Take it back: secondshift disconnect ' + app);
      return 0;
    }

    case 'trace': {
      const { connected } = readConfig(dataDir);
      if (!connected.length) throw new Error('no apps connected. If you want this: secondshift connect <app>');
      if (process.stdin.isTTY) throw new Error('your agent sends the items: secondshift trace < items.json');
      // Read as it comes, because reading a pipe in one go fails when the other side is still writing.
      const parts = [];
      for await (const part of process.stdin) parts.push(part);
      const t = trace(readItems(Buffer.concat(parts).toString('utf8'), connected));
      saveTrace(dataDir, t);
      say(traceText(t));
      return 0;
    }

    case 'start': {
      if (opt.steps && opt['no-steps']) throw new Error('choose --steps or --no-steps');
      if (opt.steps || opt['no-steps']) setConfig(dataDir, { steps: Boolean(opt.steps) });
      const entry = installApp(dataDir);
      change(new Store(dataDir), (s) => {
        s.state.period = { start: Date.now(), days };
        s.state.path = process.env.PATH;
        s.state.lastMined = 0;
        s.save();
      });
      const windows = process.platform === 'win32';
      const device = (process.platform === 'darwin' || windows) && !opt['terminal-only'];
      const how = installService({ home, dataDir, entry, device });
      tick(new Store(dataDir), { home });
      const shell = path.basename(process.env.SHELL ?? (windows ? 'powershell' : '')).replace(/\.exe$/, '');
      say(how
        ? `Tracking for ${days} days. The background job runs every 5 minutes (${how}).`
        : `Tracking for ${days} days, but this machine has no cron or launchd. Have your scheduler run this every 5 minutes:\n  ${process.execPath} ${entry} tick`);
      if (device) {
        say('\nIt notes which app and website is in front, and for how long. It never takes screenshots or reads what you type.');
        if (readConfig(dataDir).steps) say('Steps are on: it also notes common words from the address, such as "new invoice", and that you copied something, never what. Turn it off: secondshift start --no-steps');
        if (!windows) say('macOS will ask whether "node" may control your browser. Allow it to see which website is open.');
      } else if (!opt['terminal-only']) say('\nApps and windows are tracked on macOS and Windows only for now. Here it uses your terminal and browser history.');
      if (['zsh', 'bash'].includes(shell)) {
        say(`\nFor better results, add this line to ~/.${shell}rc. It saves the time, folder and result of each command:\n  ${hookLine(shell, process.execPath, entry)}`);
      }
      if (shell === 'powershell') {
        say(`\nFor better results, add this line to your PowerShell profile (notepad $PROFILE). It saves the time, folder and result of each command:\n  ${hookLine(shell, process.execPath, entry)}`);
        say('If PowerShell says that running scripts is disabled: Set-ExecutionPolicy -Scope CurrentUser RemoteSigned');
      }
      say('\nCheck on it: secondshift status');
      return 0;
    }

    case 'stop':
      removeService({ home });
      change(new Store(dataDir), (s) => { s.state.period = null; s.save(); });
      say('Stopped. What it recorded is still in ~/.secondshift. Delete that with: secondshift forget');
      say('If you added the hook line to your shell, remove it to stop saving commands.');
      return 0;

    case 'forget':
      forget(dataDir);
      say('Deleted all recorded activity, commands and reports. Your settings and automations are still there.');
      return 0;

    case 'tick': {
      const r = tick(new Store(dataDir), {
        home,
        onPeriodEnd: ({ days: length, now }) => { makeReport({ home, dataDir, days: length, now }); return reportFile(dataDir); },
      });
      if (r.finished) {
        const scheduled = new Store(dataDir).list().some((a) => a.schedule);
        // Last, because removing the job can end this very process.
        say('The tracking period is over. The report is ready.');
        removeService({ home, keepSchedule: scheduled });
        return 0;
      }
      if (r.ran.length || r.added.length) say(`ran: ${r.ran.join(', ') || 'none'}; new drafts: ${r.added.join(', ') || 'none'}`);
      return 0;
    }

    case 'status':
    case 'list': {
      const store = new Store(dataDir);
      const { period, lastMined } = store.state;
      if (command === 'status') {
        if (!period) say('Not tracking. Begin with: secondshift start --days 7');
        else if (period.ended) {
          say(`Finished ${period.days} days of tracking on ${new Date(period.ended).toLocaleDateString()}. It is not recording now.`);
          if (period.lastReport) say(`Report: ${period.lastReport}`);
        } else {
          const day = Math.min(period.days, Math.floor((Date.now() - period.start) / 86_400_000) + 1);
          say(`Day ${day} of ${period.days}. Last looked: ${lastMined ? new Date(lastMined).toLocaleString() : 'not yet'}.`);
          const health = readHealth(dataDir);
          if (health) {
            const fresh = Date.now() - health.ts < 180_000;
            say(fresh && !health.error ? 'Watching apps, windows and websites.' : `Not watching apps right now${health.error ? `: ${health.error}` : ''}.`);
            if (health.blocked?.titles) say('  Window titles are blocked. Turn on "node" in System Settings > Privacy & Security > Accessibility.');
            if (health.blocked?.browser && process.platform === 'win32') say('  Your browser does not share its address bar, so websites are not sorted.');
            else if (health.blocked?.browser) say('  Websites are blocked. Turn on your browser under "node" in System Settings > Privacy & Security > Automation.');
          }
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
      const r = bash([store.path('bin', name), ...argv.slice(2)], { stdio: 'inherit' });
      if (r.error) throw r.error;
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
