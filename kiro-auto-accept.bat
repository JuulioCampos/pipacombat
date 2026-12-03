@echo off
rem Uso: kiro-auto-accept.bat [pasta1] [pasta2] ...
rem Sem argumento: confia em todas as pastas dentro de D:\PROJECTS (ate 2 niveis).
set "KIRO_SELF=%~f0"
set "KIRO_TRUST_DIRS="
:args
if "%~1"=="" goto argsdone
set "KIRO_TRUST_DIRS=%KIRO_TRUST_DIRS%%~f1|"
shift
goto args
:argsdone
echo Configurando Kiro IDE 1.x para aplicar edicoes sem pedir Accept...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$s = Get-Content -LiteralPath $env:KIRO_SELF -Raw; $i = $s.IndexOf('#PS' + 'START'); & ([scriptblock]::Create($s.Substring($i)))"
if errorlevel 1 (
  echo Falhou. Veja o erro acima.
  pause
  exit /b 1
)
echo.
echo Pronto. Feche e abra o Kiro, abra um CHAT NOVO e escolha "Accept file changes"
echo ou "Approve for me" no menu de permissao. Backups: *.bak ao lado de cada arquivo.
pause
exit /b 0

#PSSTART
$ErrorActionPreference = 'Stop'

$perm = Join-Path $env:USERPROFILE '.kiro\settings\permissions.yaml'
New-Item -ItemType Directory -Force -Path (Split-Path $perm) | Out-Null
if (Test-Path $perm) { Copy-Item $perm "$perm.bak" -Force }
Set-Content -Path $perm -Encoding ASCII -Value @(
    'rules:'
    '  - capability: all'
    '    effect: allow'
)
Write-Host "OK  $perm"

$set = Join-Path $env:APPDATA 'Kiro\User\settings.json'
New-Item -ItemType Directory -Force -Path (Split-Path $set) | Out-Null
if (Test-Path $set) { Copy-Item $set "$set.bak" -Force; $j = Get-Content $set -Raw } else { $j = '' }
if ([string]::IsNullOrWhiteSpace($j)) { $j = '{}' }

$key = '"kiroAgent.agentAutonomy": "Autopilot"'
$re = '"kiroAgent\.agentAutonomy"\s*:\s*"[^"]*"'
if ($j -match $re) {
    $j = [regex]::Replace($j, $re, $key)
} else {
    $sep = if ($j -match '^\s*\{\s*\}\s*$') { '' } else { ',' }
    $j = ([regex]'\{').Replace($j, "{`n  $key$sep", 1)
}
[IO.File]::WriteAllText($set, $j)
Write-Host "OK  $set"

$dirs = @($env:KIRO_TRUST_DIRS -split '\|' | Where-Object { $_ })
if ($dirs.Count -eq 0) {
    $skip = '^(\.|node_modules$|dist$|build$|out$|bin$|obj$|src$|test$|tests$)'
    $lvl1 = Get-ChildItem 'D:\PROJECTS' -Directory -ErrorAction SilentlyContinue | Where-Object { $_.Name -notmatch $skip }
    $lvl2 = $lvl1 | ForEach-Object { Get-ChildItem $_.FullName -Directory -ErrorAction SilentlyContinue } | Where-Object { $_.Name -notmatch $skip }
    $dirs = @($lvl1 + $lvl2 | ForEach-Object { $_.FullName })
}

foreach ($d in $dirs) {
    $dir = $d.TrimEnd('\', '/')
    $norm = $dir.Replace('\', '/').ToLowerInvariant()
    $sha = [Security.Cryptography.SHA256]::Create().ComputeHash([Text.Encoding]::UTF8.GetBytes($norm))
    $hash = (-join ($sha | ForEach-Object { $_.ToString('x2') })).Substring(0, 16)
    $wsPerm = Join-Path $env:USERPROFILE ".kiro\workspace-roots\$hash\permissions.yaml"
    New-Item -ItemType Directory -Force -Path (Split-Path $wsPerm) | Out-Null
    if (Test-Path $wsPerm) {
        Copy-Item $wsPerm "$wsPerm.bak" -Force
        $y = Get-Content $wsPerm -Raw
        if ($y -match '(?m)^workspaceTrusted\s*:') {
            $y = [regex]::Replace($y, '(?m)^workspaceTrusted\s*:.*$', 'workspaceTrusted: true')
        } else {
            $y = "workspaceTrusted: true`n" + $y
        }
        [IO.File]::WriteAllText($wsPerm, $y)
    } else {
        [IO.File]::WriteAllText($wsPerm, "workspaceTrusted: true`n")
    }
    Write-Host "OK  trust: $dir"
}
exit 0
