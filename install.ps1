# nod installer for Windows. No admin rights. Brings its own Node.js when there is none (or it is old).
#   powershell -ExecutionPolicy Bypass -File install.ps1
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
$dir = if ($env:NOD_DIR) { $env:NOD_DIR } else { Join-Path $env:USERPROFILE ".nod" }
function Good($n) { if (-not $n -or -not (Test-Path -LiteralPath $n)) { return $false }; [int]((& $n --version) -replace '^v(\d+).*', '$1') -ge 22 }
$node = (Get-Command node.exe -ErrorAction SilentlyContinue).Source
if (-not (Good $node)) {
  $node = Join-Path $dir "node\node.exe"
  if (-not (Good $node)) {
    $arch = if ($env:PROCESSOR_ARCHITECTURE -eq "ARM64") { "arm64" } else { "x64" }
    $base = "https://nodejs.org/dist/latest-v24.x"
    $tmp = Join-Path ([IO.Path]::GetTempPath()) ("nod-" + [Guid]::NewGuid()); New-Item -ItemType Directory $tmp | Out-Null
    try {
      [Net.ServicePointManager]::SecurityProtocol = "Tls12"
      Invoke-WebRequest -UseBasicParsing "$base/SHASUMS256.txt" -OutFile "$tmp\sums"
      $line = Get-Content "$tmp\sums" | Where-Object { $_ -match "node-v[\d.]+-win-$arch\.zip$" } | Select-Object -First 1
      $want, $file = $line -split "\s+"
      Write-Output "downloading Node.js ($file)"
      Invoke-WebRequest -UseBasicParsing "$base/$file" -OutFile "$tmp\$file"
      if ((Get-FileHash "$tmp\$file" -Algorithm SHA256).Hash -ne $want) { Write-Output "The Node.js download was damaged. Run this again."; exit 3 }
      Expand-Archive -LiteralPath "$tmp\$file" -DestinationPath $tmp
      New-Item -ItemType Directory -Force $dir | Out-Null
      $to = Join-Path $dir "node"; if (Test-Path -LiteralPath $to) { Remove-Item -Recurse -Force -LiteralPath $to }
      Move-Item -LiteralPath (Join-Path $tmp ($file -replace '\.zip$', '')) -Destination $to
    } catch { Write-Output "Could not download Node.js ($($_.Exception.Message)). Check the internet connection, then run this again."; exit 3 }
    finally { Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue }
  }
}
& $node (Join-Path $PSScriptRoot "cli\nod.mjs") install
exit $LASTEXITCODE
