// Just enough shell parsing to compare commands and judge how risky they are.

const OPERATORS = ['&&', '||', '>>', '<<', '2>', '&>', '|', ';', '&', '>', '<'];
const SEPARATORS = new Set(['&&', '||', '|', ';', '&']);

/** Split a command into raw tokens. Quotes are kept, so joining with spaces gives runnable shell. */
export function tokenize(command) {
  const tokens = [];
  let current = '';
  let quote = null;
  let depth = 0;
  const flush = () => { if (current) tokens.push(current); current = ''; };

  for (let i = 0; i < command.length; i++) {
    const c = command[i];
    if (quote) {
      current += c;
      if (c === '\\' && quote === '"') current += command[++i] ?? '';
      else if (c === quote) quote = null;
      continue;
    }
    if (c === '\\') { current += c + (command[++i] ?? ''); continue; }
    if (c === "'" || c === '"' || c === '`') { quote = c; current += c; continue; }
    if (c === '$' && command[i + 1] === '(') { depth++; current += '$('; i++; continue; }
    if (depth) {
      if (c === '(') depth++;
      if (c === ')') depth--;
      current += c;
      continue;
    }
    if (/\s/.test(c)) { flush(); continue; }
    const op = OPERATORS.find((o) => command.startsWith(o, i));
    // "2>" is only a redirect at the start of a word: "file2>x" is not one.
    if (op && !(op === '2>' && current)) {
      flush();
      if ((op.endsWith('>')) && command[i + op.length] === '&') {
        const dup = /^\S+/.exec(command.slice(i))[0].replace(/[;|].*$/, '');
        tokens.push(dup);
        i += dup.length - 1;
      } else {
        tokens.push(op);
        i += op.length - 1;
      }
      continue;
    }
    current += c;
  }
  flush();
  return tokens;
}

/** The simple commands inside a line: "a | b && c" gives three. */
export function simpleCommands(tokens) {
  const out = [[]];
  for (const t of tokens) {
    if (SEPARATORS.has(t)) out.push([]);
    else out.at(-1).push(t);
  }
  return out
    .map((words) => {
      const start = words.findIndex((w) => !/^[A-Za-z_]\w*=/.test(w));
      return start === -1 ? [] : words.slice(start);
    })
    .filter((words) => words.length);
}

const INTERACTIVE = new Set([
  'vim', 'vi', 'nvim', 'nano', 'emacs', 'less', 'more', 'man', 'top', 'htop', 'btop', 'ssh', 'tmux',
  'screen', 'fzf', 'lazygit', 'claude', 'codex', 'gemini', 'psql', 'mysql', 'sqlite3', 'redis-cli',
]);
const REPLS = new Set(['python', 'python3', 'node', 'irb', 'bash', 'zsh', 'fish', 'sh']);

/** Commands that need a person at the keyboard. */
export function isInteractive(tokens) {
  return simpleCommands(tokens).some((w) =>
    INTERACTIVE.has(w[0]) ||
    (REPLS.has(w[0]) && w.length === 1) ||
    (w[0] === 'git' && (w.includes('-p') || w.includes('-i') || w.includes('--patch') ||
      (w[1] === 'commit' && !w.some((x) => /^-[a-z]*m/.test(x) || x === '--no-edit' || x.startsWith('--message'))))));
}

/** Commands that keep running until stopped, so nothing can follow them in a script. */
export function isLongRunning(tokens) {
  return simpleCommands(tokens).some((w) => {
    const line = w.join(' ');
    return /^(npm|pnpm|yarn|bun)( run)? (dev|start|serve|watch)\b/.test(line) ||
      /^docker[ -]compose .*\bup\b(?!.*(\s-d\b|--detach))/.test(line) ||
      /^(tail|kubectl logs|docker logs|journalctl)\b.*\s(-\w*f|--follow)\b/.test(line) ||
      /^(watch|ngrok|http-server|vite|nodemon)\b/.test(line) || /\s--watch\b/.test(line) ||
      /\b(runserver|http\.server)\b/.test(line);
  });
}

const DANGER = [
  /^sudo\b/, /^(rm|rmdir|dd|mkfs\S*|shred|truncate|kill|killall|pkill|shutdown|reboot)\b/,
  /^git push\b.*(\s-f\b|--force|--delete|--mirror|\s:|\s\+)/, /^git (reset\b.*--hard|clean\b|filter-branch|filter-repo)/,
  /^git (branch\b.*\s-D\b|checkout\b.*\s--(\s|$)|checkout \.|restore\b|stash (drop|clear))/,
  /^(kubectl|helm|gcloud|aws|az|gh|docker|heroku|fly|flyctl|vercel|netlify)\b.*\b(delete|destroy|rm|rmi|prune|remove|terminate\S*|uninstall|down|--prod)\b/,
  /^docker[ -]compose .*\bdown\b/,
  /^(terraform|tofu|pulumi)\b.*\b(apply|destroy|up)\b/, /^(npm|pnpm|yarn|cargo|twine|gem)\b.*\b(publish|upload|push)\b/,
  /\b(drop (table|database|schema)|truncate table|delete from)\b/i, /^(find)\b.*\s(-delete|-exec)\b/,
];
const READS = [
  /^git (status|log|diff|show|fetch|blame|rev-parse|describe|shortlog|remote -v|branch( -[avr]+)*$)/,
  /^(ls|pwd|cat|head|tail|grep|rg|wc|sort|uniq|cut|jq|date|whoami|df|du|ps|uptime|which|echo|tree|stat|file|diff|cd)\b/,
  /^gh (pr|issue|run|repo|release) (list|view|status|checks|diff)\b/,
  /^kubectl (get|describe|logs|top)\b/, /^docker (ps|images|logs|stats --no-stream|inspect)\b/,
  /^docker[ -]compose (ps|logs)\b/, /^(npm|pnpm|yarn) (outdated|ls|list|audit$)/, /^brew (outdated|list|info)\b/,
  /^(terraform|tofu) (plan|show|output)\b/,
];

/** Undo spellings that would hide the real command: /bin/rm, \\rm, command rm, git -C dir push. */
function plainLine(words) {
  const skip = words.findIndex((w) => !['command', 'time', 'nohup', 'env', 'exec', 'builtin'].includes(w) && !/^\w+=/.test(w));
  const w = words.slice(Math.max(skip, 0));
  const line = [w[0].replace(/^\\/, '').split('/').pop(), ...w.slice(1)].join(' ');
  return line.replace(/^git( -[Cc] \S+)+/, 'git');
}

/** "reads" only looks, "changes" alters something, "danger" may destroy or publish. */
export function riskOf(command) {
  const tokens = tokenize(command);
  const lines = simpleCommands(tokens).map(plainLine);
  // Also catches it inside quotes, find or xargs, where the first word hides it.
  if (/\brm\s+-\w*[rf]/i.test(command) || lines.some((l) => DANGER.some((r) => r.test(l)))) return 'danger';
  if (/\$\(|`|<\(|\bxargs\b/.test(command)) return 'changes';
  // Any redirect to a file writes; "2>&1" and /dev/null do not.
  const writes = tokens.some((t, i) => /^(\d|&)?>>?$/.test(t) && tokens[i + 1] !== '/dev/null');
  if (writes) return 'changes';
  return lines.length && lines.every((l) => READS.some((r) => r.test(l)) && !/\s(-o|--output|--fix)\b/.test(l))
    ? 'reads' : 'changes';
}

export const worstRisk = (risks) => ['danger', 'changes', 'reads'].find((r) => risks.includes(r)) ?? 'reads';

const SECRETS = [
  /\b(gh[pousr]_|github_pat_|sk-|sk_live_|rk_live_|xox[abprs]-|glpat-|npm_|AKIA|ASIA|AIza)[\w-]{8,}/,
  /\beyJ[\w-]{10,}\.[\w-]{10,}/, /-----BEGIN/,
  /\b[\w-]*(password|passwd|secret|token|api[_-]?key|access[_-]?key|credential)[\w-]*\s*[=:]\s*["']?[^\s"'$]{4,}/i,
  /--?(password|passwd|token|secret|api-key)[= ]["']?[^\s"'$-]/i,
  /\bauthorization:\s*\S+/i, /\/\/[^\s/:@]+:[^\s/@]+@/, /\s-u\s*["']?[^\s:]+:[^\s]+/,
  /\bmysql\w*\b.*\s-p\S+/, /\bsshpass\b/, /\bhf_\w{20,}/,
  // Short values and short names, but only where a shell sets a variable: PGPASSWORD=abc, DB_PASS=abc.
  /(^|\s)\w*(password|passwd|secret|token|credential)\w*=["']?[^\s"'$]/i,
  /(^|\s)(\w*_)?(pass|passphrase|pwd|key|dsn)=["']?[^\s"'$]/i,
  // Programs with their own spelling for "here is the password".
  /\b(docker|podman|nerdctl|helm|oc|az|crane)\s+(\S+\s+)*login\b.*\s-p\s*["']?[^\s"'$-]/, /\bcurl\b.*\s--user[= ]\s*["']?[^\s:]+:[^\s]/, /\bredis-cli\b.*\s-a\s/,
  /\b(un)?zip\b.*\s-P\s*\S/, /\bhtpasswd\b.*\s-\w*b/, /\bopenssl\b.*\s(-k\s|-pass(in|out)?\s+pass:)/,
  /\b(echo|printf)\b.*\|.*(--password-stdin|--with-token|\bsudo\s+(-\S+\s+)*-S\b)/,
  /\baws configure set \S*(secret|key|token)\S*\s+\S/, /_(authToken|password)\s+\S/,
  /\bkubectl create secret\b.*--from-literal/, /\bgh secret set\b.*\s(-b|--body)\b/, /\bvault (kv put|write)\b/,
];
export const hasSecret = (command) => SECRETS.some((r) => r.test(command));
