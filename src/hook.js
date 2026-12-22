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

export function hookScript(shell, dataDir) {
  const body = { zsh: ZSH, bash: BASH }[shell];
  if (!body) throw new Error('the hook supports zsh and bash. fish already saves the time of each command');
  return `_ss_log=${sh(`${dataDir}/commands.log`)}\nexport PATH=${sh(`${dataDir}/bin`)}:"$PATH"\n${body}\n`;
}

export const hookLine = (shell, node, entry) => `eval "$(${sh(node)} ${sh(entry)} hook ${shell})"`;
