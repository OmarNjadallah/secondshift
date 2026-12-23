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
  /^(sudo|doas)\b/, /^(rm|rmdir|unlink|dd|mkfs\S*|shred|truncate|kill|killall|pkill|shutdown|reboot|dropdb|dropuser)(\s|$)/,
  /^git push\b.*(\s-\w*[fd]|--force|--delete|--mirror|--prune|\s:|\s\+)/, /^git (reset\b.*--hard|clean\b|filter-branch|filter-repo)/,
  /^git (branch\b.*\s(-\w*[dD]|--delete)\b|tag\b.*\s(-d|--delete)\b|worktree remove|checkout\b.*\s--(\s|$)|checkout \.|restore\b|stash (drop|clear))/,
  /^(kubectl|oc|helm|gcloud|gsutil|aws|az|gh|docker|podman|heroku|fly|flyctl|vercel|netlify|firebase|wrangler|supabase|railway)\b.*\b(delete|destroy|(?<!--)rm|rb|rmi|prune|remove|terminate\S*|uninstall|down)\b/,
  /^docker[ -]compose .*\bdown\b/, /^(rsync|aws)\b.*\s--(delete|remove-source-files)/,
  /^(terraform|tofu|pulumi)\b.*\b(apply|destroy|up)\b/,
  /^git push\b.*\s(heroku|dokku|prod|production)(\s|$)/,
  // Publishing: a package, an image, a release, or a site other people see.
  /^(npm|pnpm|yarn|bun|deno|cargo|twine|gem|poetry|uv|hatch|flit|changeset|lerna|vsce|ovsx|mvn|dotnet|goreleaser|semantic-release)\b(?!(\s+-\S+)*\s+(install|add|i|why|info|view)\s).*\b(publish|unpublish|upload|push|deploy|yank)\b/,
  /^(goreleaser|semantic-release)\b.*\brelease\b/, /^(docker|podman)\b.*(\bpush\b|\s--push\b)/, /^gh release (create|edit|upload)\b/, /^eas (submit|update)\b/,
  /^(vercel|netlify|heroku|fly|flyctl|firebase|wrangler|serverless|sls|cdk|sam|amplify|gcloud|railway|surge|gh-pages|cap|kamal)\b.*\b(deploy|publish|promote|rollback|remove|destroy|delete)\b/,
  /^(vercel|netlify)\b.*\s--prod\b/, /^railway up\b/, /^(surge|gh-pages|semantic-release)(\s|$)/,
  // Whatever a project's own task is called, these names say what it does.
  /^(npm|pnpm|yarn|bun|make|just|task|rake|composer|gradle|\.?gradlew)\b(?!(\s+-\S+)*\s+(install|add|i|why|info|view)\s).*(\s|:)(deploy|publish|release)(?![\w.\/=])/,
  // Data.
  /\b(drop (table|database|schema)|truncate table|delete from)\b/i, /^redis-cli\b.*\bflush(all|db)\b/i,
  /^(rails|rake|prisma|supabase|php|artisan|sequelize|knex)\b.*\b(db:(drop|reset|purge|wipe)|db:schema:load|migrate[: ](reset|fresh)|db (reset|drop))\b/,
  /^prisma db push\b.*--(force-reset|accept-data-loss)/,
  /^(curl|gh api|https?|xh)\b.*(\s(-X|--request|--method)[= ]?\s*["']?|\s)DELETE\b/, /^crontab\b.*\s-\w*r/,
  /^(find|fd)\b.*\s(-delete|-exec(dir)?|-ok(dir)?)\b/,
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

// Words that only start another command, so what follows is what counts.
const SHELL_WORDS = /^(do|then|else|elif|if|while|until|!|\{|\()$/;
const RUNNERS = /^(xargs|parallel|npx|bunx|pnpx|uvx|pipx|pnpm|yarn|bun|bundle|poetry|uv|timeout|gtimeout|nice|ionice|caffeinate|env|dotenv|php|ssh)$/;
const EVALS = /^(ba|z|da|k)?sh$|^(eval|ssh|fish|xargs|parallel)$/;

/** Is there a deleting or publishing command in here, also behind another program, in quotes or in a loop? */
function isDanger(command, deep = 0) {
  if (deep > 3) return true;
  if (/\brm\s+-\w*[rf]/i.test(command)) return true;
  return simpleCommands(tokenize(command)).some((raw) => {
    const words = raw.flatMap((w) => (/^[({]+./.test(w) ? [w.replace(/^[({]+/, '')] : [w]));
    while (words.length > 1 && SHELL_WORDS.test(words[0])) words.shift();
    const line = plainLine(words);
    if (DANGER.some((r) => r.test(line))) return true;
    const rest = line.split(' ');
    // xargs -n 1 rm, npx prisma migrate reset: which words are options differs, so try every start.
    if (RUNNERS.test(rest[0]) && rest.some((_, i) => i && DANGER.some((r) => r.test(plainLine(rest.slice(i)))))) return true;
    const inside = [];
    if (EVALS.test(rest[0])) inside.push(...words.filter((w) => /^["']/.test(w)).map((w) => w.slice(1, -1)));
    for (const w of words) {
      if (w.startsWith("'")) continue;
      for (const m of w.matchAll(/\$\((.*)\)|`([^`]*)`/gs)) inside.push(m[1] ?? m[2]);
    }
    return inside.some((c) => c.trim() && isDanger(c, deep + 1));
  });
}

/** "reads" only looks, "changes" alters something, "danger" may destroy or publish. */
export function riskOf(command) {
  const tokens = tokenize(command);
  const lines = simpleCommands(tokens).map(plainLine);
  if (isDanger(command)) return 'danger';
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
  // fish sets a variable with a space, not an equals sign.
  /(^|[;&|]\s*)set\s+(-\S+\s+)+\w*(password|passwd|passphrase|secret|token|credential|_pass|_pwd|_key|_dsn)\s+["']?[^\s"'$(]/i,
  /\b(mongosh?|mongodump|mongorestore|mongoexport|mongoimport|twine|sqlcmd)\b.*\s-p\s*["']?[^\s"'$-]/i,
  /\bldap(search|modify|add|delete|whoami|passwd)\b.*\s-w\s*["']?[^\s"'$-]/, /\bsmbclient\b.*\s(-U|--user)[= ]?\s*\S+%\S/,
  /(^|\s)https?\s+(\S+\s+)*(-a|--auth[= ])\s*["']?[^\s:]+:[^\s]/, /\bkeytool\b.*\s-\w*(store|key)pass(wd)?\s+["']?[^\s"'$]/,
  /\bmachine\s+\S+\s+login\s+\S+\s+password\s+\S/, /\bansible-vault encrypt_string\b/,
  /\bsecurity (add|set)-\S+.*\s-[wp]\s*["']?[^\s"'$-]/, /\b(fly|flyctl) secrets set\b/,
  /\bkubectl create secret\b.*--from-literal/, /\bgh secret set\b.*\s(-b|--body)\b/, /\bvault (kv put|write)\b/,
];
export const hasSecret = (command) => SECRETS.some((r) => r.test(command));
