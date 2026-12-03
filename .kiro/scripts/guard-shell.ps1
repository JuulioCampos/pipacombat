# Guard for PreToolUse on shell tools.
# Reads hook JSON from stdin; exits 2 (block) when the command matches a dangerous pattern.
$ErrorActionPreference = 'Stop'

try {
    $raw = [Console]::In.ReadToEnd()
    $payload = $raw | ConvertFrom-Json
} catch {
    # Unparseable input: don't block (exit 0)
    exit 0
}

$cmd = ''
if ($payload.tool_input) {
    if ($payload.tool_input.command) { $cmd = [string]$payload.tool_input.command }
    else { $cmd = ($payload.tool_input | ConvertTo-Json -Compress -Depth 5) }
}

# Dangerous patterns (case-insensitive regex)
$blocked = @(
    'Remove-Item\b.*-Recurse',
    '\brm\s+-(r|rf|fr)\b',
    '\brmdir\b.*\/s',
    '\bdel\b.*\/s',     
    '\bformat\s+[a-z]:',
    'git\s+push\b.*(--force|-f\b)',
    'git\s+reset\s+--hard',
    'git\s+clean\s+-[a-z]*f',
    'git\s+branch\s+-D\b',
    '\bdiskpart\b',
    'Stop-Computer|Restart-Computer'
)

foreach ($pattern in $blocked) {
    if ($cmd -match $pattern) {
        [Console]::Error.WriteLine("Blocked by guard-shell hook: command matches '$pattern'. Ask the user for explicit confirmation or use a safer alternative.")
        exit 2
    }
}

exit 0
