<#
  pob-mcp: one-time setup on Windows (see WINDOWS-SETUP.md).

  Run from the unpacked folder (PowerShell):
    powershell -ExecutionPolicy Bypass -File .\setup-windows.ps1

  Optional parameters:
    -PobPath   <PathOfBuilding checkout>\src   default: clones PoB into %USERPROFILE%\PathOfBuilding
    -LuaJit    <full path to luajit.exe>       default: luajit on PATH, then %LOCALAPPDATA%\LuaJIT\luajit.exe
    -PobBuilds <Path of Building Builds dir>   default: <Documents>\Path of Building\Builds
    -SkipNpm                                   do not run npm ci / npm run build

  The script never reads or prints the trade session value.
#>
param(
  [string]$PobPath = "",
  [string]$LuaJit = "",
  [string]$PobBuilds = "",
  [switch]$SkipNpm
)

$ErrorActionPreference = "Stop"
$Repo = $PSScriptRoot
$Utf8NoBom = New-Object System.Text.UTF8Encoding $false

function Write-Utf8([string]$Path, [string]$Text) { [System.IO.File]::WriteAllText($Path, $Text, $Utf8NoBom) }
function Step([string]$Message) { Write-Host ""; Write-Host "== $Message" -ForegroundColor Cyan }
function Fail([string]$Message) { Write-Host "!! $Message" -ForegroundColor Red; exit 1 }
function JsonStr([string]$s) { return '"' + ($s -replace '\\', '\\' -replace '"', '\"') + '"' }

# Run a native program without PowerShell 5.1 turning its stderr into terminating errors.
function Invoke-Native([string]$Exe, [string[]]$Arguments) {
  $out = [System.IO.Path]::GetTempFileName()
  $err = [System.IO.Path]::GetTempFileName()
  $quoted = $Arguments | ForEach-Object { '"' + $_ + '"' }
  $p = Start-Process -FilePath $Exe -ArgumentList $quoted -NoNewWindow -Wait -PassThru -RedirectStandardOutput $out -RedirectStandardError $err
  $result = [pscustomobject]@{ Code = $p.ExitCode; Out = (Get-Content $out -Raw); Err = (Get-Content $err -Raw) }
  Remove-Item $out, $err -ErrorAction SilentlyContinue
  return $result
}

function Show-LuaJitHelp {
  Write-Host ""
  Write-Host "pob-mcp needs a command-line LuaJIT 2.1 built from July 2026 or later" -ForegroundColor Yellow
  Write-Host "(older ones fail on PoB sources with: '=' expected near '+')." -ForegroundColor Yellow
  Write-Host "Build it once (about 5 minutes):"
  Write-Host "  1. Install 'Build Tools for Visual Studio' with the 'Desktop development with C++' workload."
  Write-Host "  2. Open 'x64 Native Tools Command Prompt for VS' and run:"
  Write-Host "       git clone https://github.com/LuaJIT/LuaJIT.git %LOCALAPPDATA%\LuaJIT-src"
  Write-Host "       cd /d %LOCALAPPDATA%\LuaJIT-src\src"
  Write-Host "       msvcbuild.bat"
  Write-Host "       mkdir %LOCALAPPDATA%\LuaJIT"
  Write-Host "       copy luajit.exe %LOCALAPPDATA%\LuaJIT\"
  Write-Host "       copy lua51.dll %LOCALAPPDATA%\LuaJIT\"
  Write-Host "       xcopy /E /I jit %LOCALAPPDATA%\LuaJIT\lua\jit"
  Write-Host "  3. Rerun this script (or pass -LuaJit <path to luajit.exe>)."
}

Step "Node.js and Git"
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { Fail "Node.js not found. Install Node.js LTS from https://nodejs.org and rerun." }
$nodeVersion = (& node -v).Trim()
if ([int]($nodeVersion.TrimStart('v').Split('.')[0]) -lt 20) { Fail "Node.js $nodeVersion is too old; install version 20 or newer." }
if (-not (Get-Command git -ErrorAction SilentlyContinue)) { Fail "Git not found. Install Git for Windows from https://git-scm.com and rerun." }
Write-Host "node $nodeVersion, $((& git --version).Trim())"

if (-not $SkipNpm) {
  Step "npm ci and npm run build"
  Push-Location $Repo
  try {
    & npm ci
    if ($LASTEXITCODE -ne 0) { Fail "npm ci failed" }
    & npm run build
    if ($LASTEXITCODE -ne 0) { Fail "npm run build failed" }
  } finally { Pop-Location }
}

Step "Path of Building engine (git checkout, used headless by the MCP server)"
if (-not $PobPath) {
  $pobRoot = Join-Path $env:USERPROFILE "PathOfBuilding"
  if (-not (Test-Path (Join-Path $pobRoot "src\HeadlessWrapper.lua"))) {
    Write-Host "Cloning PathOfBuildingCommunity/PathOfBuilding into $pobRoot ..."
    # master = the released PoB (the dev branch may carry unreleased changes)
    & git clone --depth 1 --branch master https://github.com/PathOfBuildingCommunity/PathOfBuilding.git $pobRoot
    if ($LASTEXITCODE -ne 0) { Fail "git clone of PathOfBuilding failed" }
  }
  $PobPath = Join-Path $pobRoot "src"
}
$PobPath = (Resolve-Path $PobPath).Path
if (-not (Test-Path (Join-Path $PobPath "HeadlessWrapper.lua"))) { Fail "HeadlessWrapper.lua not found in $PobPath" }
Write-Host "POB_PATH = $PobPath"

Step "LuaJIT interpreter"
if (-not $LuaJit) {
  $cmd = Get-Command luajit -ErrorAction SilentlyContinue
  if ($cmd) { $LuaJit = $cmd.Source }
  elseif (Test-Path (Join-Path $env:LOCALAPPDATA "LuaJIT\luajit.exe")) { $LuaJit = Join-Path $env:LOCALAPPDATA "LuaJIT\luajit.exe" }
}
if (-not $LuaJit -or -not (Test-Path $LuaJit)) { Write-Host "luajit.exe not found." -ForegroundColor Red; Show-LuaJitHelp; exit 1 }
$LuaJit = (Resolve-Path $LuaJit).Path
$check = Join-Path $env:TEMP "pobmcp-syntax-check.lua"
Write-Utf8 $check "local f, e = loadfile(arg[1]) if not f then io.stderr:write(tostring(e), '\n') os.exit(1) end print('ok')`n"
$r = Invoke-Native $LuaJit @($check, (Join-Path $PobPath "Modules\Main.lua"))
if ($r.Code -ne 0) {
  Write-Host "This luajit cannot compile PoB's Modules\Main.lua: $($r.Err)" -ForegroundColor Red
  Show-LuaJitHelp
  exit 1
}
Write-Host "POB_CMD  = $LuaJit (parses current PoB sources)"

Step "Writing .mcp.json (MCP server 'pob' for Claude Code)"
$nodeExe = (Get-Command node).Source
$launcher = Join-Path $Repo "run-pob-mcp.mjs"
$buildsDir = Join-Path $Repo "builds"
$mcp = @"
{
  "mcpServers": {
    "pob": {
      "command": $(JsonStr $nodeExe),
      "args": [$(JsonStr $launcher)],
      "env": {
        "POB_LUA_ENABLED": "true",
        "POB_CMD": $(JsonStr $LuaJit),
        "POB_PATH": $(JsonStr $PobPath),
        "POB_DIRECTORY": $(JsonStr $buildsDir),
        "POE_TRADE_ENABLED": "true"
      }
    }
  }
}
"@
Write-Utf8 (Join-Path $Repo ".mcp.json") $mcp
Write-Host "written: $(Join-Path $Repo '.mcp.json')"

Step "Trade session file"
$sess = Join-Path $Repo ".poe-session.env"
if (-not (Test-Path $sess)) {
  Write-Utf8 $sess "# Paste your POESESSID cookie value from pathofexile.com after '='. Never share this file.`nPOE_SESSION_ID=`n"
  Write-Host "created $sess - fill in POE_SESSION_ID yourself (see WINDOWS-SETUP.md)"
} else {
  Write-Host "$sess already exists, left untouched"
}

Step "Path of Building builds folder: _agents link and protection"
if (-not $PobBuilds) { $PobBuilds = Join-Path ([Environment]::GetFolderPath('MyDocuments')) "Path of Building\Builds" }
if (Test-Path $PobBuilds) {
  $link = Join-Path $PobBuilds "_agents"
  if (-not (Test-Path $link)) {
    New-Item -ItemType Junction -Path $link -Target $buildsDir | Out-Null
    Write-Host "created junction $link -> $buildsDir"
  } else {
    Write-Host "$link already exists, left as is"
  }
} else {
  Write-Host "PoB builds folder not found: $PobBuilds" -ForegroundColor Yellow
  Write-Host "Install Path of Building Community, start it once, then rerun this script (or pass -PobBuilds)."
}
# Claude Code: agents may not edit the user's own PoB builds (AGENTS.md). Claude Code writes Windows paths as //c/Users/...
$deny = ($PobBuilds -replace '\\', '/')
if ($deny -match '^([A-Za-z]):/(.*)$') { $deny = '//' + $Matches[1].ToLower() + '/' + $Matches[2] }
$claudeDir = Join-Path $Repo ".claude"
if (-not (Test-Path $claudeDir)) { New-Item -ItemType Directory -Path $claudeDir | Out-Null }
$settings = @"
{
  "permissions": {
    "deny": [
      $(JsonStr "Edit($deny/**)"),
      $(JsonStr "Write($deny/**)")
    ]
  }
}
"@
Write-Utf8 (Join-Path $claudeDir "settings.json") $settings
Write-Host "written: .claude\settings.json (deny edits in $PobBuilds)"

Step "Smoke test: load the final Slayer build through the whole chain"
$r = Invoke-Native $nodeExe @((Join-Path $Repo "smoke-test.mjs"))
Write-Host $r.Out
if ($r.Code -ne 0) { Write-Host $r.Err -ForegroundColor Red; Fail "smoke test failed - see WINDOWS-SETUP.md, section 'If something fails'" }

Step "Done"
Write-Host "Next: fill POE_SESSION_ID in .poe-session.env, then open this folder in Claude Code and approve the 'pob' MCP server."
