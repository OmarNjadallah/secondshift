// One look at the front window on Windows. PowerShell is on every Windows machine, but it is slow to
// start, so one hidden copy stays open and answers each look. It ends when this process ends.

import { spawn } from 'node:child_process';
import readline from 'node:readline';

/** Names the Mac version also uses, so sorting and private apps work the same on both. */
const NAMES = {
  chrome: 'Google Chrome', msedge: 'Microsoft Edge', brave: 'Brave Browser', vivaldi: 'Vivaldi', firefox: 'Firefox',
  excel: 'Microsoft Excel', winword: 'Microsoft Word', powerpnt: 'Microsoft PowerPoint', onenote: 'OneNote',
  outlook: 'Microsoft Outlook', olk: 'Microsoft Outlook', hxoutlook: 'Mail', hxcalendarappimm: 'Calendar',
  teams: 'Microsoft Teams', 'ms-teams': 'Microsoft Teams', zoom: 'Zoom', slack: 'Slack', discord: 'Discord',
  code: 'Visual Studio Code', cursor: 'Cursor', devenv: 'Visual Studio', windowsterminal: 'Windows Terminal',
  powershell: 'PowerShell', pwsh: 'PowerShell', cmd: 'Command Prompt', mintty: 'Git Bash',
  explorer: 'File Explorer', notepad: 'Notepad', acrobat: 'Adobe Acrobat', spotify: 'Spotify', systemsettings: 'Settings',
};
/** The lock screen and password prompts. Nothing is written down for these. */
const NOBODY = /^(lockapp|logonui|credentialuibroker|consent)$/i;
const BROWSERS = ['chrome', 'msedge', 'brave', 'vivaldi'];

// Windows PowerShell only has a C# 5 compiler, so no newer syntax here.
export const CSHARP = String.raw`
using System;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text;
using Accessibility;

public static class SecondShift {
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr w, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowTextW(IntPtr w, StringBuilder s, int max);
  [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref LastInput i);
  delegate bool Each(IntPtr w, IntPtr data);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr w, Each each, IntPtr data);
  [DllImport("user32.dll")] static extern uint GetClipboardSequenceNumber();
  [DllImport("kernel32.dll")] static extern uint GetTickCount();
  [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageNameW(IntPtr p, uint flags, StringBuilder s, ref uint size);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr SendMessageTimeoutW(IntPtr w, uint msg, IntPtr a, IntPtr b, uint flags, uint ms, out IntPtr result);
  [DllImport("oleacc.dll")] static extern int ObjectFromLresult(IntPtr result, ref Guid id, IntPtr a, [MarshalAs(UnmanagedType.Interface)] out IAccessible found);
  [DllImport("oleacc.dll")] static extern int AccessibleChildren(IAccessible parent, int start, int count, [Out, MarshalAs(UnmanagedType.LPArray, SizeParamIndex = 2)] object[] children, out int got);
  [StructLayout(LayoutKind.Sequential)] struct LastInput { public uint size; public uint time; }

  static string ExeOf(uint pid) {
    // "Limited information" also works for programs that run as administrator.
    IntPtr p = OpenProcess(0x1000, false, pid);
    if (p == IntPtr.Zero) return null;
    try {
      StringBuilder s = new StringBuilder(1024);
      uint size = 1024;
      return QueryFullProcessImageNameW(p, 0, s, ref size) ? s.ToString() : null;
    } finally { CloseHandle(p); }
  }

  static string Json(string s) {
    if (s == null) return "null";
    StringBuilder o = new StringBuilder("\"");
    foreach (char c in s) {
      if (c < 32 || c > 126 || c == '"' || c == '\\') o.Append("\\u").Append(((int)c).ToString("x4"));
      else o.Append(c);
    }
    return o.Append('"').ToString();
  }

  const int Self = 0, Text = 42, Document = 15, Focused = 4;
  static IntPtr barWindow = IntPtr.Zero;
  static IAccessible bar = null;

  // Asks the browser itself. The usual call falls back to the plain window title when the browser does
  // not answer, and then a private window would look like a normal one.
  static IAccessible RootOf(IntPtr w) {
    IntPtr result;
    if (SendMessageTimeoutW(w, 0x3D, IntPtr.Zero, new IntPtr(-4), 2, 1000, out result) == IntPtr.Zero || result == IntPtr.Zero) return null;
    Guid id = new Guid("618736e0-3c3d-11cf-810c-00aa00389b71");
    IAccessible root;
    return ObjectFromLresult(result, ref id, IntPtr.Zero, out root) == 0 ? root : null;
  }

  // The page itself is never opened: "Document" is where the web content starts.
  static IAccessible FindBar(IAccessible parent, ref int left) {
    int count = Math.Min(parent.accChildCount, 200), got;
    if (count <= 0) return null;
    object[] children = new object[count];
    AccessibleChildren(parent, 0, count, children, out got);
    for (int i = 0; i < got && left > 0; i++) {
      IAccessible c = children[i] as IAccessible;
      if (c == null) continue;
      left--;
      int role;
      try { role = (int)c.get_accRole(Self); } catch (Exception) { continue; }
      if (role == Document) continue;
      if (role == Text) return c;
      IAccessible found = FindBar(c, ref left);
      if (found != null) return found;
    }
    return null;
  }

  public static string Look(bool titles, bool copies, string browsers) {
    LastInput input = new LastInput();
    input.size = 8;
    GetLastInputInfo(ref input);
    double idle = unchecked(GetTickCount() - input.time) / 1000.0;

    IntPtr w = GetForegroundWindow();
    string path = null, text = null, name = null, address = null;
    bool typing = false;
    if (w != IntPtr.Zero) {
      uint pid;
      GetWindowThreadProcessId(w, out pid);
      path = ExeOf(pid);
      if (path != null && path.EndsWith("\\ApplicationFrameHost.exe", StringComparison.OrdinalIgnoreCase)) {
        // Store apps sit inside a frame that belongs to Windows. The app is the child with another owner.
        uint real = pid;
        EnumChildWindows(w, delegate(IntPtr c, IntPtr d) {
          uint owner;
          GetWindowThreadProcessId(c, out owner);
          if (owner == pid) return true;
          real = owner;
          return false;
        }, IntPtr.Zero);
        path = ExeOf(real);
      }
    }
    string exe = path == null ? null : System.IO.Path.GetFileNameWithoutExtension(path);
    string about = null;
    if (path != null) { try { about = System.Diagnostics.FileVersionInfo.GetVersionInfo(path).FileDescription; } catch (Exception) { } }
    bool browser = exe != null && browsers.Contains("," + exe.ToLowerInvariant() + ",");

    if (browser || (titles && exe != null)) {
      StringBuilder s = new StringBuilder(1024);
      GetWindowTextW(w, s, 1024);
      text = s.ToString();
    }
    if (browser) {
      try {
        IAccessible root = RootOf(w);
        if (root != null) {
          name = root.get_accName(Self);
          if (barWindow != w) { bar = null; barWindow = w; }
          for (int attempt = 0; attempt < 2 && address == null; attempt++) {
            int left = 500;
            if (bar == null) bar = FindBar(root, ref left);
            if (bar == null) break;
            try {
              typing = ((int)bar.get_accState(Self) & Focused) != 0;
              // While you type in the address bar it holds your typing, so it is not read.
              address = typing ? "" : bar.get_accValue(Self) ?? "";
            } catch (Exception) { bar = null; }
          }
        }
      } catch (Exception) { }
    }
    // How many times the clipboard changed. What is on it is not read.
    return "{\"copies\":" + (copies ? GetClipboardSequenceNumber().ToString(CultureInfo.InvariantCulture) : "null") + ",\"window\":\"" + w.ToInt64() + "\",\"exe\":" + Json(exe) + ",\"about\":" + Json(about) + ",\"text\":" + Json(text) +
      ",\"name\":" + Json(name) + ",\"address\":" + Json(address) + ",\"typing\":" + (typing ? "true" : "false") +
      ",\"idle\":" + idle.ToString("0.0", CultureInfo.InvariantCulture) + "}";
  }
}
`;

export const SCRIPT = `$ErrorActionPreference = 'Stop'
function Fail($e) { [Console]::Out.WriteLine((@{ error = [string]$e.Exception.Message } | ConvertTo-Json -Compress)) }
try {
  $needs = [Reflection.Assembly]::LoadWithPartialName('Accessibility').Location
  Add-Type -ReferencedAssemblies $needs -TypeDefinition @'
${CSHARP}
'@
} catch { Fail $_; exit 1 }
while ($null -ne ($ask = [Console]::In.ReadLine())) {
  try { [Console]::Out.WriteLine([SecondShift]::Look($ask -match 'titles', $ask -match 'copies', ',${BROWSERS.join(',')},')) } catch { Fail $_ }
}`;

/** "github.com/x" as the address bar shows it, to a full address. Anything that is not a website gives null. */
export function addressToUrl(address) {
  const a = (address ?? '').trim();
  if (!a || /\s/.test(a)) return null;
  if (/^https?:\/\//i.test(a)) return a;
  if (/^[a-z][\w+.-]*:\/\//i.test(a)) return null;
  try {
    const { hostname } = new URL(`https://${a}`);
    return hostname.includes('.') || hostname === 'localhost' || hostname.startsWith('[') ? `https://${a}` : null;
  } catch { return null; }
}

const BRAND = /(Google Chrome|Microsoft\u200b? ?Edge|Brave|Vivaldi|Chromium)( Beta| Dev| Canary| for Testing)?/g;

/**
 * Chromium names a normal window "Page - Google Chrome" or "Page - Google Chrome - Profile", and a
 * private one "Page - Google Chrome (Incognito)", with the last word in your language. Edge writes
 * "[InPrivate]". So anything after the browser's name that is not a profile counts as private, and so
 * does a window whose name cannot be read.
 */
export function isPrivate(name) {
  if (!name || /InPrivate/i.test(name)) return true;
  const brand = [...name.matchAll(BRAND)].at(-1);
  if (!brand) return true;
  // Right-to-left languages put invisible marks around the name.
  const rest = name.slice(brand.index + brand[0].length).replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').trimEnd();
  return rest !== '' && !rest.startsWith(' - ');
}

/** Turn what Windows says into the same shape as the Mac version. `last` is the page seen before this. */
export function describe(raw, last = null) {
  if (raw.error) return { error: raw.error };
  const exe = (raw.exe ?? '').toLowerCase();
  const seen = { app: null, title: null, url: null, hidden: false, sure: false, idle: raw.idle, blocked: [] };
  if (Number.isFinite(raw.copies)) seen.copies = raw.copies;
  if (!exe || NOBODY.test(exe)) return seen;
  seen.app = NAMES[exe] ?? (raw.about?.trim() || raw.exe);
  if (BROWSERS.includes(exe)) {
    seen.hidden = isPrivate(raw.name);
    if (raw.name === null || raw.address === null) seen.blocked.push('browser');
    if (seen.hidden) return seen;
    seen.sure = true;
    seen.title = raw.text || null;
    // The address bar has your typing in it, but the page behind it is still the same one.
    const same = raw.typing && last?.window === raw.window && last.text === raw.text;
    seen.url = same ? last.url : addressToUrl(raw.address);
    return seen;
  }
  // Private windows of Firefox end with other words. Other browsers cannot be told apart, so they keep no title.
  const browser = /^(firefox|opera|opera_gx|arc|iexplore|librewolf|zen|tor|duckduckgo)$/.test(exe);
  if (raw.text && (!browser || (exe === 'firefox' && /Mozilla Firefox$/.test(raw.text)))) seen.title = raw.text;
  return seen;
}

// -Command and not a script file, because many computers do not allow PowerShell script files.
const ARGS = ['-NoLogo', '-NoProfile', '-NonInteractive', '-InputFormat', 'None', '-Command', SCRIPT];

// Starting costs a second of work, so if Windows refuses it, do not try again at every look.
const PAUSE = 5 * 60_000;
let helper = null;
let refused = null;

function open(program) {
  const child = spawn(program, ARGS, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  const h = { child, answer: null, last: null, complaint: '', worked: false };
  const end = (why) => {
    if (helper !== h) return;
    helper = null;
    if (!h.worked) refused = { why, until: Date.now() + PAUSE };
    h.answer?.({ error: why });
  };
  child.once('error', (e) => end(e.message));
  child.once('exit', () => end(h.complaint.trim().split('\n')[0] || 'PowerShell stopped'));
  child.stdin.on('error', () => {});
  child.stderr.on('data', (d) => { h.complaint = (h.complaint + d).slice(0, 2000); });
  readline.createInterface({ input: child.stdout }).on('line', (line) => {
    try { h.answer?.(JSON.parse(line)); } catch { h.answer?.({ error: 'unreadable answer from PowerShell' }); }
  });
  // It must never keep the program alive by itself.
  for (const x of [child, child.stdin, child.stdout, child.stderr]) x.unref();
  return h;
}

export function closeWindows() {
  helper?.child.kill();
  helper = null;
  refused = null;
}

export async function sampleWindows({ timeout = 8000, windowTitles = false, steps = false, program = 'powershell.exe' } = {}) {
  if (refused?.until > Date.now()) return { error: refused.why };
  helper ??= open(program);
  const h = helper;
  let timer;
  const raw = await new Promise((resolve) => {
    h.answer = resolve;
    timer = setTimeout(() => { if (helper === h) closeWindows(); resolve({ error: 'timeout' }); }, timeout);
    h.child.stdin.write(`look${windowTitles ? ' titles' : ''}${steps ? ' copies' : ''}\n`);
  });
  clearTimeout(timer);
  h.answer = null;
  if (!raw.error) h.worked = true;
  // It says what went wrong and then ends, so keep the reason it gave.
  else h.complaint ||= raw.error;
  const seen = describe(raw, h.last);
  h.last = seen.url ? { window: raw.window, text: raw.text, url: seen.url } : null;
  return seen;
}
