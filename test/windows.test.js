import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { bash, findBash } from '../src/build.js';
import { clean } from '../src/device/activity.js';
import { kindOf } from '../src/device/advise.js';
import { countTypes, walk } from '../src/device/files.js';
import { sample } from '../src/device/sample.js';
import { whenOrphaned } from '../src/device/watch.js';
import { addressToUrl, closeWindows, describe, isPrivate } from '../src/device/windows.js';
import { hookLine, hookScript, unixPath } from '../src/hook.js';
import { mine } from '../src/mine.js';
import { taskXml } from '../src/service.js';
import { parseHook, parsePowerShell } from '../src/sources.js';

const onWindows = process.platform === 'win32';
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ss-'));
const chrome = (extra) => ({ window: '1', exe: 'chrome', about: 'Google Chrome', text: 'Plan - Google Chrome',
  name: 'Plan - Google Chrome', address: 'github.com/a?key=1', typing: false, idle: 1, ...extra });

test('a private window is recognised in any language, and so is one that does not answer', () => {
  for (const name of ['Plan - Google Chrome', 'Plan - Google Chrome - Omar', 'Plan - Audio playing - Google Chrome Beta - Work (2)',
    'Plan and 3 more pages - Personal - Microsoft\u200b Edge', '\u200fPlan - Google Chrome\u200f']) assert.equal(isPrivate(name), false, name);
  for (const name of ['Plan - Google Chrome (Incognito)', 'Plan - Google Chrome (Inkognito)', 'Plan - Google Chrome（无痕模式）', 'Plan - Google Chrome (Guest)',
    'Plan - [InPrivate] - Microsoft\u200b Edge', 'Plan - Brave (Private)', 'About Google Chrome - Google Chrome (Incognito)', 'Plan', '', null]) assert.equal(isPrivate(name), true, name);
});

test('a private window gives no site and no title, even with window titles on', () => {
  for (const name of ['Plan - Google Chrome (Incognito)', null]) {
    assert.deepEqual(clean(describe(chrome({ name })), [], true), { app: 'Google Chrome', title: null, host: null, kind: 'other' });
  }
  const firefox = (text) => describe({ exe: 'firefox', text, idle: 0 }).title;
  assert.equal(firefox('Plan \u2014 Mozilla Firefox'), 'Plan \u2014 Mozilla Firefox');
  assert.equal(firefox('Plan \u2014 Mozilla Firefox Private Browsing'), null);
  assert.equal(describe({ exe: 'opera', text: 'Plan - Opera (Private)', idle: 0 }).title, null);
});

test('the address bar is read as a site, and typing in it is not', () => {
  assert.equal(clean(describe(chrome())).host, 'github.com');
  assert.deepEqual(['github.com/x', 'https://a.co/b', 'localhost:3000', 'chrome://settings', 'file:///C:/x', 'about:blank', 'how to cook', 'recipe', ''].map(addressToUrl),
    ['https://github.com/x', 'https://a.co/b', 'https://localhost:3000', null, null, null, null, null, null]);
  const typing = chrome({ typing: true, address: '' });
  const last = { window: '1', text: 'Plan - Google Chrome', url: 'https://github.com/a' };
  assert.equal(describe(typing).url, null);
  assert.equal(describe(typing, last).url, last.url, 'still the same page');
  assert.equal(describe({ ...typing, window: '2' }, last).url, null);
  assert.deepEqual(describe(chrome({ address: null })).blocked, ['browser']);
});

test('Windows programs get the names the rest of the tool knows', () => {
  const kind = (exe, about = null) => kindOf(describe({ exe, about, idle: 0 }));
  assert.deepEqual(['EXCEL', 'WINWORD', 'olk', 'ms-teams', 'Code', 'WindowsTerminal', 'powershell', 'Acrobat'].map((e) => kind(e)),
    ['sheets', 'writing', 'email', 'meetings', 'coding', 'coding', 'coding', 'research']);
  assert.equal(describe({ exe: 'foo', about: 'Foo Studio', idle: 0 }).app, 'Foo Studio');
  assert.equal(describe({ exe: 'foo', about: ' ', idle: 0 }).app, 'foo');
  for (const exe of ['LockApp', 'LogonUI', 'CredentialUIBroker', null]) assert.equal(clean(describe({ exe, idle: 0 })), null);
  assert.deepEqual(describe({ error: 'x' }), { error: 'x' });
});

test('the background tasks need no administrator, run on battery and have no time limit for the watcher', () => {
  const make = (command) => taskXml('C:\\n & m\\node.exe', 'C:\\e.js', 'C:\\d d', { command, user: 'PC\\Omar', home: 'C:\\Users\\Omar', root: 'C:\\Windows' });
  const watch = make('watch');
  assert.match(watch, /<LogonTrigger><Enabled>true<\/Enabled><UserId>PC\\Omar</);
  assert.match(watch, /PT0S/);
  assert.match(watch, /&quot;|--headless -- "C:\\n &amp; m\\node\.exe" "C:\\e\.js" watch --data-dir "C:\\d d"/);
  assert.match(watch, /<Command>C:\\Windows\\System32\\conhost\.exe</);
  assert.match(watch, /LeastPrivilege[\s\S]*DisallowStartIfOnBatteries>false/);
  assert.doesNotMatch(make('tick'), /LogonTrigger|PT0S/);
});

test('PowerShell history has no times, and hook records say they came from PowerShell', () => {
  assert.deepEqual(parsePowerShell('\ufeffgit pull\r\nfoo `\r\n  bar\r\n\r\n').map((e) => [e.ts, e.cmd]), [[null, 'git pull'], [null, 'foo \n  bar']]);
  assert.equal(parseHook('1700000000\x1f0\x1fps-42\x1fC:\\w\x1fnpm test\x1e\n')[0].source, 'powershell');
});

test('only PowerShell commands that mean the same in bash become automations', () => {
  const day = (d, cmds) => cmds.map((cmd, i) => ({ ts: Date.UTC(2026, 0, 5 + d, 9, i), cmd, cwd: 'C:\\w', exit: 0, session: 'ps-1', source: 'powershell' }));
  const repeat = (...cmds) => mine([0, 1, 2, 3].flatMap((d) => day(d, cmds))).map((p) => p.keys.join(' + '));
  assert.deepEqual(repeat('npm run lint', 'npm test'), ['npm run lint + npm test']);
  assert.deepEqual(repeat('type .\\a\\b.txt', 'echo $env:PATH'), []);
});

test('automations use the bash of Git for Windows, never the Linux one', () => {
  const env = { PATH: 'C:\\Windows\\System32;D:\\Tools\\Git\\cmd', ProgramFiles: 'C:\\Program Files' };
  const find = (has) => findBash({ windows: true, env, exists: (f) => has.includes(f) });
  assert.equal(find(['C:\\Windows\\System32\\bash.exe']), null);
  assert.equal(find(['C:\\Program Files\\Git\\bin\\bash.exe']), 'C:\\Program Files\\Git\\bin\\bash.exe');
  assert.equal(find(['D:\\Tools\\Git\\bin\\bash.exe', 'C:\\Program Files\\Git\\bin\\bash.exe']), 'D:\\Tools\\Git\\bin\\bash.exe');
  assert.equal(unixPath('C:\\Users\\me\\.secondshift'), '/c/Users/me/.secondshift');
});

test('the watcher notices when what started it is gone', async () => {
  const gone = spawnSync(process.execPath, ['-e', '']).pid;
  const told = [];
  const stops = [whenOrphaned(() => told.push('alive'), process.pid, 5), whenOrphaned(() => told.push('gone'), gone, 5)];
  await new Promise((r) => { setTimeout(r, 200); });
  stops.forEach((s) => s());
  assert.deepEqual(told, ['gone']);
});

test('files on Windows are found by type and time, without system folders', () => {
  const home = temp();
  const put = (name) => { const f = path.join(home, name); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, ''); return f; };
  ['Downloads/a.pdf', 'Documents/b.xlsx', 'Documents/c.exe', 'AppData/Local/d.pdf', 'x/node_modules/e.md'].forEach(put);
  fs.utimesSync(put('Documents/old.docx'), 1, 1);
  const now = Date.now();
  const [received, changed] = walk(home, now - 60_000, now + 60_000, (f) => f.endsWith('a.pdf'));
  const under = home.replaceAll('\\', '/');
  assert.deepEqual([...countTypes(received, under)], [['PDFs', 1]]);
  assert.deepEqual([...countTypes(changed, under)], [['Spreadsheets', 1]]);
  assert.deepEqual(walk(home, 2000, 3000), [[], []]);
  if (onWindows) {
    fs.writeFileSync(`${path.join(home, 'Downloads/a.pdf')}:Zone.Identifier`, '[ZoneTransfer]\r\nZoneId=3\r\n');
    assert.deepEqual(walk(home, now - 60_000, Date.now()).map((l) => l.length), [1, 1], 'Windows says which file was downloaded');
  }
});

const shells = (onWindows ? ['powershell.exe', 'pwsh.exe'] : ['pwsh']).filter((s) => !spawnSync(s, ['-NoProfile', '-Command', 'exit']).error);

test('the PowerShell hook records folder, exit code and command, and keeps your prompt', { skip: shells.length ? false : 'needs PowerShell' }, () => {
  for (const shell of shells) {
    const dir = path.join(temp(), "it's");
    fs.mkdirSync(dir);
    // Get-History stays empty in a script, so this stands in for a person typing.
    const typed = [['git pull', '$true'], [' hidden', '$true'], ['npm test', '$false']].map(([cmd, ok], i) => `
      $global:h = [pscustomobject]@{ Id = ${i + 1}; CommandLine = '${cmd}'; StartExecutionTime = [DateTime]::Parse('2026-01-05T09:00:0${i}Z') }
      $global:LASTEXITCODE = 3; ${ok === '$true' ? '$null = 1' : 'Write-Error x -ErrorAction SilentlyContinue'}
      prompt`).join('\n');
    const script = `function Get-History { $global:h }\nfunction global:prompt { 'mine>' }\n${hookScript('powershell', dir)}\n${typed}\nexit 0`;
    const file = path.join(dir, 'x.ps1');
    fs.writeFileSync(file, script);
    const r = spawnSync(shell, ['-NoProfile', '-NonInteractive', '-Command', `& ([scriptblock]::Create([IO.File]::ReadAllText('${file.replace(/'/g, "''")}')))`], { encoding: 'utf8' });
    assert.equal(r.stderr, '', shell);
    assert.equal(r.stdout.match(/mine>/g)?.length, 3, shell);
    const rows = parseHook(fs.readFileSync(path.join(dir, 'commands.log'), 'utf8'));
    assert.deepEqual(rows.map((e) => [e.cmd, e.exit, e.source, e.ts]),
      [['git pull', 0, 'powershell', Date.UTC(2026, 0, 5, 9, 0, 0)], ['npm test', 3, 'powershell', Date.UTC(2026, 0, 5, 9, 0, 2)]], shell);
  }
  assert.match(hookLine('powershell', "C:\\it's\\node.exe", 'C:\\e.js'), /& 'C:\\it''s\\node\.exe' 'C:\\e\.js' hook powershell/);
});

test('real Windows: the helper starts, and answers more than once', { skip: onWindows ? false : 'needs Windows' }, async () => {
  try {
    for (const timeout of [60_000, 8000]) {
      const seen = await sample({ timeout });
      assert.equal(seen.error, undefined);
      assert.equal(typeof seen.idle, 'number');
    }
    assert.match(bash(['-c', 'uname']).stdout.toString(), /MINGW|MSYS/);
  } finally { closeWindows(); }
});
