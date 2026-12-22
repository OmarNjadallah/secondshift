# Installs or updates secondshift for this Windows user. No admin rights needed.
# https://github.com/OmarNjadallah/secondshift
& {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue' # the progress bar makes Windows PowerShell download slowly
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

  $base = if ($env:SECONDSHIFT_FROM) { $env:SECONDSHIFT_FROM } else { 'https://github.com/OmarNjadallah/secondshift/releases/latest/download' }
  $file = 'secondshift-windows-x64.exe'
  $tmp = Join-Path ([IO.Path]::GetTempPath()) "secondshift-$([Guid]::NewGuid())"
  New-Item -ItemType Directory $tmp | Out-Null
  try {
    Write-Host "Downloading $file"
    Invoke-WebRequest "$base/$file" -OutFile "$tmp/$file" -UseBasicParsing
    Invoke-WebRequest "$base/SHA256SUMS.txt" -OutFile "$tmp/sums.txt" -UseBasicParsing
    $line = Get-Content "$tmp/sums.txt" | Where-Object { ($_ -split '\s+')[1] -eq $file }
    $got = (Get-FileHash "$tmp/$file" -Algorithm SHA256).Hash
    if (-not $line -or ($line -split '\s+')[0] -ne $got) { throw 'The download does not match its checksum, so nothing was installed.' }

    $setup = Start-Process "$tmp/$file" -ArgumentList '/S' -Wait -PassThru
    if ($setup.ExitCode -ne 0) { throw "The installer stopped with code $($setup.ExitCode)." }
    $app = Join-Path $env:LOCALAPPDATA 'Programs/secondshift/secondshift.exe'
    if (-not (Test-Path $app)) { throw "The installer finished, but $app is missing." }
    Write-Host "Installed $app"
    if (-not $env:SECONDSHIFT_NO_OPEN) { Start-Process $app }
  } finally { Remove-Item $tmp -Recurse -Force }
}
