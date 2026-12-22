// The desktop app: an icon in the menu bar or system tray, one window, and the report.

import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  BrowserWindow, Menu, Notification, Tray, app, dialog, ipcMain, nativeImage, powerMonitor, session, shell, utilityProcess,
} from 'electron';
import { activityDir } from '../src/device/activity.js';
import { removeService } from '../src/service.js';
import { Tracker } from './tracker.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MAC = process.platform === 'darwin';
const WINDOWS = process.platform === 'win32';
const home = os.homedir();
const dataDir = path.resolve(process.env.SECONDSHIFT_HOME || path.join(home, '.secondshift'));
const PAGE = pathToFileURL(path.join(HERE, 'ui/index.html')).href;

let tray;
let window;
let reportWindow;
let tracker;
let quitting = false;

function fork(args) {
  const child = utilityProcess.fork(path.join(HERE, 'worker.js'), args, {
    serviceName: `secondshift ${args[0]}`,
    stdio: 'pipe',
    cwd: home,
    env: { ...process.env, SECONDSHIFT_HOME: dataDir, NO_COLOR: '1' },
  });
  let out = '';
  let err = '';
  child.stdout?.on('data', (d) => { out = (out + d).slice(-20_000); });
  child.stderr?.on('data', (d) => { err = (err + d).slice(-20_000); });
  const done = new Promise((resolve) => { child.once('exit', (code) => resolve({ code, out, err })); });
  return { stop: () => child.postMessage('stop'), kill: () => child.kill(), done };
}

/**
 * An app opened from Finder gets a very short PATH. Without the real one, every terminal routine
 * looks as if its programs were not installed.
 */
function usePathOfShell() {
  if (WINDOWS || !app.isPackaged) return Promise.resolve();
  return new Promise((resolve) => {
    execFile(process.env.SHELL || '/bin/zsh', ['-ilc', 'printf "\\n__PATH__%s\\n" "$PATH"'], { timeout: 5000 }, (_, out) => {
      const found = /^__PATH__(.+)$/m.exec(out ?? '')?.[1];
      if (found) process.env.PATH = found;
      resolve();
    });
  });
}

const BROWSERS = ['Google Chrome', 'Safari', 'Arc', 'Brave Browser', 'Microsoft Edge', 'Vivaldi', 'Chromium'];

/** Makes macOS ask its question now, for each open browser, and not at a random moment later. */
function askForWebsites() {
  if (!MAC) return;
  const script = `for (const name of ${JSON.stringify(BROWSERS)}) {
    try { const b = Application(name); if (b.running()) b.windows.length; } catch (e) {}
  }`;
  execFile('osascript', ['-l', 'JavaScript', '-e', script], { timeout: 180_000 }, () => tracker.onChange());
}

// The app itself never uses the network. This makes sure of it, also for anything a page tries to load.
function blockNetwork() {
  session.defaultSession.webRequest.onBeforeRequest((details, answer) => {
    answer({ cancel: !/^(file|devtools):/.test(details.url) });
  });
  session.defaultSession.setPermissionRequestHandler((_, __, answer) => answer(false));
}

function keepInside(contents) {
  const outside = (url) => { if (/^https:\/\//.test(url)) shell.openExternal(url); };
  contents.setWindowOpenHandler(({ url }) => { outside(url); return { action: 'deny' }; });
  contents.on('will-navigate', (event, url) => { event.preventDefault(); outside(url); });
}

const icon = (name) => path.join(HERE, 'icons', name);

function dock() {
  if (!MAC) return;
  if (window || reportWindow) app.dock.show();
  else app.dock.hide();
}

function openWindow() {
  if (window) { window.show(); window.focus(); return; }
  window = new BrowserWindow({
    width: 540, height: 860, minWidth: 420, minHeight: 480, show: false, title: 'secondshift', icon: icon('icon.png'),
    webPreferences: { preload: path.join(HERE, 'preload.cjs'), sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false },
  });
  window.setMenuBarVisibility(false);
  keepInside(window.webContents);
  window.once('ready-to-show', () => window?.show());
  window.on('closed', () => { window = null; dock(); });
  window.loadURL(PAGE);
  dock();
}

function showReport(file, title = 'Your secondshift report') {
  if (!reportWindow) {
    reportWindow = new BrowserWindow({
      width: 1000, height: 860, title, icon: icon('icon.png'),
      // The report holds names of sites and commands from outside, so it may not run anything.
      webPreferences: { javascript: false, sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false },
    });
    keepInside(reportWindow.webContents);
    reportWindow.on('page-title-updated', (event) => event.preventDefault());
    reportWindow.on('closed', () => { reportWindow = null; dock(); });
  }
  reportWindow.setTitle(title);
  reportWindow.show();
  dock();
  return reportWindow.loadFile(file);
}

async function openReport() { await showReport(await tracker.report()); }

async function openSample() {
  const file = path.join(app.getPath('temp'), 'secondshift-sample.html');
  const { code, err } = await fork(['demo', file]).done;
  if (code !== 0) throw new Error(err.trim() || 'The sample could not be made.');
  await showReport(file, 'Sample report, made-up person');
}

async function savePdf() {
  if (!reportWindow) return;
  const { filePath } = await dialog.showSaveDialog(reportWindow, { defaultPath: path.join(app.getPath('documents'), 'secondshift-report.pdf') });
  if (!filePath || !reportWindow) return;
  fs.writeFileSync(filePath, await reportWindow.webContents.printToPDF({ printBackground: true }), { mode: 0o600 });
  shell.showItemInFolder(filePath);
}

async function deleteAll() {
  const { response } = await dialog.showMessageBox(...[window, {
    type: 'warning',
    message: 'Delete everything secondshift recorded?',
    detail: 'This deletes your activity, saved commands and reports from this computer. It cannot be undone. Your settings and automations stay. If tracking is on, it carries on from now.',
    buttons: ['Delete recordings', 'Keep them'], defaultId: 1, cancelId: 1, noLink: true,
  }].filter(Boolean));
  if (response === 0) await tracker.forget();
}

function tomorrowMorning() {
  const d = new Date();
  // Just after midnight, "tomorrow" still means after this night.
  if (d.getHours() >= 6) d.setDate(d.getDate() + 1);
  return d.setHours(6, 0, 0, 0);
}

const untilFor = { hour: () => Date.now() + 3_600_000, tomorrow: tomorrowMorning, open: () => null };

const loginOptions = WINDOWS ? { args: ['--hidden'] } : {};
const opensAtLogin = () => app.isPackaged && app.getLoginItemSettings(loginOptions).openAtLogin;
function setOpenAtLogin(on) {
  // In development this would register the bare Electron program.
  if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: Boolean(on), ...loginOptions });
}

/** The only things the window can ask for. */
const actions = {
  begin: async ({ agreed, days, openAtLogin, rate }) => {
    if (agreed !== true) throw new Error('Tick the box first to say you agree.');
    if (rate !== null) await tracker.saveSettings({ rate });
    tracker.agree();
    setOpenAtLogin(openAtLogin);
    await tracker.start(days);
    askForWebsites();
  },
  start: (days) => tracker.start(days),
  stop: () => tracker.stop(),
  pause: (length) => {
    if (!Object.hasOwn(untilFor, length)) throw new Error('Choose how long to pause.');
    return tracker.pause(untilFor[length]());
  },
  resume: () => tracker.resume(),
  report: openReport,
  sample: openSample,
  settings: ({ rate, exclude, openAtLogin }) => {
    if (openAtLogin !== undefined) setOpenAtLogin(openAtLogin);
    return tracker.saveSettings({ rate, exclude });
  },
  allowWebsites: async () => {
    askForWebsites();
    await shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Automation');
  },
  files: async () => {
    fs.mkdirSync(activityDir(dataDir), { recursive: true, mode: 0o700 });
    await shell.openPath(activityDir(dataDir));
  },
  deleteAll,
};

const view = () => ({ ...tracker.view(), platform: process.platform, openAtLogin: opensAtLogin(), version: app.getVersion() });

function listen() {
  const trusted = (event) => event.senderFrame?.url === PAGE;
  ipcMain.handle('view', (event) => (trusted(event) ? view() : null));
  // Errors go back as text, because Electron puts its own words around a thrown one.
  ipcMain.handle('act', async (event, name, value) => {
    if (!trusted(event) || !Object.hasOwn(actions, name)) return { error: 'Not allowed.' };
    try { await actions[name](value); return {}; } catch (e) { return { error: e.message }; }
  });
}

const clock = (ms) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

function statusLine(v) {
  if (v.phase === 'setup') return 'Not set up yet';
  if (v.phase === 'stopped') return 'Not tracking';
  if (v.phase === 'finished') return 'Your report is ready';
  if (v.phase === 'paused') return v.pausedUntil ? `Paused until ${clock(v.pausedUntil)}` : 'Paused';
  return v.error ? 'Tracking has a problem' : `Tracking, day ${v.day} of ${v.days}`;
}

function run(work) {
  Promise.resolve().then(work).catch((e) => dialog.showErrorBox('secondshift', e.message));
}

let drawn;
function drawTray() {
  const v = tracker.view();
  const line = statusLine(v);
  if (line === drawn) return;
  drawn = line;
  const on = v.phase === 'tracking' && !v.error;
  const image = nativeImage.createFromPath(icon(MAC ? `tray${on ? '' : 'Off'}Template.png` : `tray${on ? '' : '-off'}.${WINDOWS ? 'ico' : 'png'}`));
  if (tray) tray.setImage(image);
  else {
    tray = new Tray(image);
    if (!MAC) tray.on('click', openWindow);
  }
  tray.setToolTip(`secondshift: ${line}`);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: line, enabled: false },
    { type: 'separator' },
    { label: 'Open secondshift', click: openWindow },
    { label: 'Open report', enabled: v.phase !== 'setup', click: () => run(openReport) },
    { type: 'separator' },
    ...(v.phase === 'tracking' ? [{
      label: 'Pause',
      submenu: [
        { label: 'For 1 hour', click: () => run(() => actions.pause('hour')) },
        { label: 'Until tomorrow, 6:00', click: () => run(() => actions.pause('tomorrow')) },
        { label: 'Until I resume', click: () => run(() => actions.pause('open')) },
      ],
    }] : []),
    ...(v.phase === 'paused' ? [{ label: 'Resume', click: () => run(() => tracker.resume()) }] : []),
    { label: v.phase === 'tracking' ? 'Quit and stop tracking' : 'Quit', click: () => app.quit() },
  ]));
}

function menu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(MAC ? [{ role: 'appMenu' }] : []),
    { label: 'File', submenu: [{ label: 'Save report as PDF…', accelerator: 'CmdOrCtrl+S', click: () => run(savePdf) }, { role: 'close' }] },
    { role: 'editMenu' },
    { label: 'View', submenu: [{ role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }] },
  ]));
}

function reportReady() {
  const n = new Notification({ title: 'Your report is ready', body: 'See where your time went and what AI could take over.' });
  n.on('click', () => run(openReport));
  n.show();
}

async function begin() {
  if (WINDOWS) app.setAppUserModelId('io.github.omarnjadallah.secondshift');
  blockNetwork();
  await usePathOfShell();
  tracker = new Tracker({
    dataDir, fork,
    takeOver: () => removeService({ home }),
    onChange: () => { drawTray(); window?.webContents.send('change'); },
    onReport: reportReady,
  });
  listen();
  menu();
  drawTray();
  const hidden = process.argv.includes('--hidden') || (MAC && app.getLoginItemSettings().wasOpenedAtLogin);
  if (!hidden || !tracker.agreed) openWindow();
  await tracker.check();
  // A pause that is over, a new day, or a permission that changed.
  setInterval(() => tracker.check().catch(() => {}), 30_000);
  powerMonitor.on('resume', () => tracker.check().catch(() => {}));
}

// Chromium also fetches things by itself, such as a spelling dictionary from Google, and the block
// below does not see those. With these switches every name leads nowhere.
app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND');
app.commandLine.appendSwitch('no-proxy-server');
app.commandLine.appendSwitch('disable-component-update');

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (tracker) openWindow(); });
  app.on('activate', () => { if (tracker) openWindow(); });
  // Closing the window leaves the icon and the tracking on.
  app.on('window-all-closed', () => {});
  app.on('before-quit', (event) => {
    if (quitting || !tracker) return;
    event.preventDefault();
    quitting = true;
    tracker.quit().finally(() => app.quit());
  });
  app.whenReady().then(begin).catch((e) => {
    dialog.showErrorBox('secondshift could not start', e.message);
    app.exit(1);
  });
}
