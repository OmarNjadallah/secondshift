import path from 'node:path';

// Shell code that saves each command with its time, folder and exit code.
// Commands that start with a space are not saved, as in most shells.

const sh = (s) => `'${s.replace(/'/g, `'\\''`)}'`;

const ZSH = `zmodload zsh/datetime
autoload -Uz add-zsh-hook
_secondshift_preexec() { _ss_cmd=$1; _ss_ts=$EPOCHSECONDS; _ss_dir=$PWD; }
_secondshift_precmd() {
  local code=$?
  [[ -n $_ss_cmd && $_ss_cmd != ' '* ]] &&
    ( umask 077; printf '%s\\x1f%s\\x1f%s\\x1f%s\\x1f%s\\x1e\\n' "$_ss_ts" "$code" "$$" "$_ss_dir" "$_ss_cmd" >> "$_ss_log" )
  _ss_cmd=
}
add-zsh-hook preexec _secondshift_preexec
add-zsh-hook precmd _secondshift_precmd`;

// bash has no preexec, so this reads the newest history entry after each command.
const BASH = `_ss_dir=$PWD
_ss_last=$(HISTTIMEFORMAT= builtin history 1)
_secondshift_prompt() {
  local code=$? entry cmd
  entry=$(HISTTIMEFORMAT= builtin history 1)
  if [[ -n $entry && $entry != "$_ss_last" ]]; then
    _ss_last=$entry
    if [[ $entry =~ ^\\ *[0-9]+[*\\ ]\\ (.*)$ ]]; then
      cmd=\${entry#"\${entry%%[! ]*}"}; cmd=\${cmd#*[0-9][ *] }
      [[ $cmd != ' '* ]] &&
        ( umask 077; printf '%s\\x1f%s\\x1f%s\\x1f%s\\x1f%s\\x1e\\n' "$(date +%s)" "$code" "$$" "$_ss_dir" "$cmd" >> "$_ss_log" )
    fi
  fi
  _ss_dir=$PWD
  return $code
}
PROMPT_COMMAND="_secondshift_prompt\${PROMPT_COMMAND:+;$PROMPT_COMMAND}"`;

const ps = (s) => `'${s.replace(/'/g, "''")}'`;

// Wraps the prompt you already have. PowerShell itself knows when the last command started.
const powershell = (dataDir) => `$global:_ss = @{ Log = ${ps(path.join(dataDir, 'commands.log'))}; Id = [int](Get-History -Count 1).Id; Dir = $PWD.ProviderPath; Prompt = $function:prompt }
function global:prompt {
  $ok = $?; $code = $global:LASTEXITCODE
  $h = Get-History -Count 1
  if ($h -and $h.Id -ne $_ss.Id) {
    $_ss.Id = $h.Id
    if (-not $h.CommandLine.StartsWith(' ')) {
      $exit = if ($ok) { 0 } elseif ($code) { $code } else { 1 }
      $ts = ([DateTimeOffset]$h.StartExecutionTime).ToUnixTimeSeconds()
      $row = ($ts, $exit, "ps-$PID", $_ss.Dir, $h.CommandLine) -join [string][char]31
      # Another window may be writing at the same moment. Losing one row is better than an error on screen.
      try { [IO.File]::AppendAllText($_ss.Log, $row + [char]30 + "\`n") } catch { }
    }
  }
  $_ss.Dir = $PWD.ProviderPath
  $global:LASTEXITCODE = $code
  & $_ss.Prompt
}
`;

/** C:\\Users\\me as Git Bash writes it: /c/Users/me. Its PATH cannot hold a colon inside a folder. */
export const unixPath = (p) => p.replace(/^([A-Za-z]):/, (_, d) => `/${d.toLowerCase()}`).replace(/\\/g, '/');

export function hookScript(shell, folder) {
  if (shell === 'powershell') return powershell(folder);
  const dataDir = process.platform === 'win32' ? unixPath(folder) : folder;
  const body = { zsh: ZSH, bash: BASH }[shell];
  if (!body) throw new Error('the hook supports zsh, bash and powershell. fish already saves the time of each command');
  return `_ss_log=${sh(`${dataDir}/commands.log`)}\nexport PATH=${sh(`${dataDir}/bin`)}:"$PATH"\n${body}\n`;
}

export const hookLine = (shell, node, entry) => (shell === 'powershell'
  ? `Invoke-Expression ((& ${ps(node)} ${ps(entry)} hook powershell) -join "\`n")`
  : `eval "$(${sh(node)} ${sh(entry)} hook ${shell})"`);
