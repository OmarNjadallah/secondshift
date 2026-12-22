#!/bin/sh
# Installs or updates secondshift. https://github.com/OmarNjadallah/secondshift
#   Mac:    the app, in /Applications (or ~/Applications if that is not writable)
#   Linux:  the terminal version, which needs Node 20 or newer
# Add --cli to get the terminal version on a Mac.
set -eu

# Everything is in a function, so a download that stops halfway runs nothing.
main() {
  base="${SECONDSHIFT_FROM:-https://github.com/OmarNjadallah/secondshift/releases/latest/download}"
  system="$(uname -s)"
  case "$system" in
    Darwin | Linux) ;;
    *) fail "On Windows, use install.ps1. See the README." ;;
  esac
  cli=0
  [ "$system" = Linux ] && cli=1
  [ "${1:-}" = --cli ] && cli=1

  if [ "$cli" = 1 ]; then
    command -v node >/dev/null && command -v npm >/dev/null || fail "The terminal version needs Node 20 or newer: https://nodejs.org"
    [ "$(node -p 'process.versions.node.split(".")[0]')" -ge 20 ] || fail "This needs Node 20 or newer. You have $(node -v)."
    file=secondshift-cli.tgz
  else
    # A terminal running under Rosetta says x86_64 on Apple silicon.
    if [ "$(uname -m)" = arm64 ] || [ "$(sysctl -n hw.optional.arm64 2>/dev/null || echo 0)" = 1 ]; then arch=arm64; else arch=x64; fi
    file="secondshift-mac-$arch.zip"
  fi

  tmp="$(mktemp -d)"
  trap 'rm -rf "$tmp"' EXIT
  echo "Downloading $file"
  curl -fsSL "$base/$file" -o "$tmp/$file" || fail "Could not download $base/$file"
  curl -fsSL "$base/SHA256SUMS.txt" -o "$tmp/sums" || fail "Could not download the checksums."
  want="$(awk -v f="$file" '$2 == f { print $1 }' "$tmp/sums")"
  if command -v shasum >/dev/null; then got="$(shasum -a 256 "$tmp/$file")"; else got="$(sha256sum "$tmp/$file")"; fi
  [ -n "$want" ] && [ "${got%% *}" = "$want" ] || fail "The download does not match its checksum, so nothing was installed."

  if [ "$cli" = 1 ]; then
    npm install -g "$tmp/$file" || fail "npm could not install it."
    echo "Done. Try: secondshift report"
    return
  fi

  ditto -x -k "$tmp/$file" "$tmp/app"
  [ -d "$tmp/app/secondshift.app" ] || fail "The download does not hold the app."
  apps="${SECONDSHIFT_APPS:-/Applications}"
  [ -w "$apps" ] || apps="$HOME/Applications"
  mkdir -p "$apps"
  # Quit an older copy before replacing it.
  pkill -x secondshift 2>/dev/null && sleep 2 || true
  rm -rf "$apps/secondshift.app"
  mv "$tmp/app/secondshift.app" "$apps/"
  echo "Installed $apps/secondshift.app"
  [ -n "${SECONDSHIFT_NO_OPEN:-}" ] || open "$apps/secondshift.app"
}

fail() {
  echo "secondshift: $1" >&2
  exit 1
}

main "$@"
