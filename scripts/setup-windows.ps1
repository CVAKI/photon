# Phot(g)n - Windows setup check. Verifies the tools needed to compile native modules
# (node-pty, better-sqlite3) and installs anything missing. Safe to re-run.
#   npm run setup:win
$ErrorActionPreference = 'Stop'

function Ok($m)   { Write-Host "[ok]      $m" -ForegroundColor Green }
function Miss($m) { Write-Host "[missing] $m" -ForegroundColor Yellow }
function Info($m) { Write-Host "          $m" -ForegroundColor Gray }

Write-Host "`nPhot(g)n setup check`n" -ForegroundColor Cyan

# --- Node ---
if (Get-Command node -ErrorAction SilentlyContinue) { Ok "Node $(node -v)" }
else { Miss "Node.js - install LTS from https://nodejs.org then re-run"; exit 1 }

# --- Python (node-gyp needs it) ---
$py = Get-Command python -ErrorAction SilentlyContinue
if ($py) { Ok "Python $((python --version) 2>&1)" }
else { Miss "Python 3 - install from https://www.python.org/downloads/ (tick 'Add to PATH') then re-run"; exit 1 }

# --- Visual Studio C++ build tools ---
$vswhere = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
function Find-VcTools {
  if (-not (Test-Path $vswhere)) { return $null }
  $p = & $vswhere -products * -latest -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath 2>$null
  if ($p) { return ($p | Select-Object -First 1) }
  return $null
}

$vc = Find-VcTools
if ($vc) {
  Ok "Visual Studio C++ tools: $vc"
  Write-Host "`nAll good. Next: npm install" -ForegroundColor Cyan
  exit 0
}

Miss "Visual Studio C++ build tools ('Desktop development with C++')"
Info "This is a large download (several GB) and shows a Windows admin prompt (UAC)."
$ans = Read-Host "Install now? (y/n)"
if ($ans -notmatch '^[yY]') { Write-Host "Skipped. Re-run this script when ready."; exit 1 }

$workload = '--passive --wait --norestart --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended'

# Case 1: Visual Studio / Build Tools already installed but without the C++ workload -> modify it.
$existing = $null
if (Test-Path $vswhere) { $existing = & $vswhere -products * -latest -property installationPath 2>$null | Select-Object -First 1 }
if ($existing) {
  Info "Found an existing Visual Studio at $existing - adding the C++ workload"
  $setup = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\setup.exe'
  $args = "modify --installPath `"$existing`" $workload"
  Start-Process -FilePath $setup -ArgumentList $args -Verb RunAs -Wait
}
# Case 2: nothing installed -> install Build Tools via winget.
elseif (Get-Command winget -ErrorAction SilentlyContinue) {
  Info "Installing Visual Studio 2022 Build Tools via winget..."
  winget install --id Microsoft.VisualStudio.2022.BuildTools -e --accept-package-agreements --accept-source-agreements --override "$workload"
}
else {
  Miss "winget not found. Download 'Build Tools for Visual Studio' from https://visualstudio.microsoft.com/downloads/ and tick 'Desktop development with C++'."
  exit 1
}

$vc = Find-VcTools
if ($vc) {
  Ok "Visual Studio C++ tools installed: $vc"
  Write-Host "`nDone. Open a NEW terminal, then: npm install" -ForegroundColor Cyan
} else {
  Miss "Install finished but the C++ tools were not detected. Reboot, then run this script again."
  exit 1
}
