# Installs or updates the secondshift command on Windows. Needs Node 20 or newer.
# https://github.com/OmarNjadallah/secondshift
& {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue' # the progress bar makes Windows PowerShell download slowly
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

  $from = if ($env:SECONDSHIFT_FROM) { $env:SECONDSHIFT_FROM } else { 'https://github.com/OmarNjadallah/secondshift/archive/refs/heads/main.tar.gz' }
  if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw 'Install Node 20 or newer first: https://nodejs.org' }
  if ([int](node -p 'process.versions.node.split(String.fromCharCode(46))[0]') -lt 20) { throw "This needs Node 20 or newer. You have $(node -v)." }

  $tmp = Join-Path ([IO.Path]::GetTempPath()) "secondshift-$([Guid]::NewGuid())"
  New-Item -ItemType Directory $tmp | Out-Null
  try {
    Invoke-WebRequest $from -OutFile "$tmp/secondshift.tgz" -UseBasicParsing
    # npm.cmd, because many PCs do not allow npm.ps1 to run.
    $npm = if (Get-Command npm.cmd -ErrorAction SilentlyContinue) { 'npm.cmd' } else { 'npm' }
    & $npm install --global --no-fund --no-audit "$tmp/secondshift.tgz"
    if ($LASTEXITCODE -ne 0) { throw 'npm could not install it.' }
    Write-Host 'Done. See what you repeat: secondshift.cmd'
  } finally { Remove-Item $tmp -Recurse -Force }
}
