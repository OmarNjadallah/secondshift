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

/** The same made-up person's whole day, as the watcher would have written it. */
export function demoSpans(now = Date.now()) {
  const spans = [];
  const put = (day, hour, minute, blocks) => {
    let t = new Date(day).setHours(hour, minute, 0, 0);
    for (const [minutes, app, host = null, title = null] of blocks) {
      spans.push({ ts: t, secs: minutes * 60, app, title, host });
      t += minutes * 60_000;
    }
  };
  const web = (minutes, host, title) => [minutes, 'Google Chrome', host, title];
  let n = 0;
  for (let back = 14; back >= 1; back--) {
    const day = new Date(now);
    day.setDate(day.getDate() - back);
    if (day.getDay() % 6 === 0) continue;
    const extra = (n * 7) % 9;
    put(day, 9, 0, [web(24 + extra, 'mail.google.com'), [8, 'Slack'], web(6, 'linear.app')]);
    put(day, 9, 45, [[14, 'Visual Studio Code'], [2, 'Slack'], [11 + extra, 'Visual Studio Code'], web(3, 'mail.google.com'), [16, 'Visual Studio Code'], web(12, 'stackoverflow.com'), [2, 'Slack'], [25, 'iTerm2'], web(2, 'claude.ai')]);
    put(day, 11, 30, [[30, 'zoom.us']]);
    // Copying orders from email to a sheet, a few minutes at a time.
    put(day, 12, 5, Array.from({ length: 7 }, (_, i) => (i % 2 ? web(2, 'docs.google.com', 'Orders - Google Sheets') : web(2, 'mail.google.com'))));
    put(day, 13, 30, [web(28 + extra, 'docs.google.com', 'Proposal - Google Docs'), web(22, 'competitor.example'), web(14, 'docs.google.com', 'Budget - Google Sheets')]);
    put(day, 15, 0, [[22, 'Visual Studio Code'], web(2, 'mail.google.com'), [26, 'Visual Studio Code'], [12, 'Slack'], web(10 + extra, 'youtube.com'), web(18, 'app.hubspot.com')]);
    n++;
  }
  return spans;
}
