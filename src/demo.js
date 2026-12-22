// A made-up developer's fortnight, written as a real zsh history file so the demo uses the same code as you do.

const MORNING = ['cd ~/code/shop', 'git checkout main', 'git pull', 'npm install', 'docker compose up -d', 'npm run dev'];
const BRANCHES = ['fix-cart-total', 'add-search', 'faster-login', 'invoice-pdf', 'dark-mode', 'retry-emails', 'tidy-api',
  'new-onboarding', 'fix-rounding', 'image-upload'];
const ODD = ['git log --oneline', 'cat package.json', 'npm outdated', 'grep -rn TODO src', 'node scripts/seed.js',
  'docker ps', 'du -sh node_modules', 'git stash', 'git stash pop', 'curl localhost:3000/health'];

export function demoHistory(now = Date.now()) {
  const lines = [];
  const at = (day, hour, minute, commands, gap = 25) => {
    const start = new Date(day);
    start.setHours(hour, minute, 0, 0);
    commands.forEach((c, i) => lines.push([Math.floor(start / 1000) + i * gap, c]));
  };
  let n = 0;
  for (let back = 14; back >= 1; back--) {
    const day = new Date(now);
    day.setDate(day.getDate() - back);
    if (day.getDay() % 6 === 0) continue;
    const branch = BRANCHES[n % BRANCHES.length];
    at(day, 9, 2 + ((n * 7) % 13), MORNING);
    at(day, 10, 15 + n, [`git switch -c ${branch}`, ODD[n % ODD.length], ODD[(n * 3 + 1) % ODD.length], 'vim src/index.js']);
    at(day, 12, 10 + n, ['npm run lint', 'npm test', 'git add -A', `git commit -m "${branch.replace(/-/g, ' ')}"`, `git push -u origin ${branch}`], 40);
    if (n % 2 === 0) at(day, 15, 5 + n, ['npm run lint', 'npm test', 'git add -A', `git commit -m "address review on ${branch}"`, `git push -u origin ${branch}`], 40);
    if (n % 3 !== 1) at(day, 16, 30 + n, [ODD[(n * 7 + 2) % ODD.length], 'npm run build', 'docker build -t shop .', 'kubectl rollout restart deploy/shop', 'kubectl get pods'], 50);
    at(day, 17, 40 + (n % 9), ['git fetch --all', 'gh pr list', 'gh run list --limit 5'], 12);
    n++;
  }
  return lines.map(([ts, c]) => `: ${ts}:0;${c}`).join('\n').concat('\n');
}

/** A made-up owner of a small company, as the watcher would have written their days. */
export function demoSpans(now = Date.now()) {
  const spans = [];
  const put = (day, hour, minute, blocks) => {
    let t = new Date(day).setHours(hour, minute, 0, 0);
    for (const [minutes, app, host = null, title = null, step = '', copied = false] of blocks) {
      spans.push({ ts: t, secs: minutes * 60, app, title, host, step, ...(copied && { copied }) });
      t += minutes * 60_000;
    }
  };
  const web = (minutes, host, title, step, copied) => [minutes, 'Google Chrome', host, title, step, copied];
  const mail = (minutes, copied) => web(minutes, 'mail.google.com', null, 'inbox', copied);
  const orders = (minutes) => web(minutes, 'docs.google.com', 'Orders - Google Sheets', 'spreadsheet');
  let n = 0;
  for (let back = 14; back >= 1; back--) {
    const day = new Date(now);
    day.setDate(day.getDate() - back);
    if (day.getDay() % 6 === 0) continue;
    const extra = (n * 7) % 9;
    put(day, 8, 40, [mail(26 + extra), [9, 'WhatsApp'], web(7, 'calendar.google.com')]);
    // Copying orders from email to a sheet, a few minutes at a time.
    put(day, 9, 30, Array.from({ length: 9 }, (_, i) => (i % 2 ? orders(3) : mail(2, i < 8))));
    put(day, 10, 5, [web(16 + extra, 'app.hubspot.com'), mail(4), web(12, 'app.hubspot.com'), [3, 'WhatsApp'], web(10, 'app.hubspot.com')]);
    put(day, 11, 15, [[35, 'zoom.us']]);
    put(day, 12, 0, [web(18, 'qbo.intuit.com'), mail(3, true), web(14 + extra, 'qbo.intuit.com', null, 'new invoice'), orders(4), web(9, 'qbo.intuit.com')]);
    put(day, 14, 0, [web(24, 'docs.google.com', 'Proposal - Google Docs'), web(15, 'supplier.example'), web(12 + extra, 'docs.google.com', 'Proposal - Google Docs')]);
    put(day, 15, 15, [mail(18), [6, 'WhatsApp'], web(5, 'chatgpt.com'), web(14, 'business.facebook.com'), web(10 + extra, 'youtube.com')]);
    if (n % 3 === 0) put(day, 16, 30, [web(28, 'workable.com'), mail(6)]);
    n++;
  }
  return spans;
}

/** A made-up team's pull requests, in the shape GitHub answers with, so the demo uses the same code as you do. */
export function demoFlow(now = Date.now()) {
  const TEAM = ['ana', 'ben', 'chidi', 'dina'];
  const iso = (t) => new Date(t).toISOString();
  const hour = 3_600_000;
  const items = Array.from({ length: 24 }, (_, n) => {
    const login = TEAM[n % 4];
    const reviewer = login === 'ana' || n % 5 === 0 ? TEAM[(n + 1) % 4] : 'ana';
    const start = now - (60 - n * 2) * 24 * hour;
    const opened = start + (5 + (n * 7) % 11) * hour;
    const first = opened + (14 + (n * 5) % 23) * hour;
    const back = n % 5 < 2;
    const approved = first + (back ? 9 + n % 6 : 0) * hour;
    const merged = approved + (2 + (n * 3) % 9) * hour;
    const review = (ts, state) => ({ event: 'reviewed', user: { login: reviewer }, submitted_at: iso(ts), state });
    return {
      pull: { number: n + 1, user: { login }, created_at: iso(opened), merged_at: iso(merged) },
      events: [{ event: 'committed', author: { date: iso(start) } }, ...(back ? [review(first, 'changes_requested')] : []), review(approved, 'approved')],
    };
  });
  const releases = [46, 32, 18, 4].map((days) => ({ published_at: iso(now - days * 24 * hour) }));
  return { name: 'a made-up team', items, releases, bots: 6 };
}

/** Items as an agent would bring them from four connected apps: requests, tickets, orders and rows. */
export function demoItems(now = Date.now()) {
  const ASKS = ['the export button does nothing on Safari', 'invoice totals are wrong when a coupon is used', 'can we add Arabic to the checkout page',
    'password reset emails arrive twice', 'search is slow for the big catalogue', 'the mobile menu covers the logo', 'photos upload sideways from iPhone',
    'customers cannot change their delivery address', 'the weekly summary shows last month', 'dark mode hides the save button'];
  const TITLES = ['Export button does nothing on Safari', 'Invoice totals wrong with coupon used', 'Add Arabic to checkout page', 'Password reset emails arrive twice',
    'Slow search in big catalogue', 'Mobile menu covers logo', 'iPhone photos upload sideways', 'Let customers change delivery address', 'Weekly summary shows last month', 'Save button hidden in dark mode'];
  const items = [];
  const hour = 3_600_000;
  ASKS.forEach((ask, i) => {
    const at = now - (13 - i) * 24 * hour;
    items.push({ app: 'slack', kind: 'message', id: `m${i}`, at, by: 'other', thread: `dm${i}`, text: `hey, ${ask}, could you take a look?` });
    items.push({ app: 'linear', kind: 'ticket', id: `SHOP-${140 + i}`, at: at + (1 + (i % 4)) * hour, by: 'me', text: TITLES[i] });
    if (i % 5) items.push({ app: 'slack', kind: 'message', id: `r${i}`, at: at + (5 + i) * hour, by: 'me', thread: `dm${i}`, text: `SHOP-${140 + i} is filed` });
  });
  for (let i = 0; i < 7; i++) {
    const at = now - (12 - i) * 24 * hour + 2 * hour;
    items.push({ app: 'gmail', kind: 'email', id: `e${i}`, at, by: 'other', thread: `o${i}`, text: `Order ${48210 + i * 7} from Customer ${i}, please confirm` });
    items.push({ app: 'sheets', kind: 'row', id: `row ${i + 2}`, at: at + hour, by: 'me', text: `${48210 + i * 7} | Customer ${i} | new` });
  }
  return items;
}
