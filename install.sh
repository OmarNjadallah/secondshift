#!/bin/sh
# Installs or updates the secondshift command on Mac and Linux. Needs Node 20 or newer.
# https://github.com/OmarNjadallah/secondshift
set -eu

fail() {
  echo "secondshift: $1" >&2
  exit 1
}

# Everything is in a function, so a download that stops halfway runs nothing.
main() {
  from="${SECONDSHIFT_FROM:-https://github.com/OmarNjadallah/secondshift/archive/refs/heads/main.tar.gz}"
  command -v node >/dev/null && command -v npm >/dev/null || fail "Install Node 20 or newer first: https://nodejs.org"
  [ "$(node -p 'process.versions.node.split(".")[0]')" -ge 20 ] || fail "This needs Node 20 or newer. You have $(node -v)."

  tmp="$(mktemp -d)"
  trap 'rm -rf "$tmp"' EXIT
  curl -fsSL "$from" -o "$tmp/secondshift.tgz" || fail "Could not download $from"
  npm install --global --no-fund --no-audit "$tmp/secondshift.tgz" ||
    fail "npm could not install it. If it says EACCES, npm's global folder belongs to root: https://docs.npmjs.com/resolving-eacces-permissions-errors-when-installing-packages-globally"
  echo "Done. See what you repeat: secondshift"
}

main
