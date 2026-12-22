// Installs the background job: launchd on macOS, cron on Linux.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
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
  if (platform === 'win32') return null;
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
  if (platform === 'win32' || keepSchedule) return;
  const table = readCron();
  if (table?.includes(MARK)) writeCron(withoutCron(table));
}
