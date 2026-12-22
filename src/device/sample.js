// One look at the screen's front window. On macOS a fresh osascript each time, because a
// long-lived one keeps reporting whichever app was in front when it started.

import { spawnSync } from 'node:child_process';
import { sampleWindows } from './windows.js';

const CHROMIUM = ['Google Chrome', 'Google Chrome Beta', 'Chromium', 'Brave Browser', 'Microsoft Edge', 'Vivaldi', 'Arc'];
/** These do not say whether a window is private, so every window counts as private: the app is noted, never the site or title. */
const SILENT = ['Safari', 'Safari Technology Preview', 'Firefox', 'Firefox Developer Edition', 'Firefox Nightly', 'Opera', 'Opera GX', 'DuckDuckGo', 'Orion', 'Zen', 'Zen Browser', 'LibreWolf', 'Tor Browser', 'ChatGPT Atlas', 'Dia', 'Comet'];

export const script = (windowTitles, steps) => `
ObjC.import('AppKit');
ObjC.import('CoreGraphics');
const out = { app: null, title: null, url: null, hidden: false, sure: false, idle: 0, blocked: [] };
out.idle = Number($.CGEventSourceSecondsSinceLastEventType(1, 4294967295));
const front = $.NSWorkspace.sharedWorkspace.frontmostApplication;
if (!front.isNil()) out.app = ObjC.unwrap(front.localizedName);
if (${JSON.stringify(CHROMIUM)}.includes(out.app)) {
  try {
    const w = Application(out.app).windows[0];
    const tab = w.activeTab;
    // First, because this is what fails when the person has not allowed it.
    const title = tab.name();
    // Only a window that says it is normal is recorded. Arc says it in its own way.
    let normal = false;
    try { normal = w.mode() === 'normal'; } catch (e) { try { normal = w.incognito() === false; } catch (e2) {} }
    out.hidden = !normal;
    out.sure = normal;
    if (normal) { out.title = title; out.url = tab.url(); }
  } catch (e) { out.blocked.push('browser'); }
} else if (${JSON.stringify(SILENT)}.includes(out.app)) out.hidden = true;
// How many times something was copied since the computer started. What was copied is not read.
if (${Boolean(steps)}) out.copies = Number($.NSPasteboard.generalPasteboard.changeCount);
if (${Boolean(windowTitles)} && out.app && !out.title && !out.hidden && !out.blocked.length) {
  try {
    out.title = Application('System Events').processes.whose({ frontmost: true })[0].windows[0].name();
  } catch (e) { if (/assistive|not allowed|-1719|-1743|-25211/i.test(String(e))) out.blocked.push('titles'); }
}
JSON.stringify(out);
`;

/**
 * windowTitles needs the Accessibility permission for node, which any other script run by the same
 * node would then share. So it is off unless the person turns it on.
 */
function sampleMac({ timeout = 8000, windowTitles = false, steps = false } = {}) {
  const r = spawnSync('osascript', ['-l', 'JavaScript', '-e', script(windowTitles, steps)], { encoding: 'utf8', timeout });
  if (r.error) return { error: r.error.code === 'ETIMEDOUT' ? 'timeout' : r.error.message };
  if (r.status !== 0) return { error: r.stderr.trim().split('\n').at(-1) };
  try { return JSON.parse(r.stdout); } catch { return { error: 'unreadable answer from osascript' }; }
}

/** On Windows this returns a promise, so always await it. */
export const sample = (options) => (process.platform === 'win32' ? sampleWindows(options) : sampleMac(options));
