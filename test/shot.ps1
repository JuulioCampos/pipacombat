param([string]$Url = 'http://localhost:8080/', [string]$Out = "$env:TEMP\pipa1.png", [int]$Wait = 8000)
$edge = 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
Remove-Item $Out -ErrorAction SilentlyContinue
$prof = Join-Path $env:TEMP 'edgeprof'
$argList = @(
  '--headless=new', '--enable-unsafe-swiftshader', '--use-angle=swiftshader',
  '--window-size=1280,720', '--hide-scrollbars', "--user-data-dir=$prof",
  "--timeout=$Wait", "--screenshot=$Out", $Url
)
$p = Start-Process $edge -ArgumentList $argList -PassThru
$p | Wait-Process -Timeout 60 -ErrorAction SilentlyContinue
if (-not $p.HasExited) { $p | Stop-Process -Force }
Test-Path $Out
