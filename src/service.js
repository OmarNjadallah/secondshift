// Installs the background job: launchd on macOS, Task Scheduler on Windows, cron on Linux.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const LABEL = 'dev.secondshift.tick';
const WATCH = 'dev.secondshift.watch';
const MARK = '# secondshift';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Copy the program next to its data, because npx may clear its own copy at any time. */
export function installApp(dataDir) {
  const app = path.join(dataDir, 'app');
  if (path.resolve(ROOT) !== path.resolve(app)) {
    fs.rmSync(app, { recursive: true, force: true });
    fs.mkdirSync(app, { recursive: true, mode: 0o700 });
    for (const part of ['bin', 'src', 'package.json']) {
      fs.cpSync(path.join(ROOT, part), path.join(app, part), { recursive: true });
    }
  }
  return path.join(app, 'bin/secondshift.js');
}

const xml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const sh = (s) => `'${s.replace(/'/g, `'\\''`)}'`;

/** `tick` wakes every five minutes. `watch` stays on, and macOS starts it again if it stops. */
export function plist(node, entry, dataDir, command = 'tick') {
  const args = [node, entry, command].map((a) => `<string>${xml(a)}</string>`).join('');
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${command === 'watch' ? WATCH : LABEL}</string>
<key>ProgramArguments</key><array>${args}</array>
<key>EnvironmentVariables</key><dict><key>SECONDSHIFT_HOME</key><string>${xml(dataDir)}</string></dict>
${command === 'watch' ? '<key>KeepAlive</key><true/><key>ProcessType</key><string>Background</string>' : '<key>StartInterval</key><integer>300</integer>'}
<key>RunAtLoad</key><true/>
</dict></plist>
`;
}

export function cronLine(node, entry, dataDir) {
  // cron turns a bare % into a new line.
  const command = `SECONDSHIFT_HOME=${sh(dataDir)} ${sh(node)} ${sh(entry)} tick`.replace(/%/g, '\\%');
  return `*/5 * * * * ${command} >/dev/null 2>&1 ${MARK}`;
}

export const withoutCron = (table) => table.split('\n').filter((l) => !l.endsWith(MARK)).join('\n').replace(/\n*$/, '');

function readCron() {
  const r = spawnSync('crontab', ['-l'], { encoding: 'utf8' });
  if (r.error) return null;
  if (r.status === 0) return r.stdout;
  // An empty table is reported as an error. Anything else must not be overwritten.
  if (/no crontab/i.test(r.stderr)) return '';
  throw new Error(`cannot read your crontab: ${r.stderr.trim()}`);
}

function writeCron(table) {
  const r = spawnSync('crontab', ['-'], { input: table ? `${table}\n` : '', encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`cannot write your crontab: ${r.stderr.trim()}`);
}

const agent = (home, label) => path.join(home, 'Library/LaunchAgents', `${label}.plist`);
const domain = () => `gui/${process.getuid()}`;

function removeAgents(home, labels = [LABEL, WATCH]) {
  for (const label of labels) {
    spawnSync('launchctl', ['bootout', `${domain()}/${label}`]);
    fs.rmSync(agent(home, label), { force: true });
  }
}

const TASKS = { tick: 'secondshift tick', watch: 'secondshift watch' };

/**
 * A task for the person who runs this, with no administrator rights. `watch` starts when they sign in.
 * It is also tried every five minutes, and Windows ignores that while it is still running, so it comes
 * back if it stops. conhost keeps the console window from showing.
 */
export function taskXml(node, entry, dataDir, { command = 'tick', user, home, root = 'C:\\Windows' }) {
  const watch = command === 'watch';
  const args = `--headless -- "${node}" "${entry}" ${command} --data-dir "${dataDir}"`;
  return `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
<RegistrationInfo><Description>${watch ? 'Notes which app is in front' : 'Looks for routines and runs the automations you approved'}. Remove it with: secondshift stop</Description></RegistrationInfo>
<Triggers>
${watch ? `<LogonTrigger><Enabled>true</Enabled><UserId>${xml(user)}</UserId></LogonTrigger>\n` : ''}<TimeTrigger><StartBoundary>2026-01-01T00:00:00</StartBoundary><Enabled>true</Enabled><Repetition><Interval>PT5M</Interval></Repetition></TimeTrigger>
</Triggers>
<Principals><Principal id="Author"><UserId>${xml(user)}</UserId><LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>
<Settings>
<MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
<DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
<StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
<StartWhenAvailable>true</StartWhenAvailable>
<ExecutionTimeLimit>${watch ? 'PT0S' : 'PT2H'}</ExecutionTimeLimit>
</Settings>
<Actions Context="Author"><Exec><Command>${xml(root)}\\System32\\conhost.exe</Command><Arguments>${xml(args)}</Arguments><WorkingDirectory>${xml(home)}</WorkingDirectory></Exec></Actions>
</Task>
`;
}

const schtasks = (...args) => spawnSync('schtasks.exe', args, { encoding: 'utf8', windowsHide: true });

function removeTasks(commands = ['tick', 'watch']) {
  // These fail when there is nothing to stop or remove, and that is fine.
  for (const command of commands) {
    // `tick` ends by itself, and it may be the one that is asking.
    if (command === 'watch') schtasks('/end', '/tn', TASKS.watch);
    schtasks('/delete', '/tn', TASKS[command], '/f');
  }
}

function installTasks({ home, dataDir, entry, device }) {
  removeTasks();
  const { USERDOMAIN: domainName, SystemRoot: root } = process.env;
  const name = os.userInfo().username;
  const user = domainName ? `${domainName}\\${name}` : name;
  for (const command of device ? ['tick', 'watch'] : ['tick']) {
    const file = path.join(dataDir, `task-${command}.xml`);
    fs.writeFileSync(file, `\ufeff${taskXml(process.execPath, entry, dataDir, { command, user, home, root })}`, 'utf16le');
    const r = schtasks('/create', '/tn', TASKS[command], '/xml', file, '/f');
    fs.rmSync(file, { force: true });
    if (r.error || r.status !== 0) {
      removeTasks();
      throw new Error(`Task Scheduler could not add the background job: ${(r.error?.message ?? r.stderr).trim()}`);
    }
  }
  // `start` does the first tick itself, so only the watcher has to begin now.
  if (device) schtasks('/run', '/tn', TASKS.watch);
}

/** Returns how it was installed, or null when this machine has neither launchd nor cron. */
export function installService({ home, dataDir, entry, device = true, platform = process.platform }) {
  if (platform === 'darwin') {
    fs.mkdirSync(path.join(home, 'Library/LaunchAgents'), { recursive: true });
    removeAgents(home);
    for (const [label, command] of device ? [[LABEL, 'tick'], [WATCH, 'watch']] : [[LABEL, 'tick']]) {
      const file = agent(home, label);
      fs.writeFileSync(file, plist(process.execPath, entry, dataDir, command));
      // Right after a bootout, launchd can refuse the same label for a moment.
      let r;
      for (let attempt = 0; attempt < 5; attempt++) {
        r = spawnSync('launchctl', ['bootstrap', domain(), file], { encoding: 'utf8' });
        if (r.status === 0) break;
        spawnSync('sleep', ['1']);
      }
      if (r.status !== 0) throw new Error(`launchctl could not start the background job: ${r.stderr.trim()}`);
    }
    return 'launchd';
  }
  if (platform === 'win32') {
    installTasks({ home, dataDir, entry, device });
    return 'Task Scheduler';
  }
  const table = readCron();
  if (table === null) return null;
  writeCron([withoutCron(table), cronLine(process.execPath, entry, dataDir)].filter(Boolean).join('\n'));
  return 'cron';
}

/** With keepSchedule, only the watching stops, so scheduled automations still run. */
export function removeService({ home, keepSchedule = false, platform = process.platform }) {
  if (platform === 'darwin') {
    removeAgents(home, keepSchedule ? [WATCH] : undefined);
    return;
  }
  if (platform === 'win32') {
    removeTasks(keepSchedule ? ['watch'] : undefined);
    return;
  }
  if (keepSchedule) return;
  const table = readCron();
  if (table?.includes(MARK)) writeCron(withoutCron(table));
}
