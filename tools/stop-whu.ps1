$ErrorActionPreference = "SilentlyContinue"

$port = 4173
$shutdownUrl = "http://127.0.0.1:$port/api/shutdown"
$taskkillPath = Join-Path $env:SystemRoot "System32\taskkill.exe"

function Get-WhuListenerProcessIds {
    $processIds = @()

    if (Get-Command Get-NetTCPConnection -ErrorAction SilentlyContinue) {
        $processIds = @(
            Get-NetTCPConnection `
                -LocalPort $port `
                -State Listen `
                -ErrorAction SilentlyContinue |
            ForEach-Object {
                [int]$_.OwningProcess
            }
        )
    }

    if ($processIds.Count -eq 0) {
        $netstatPath = Join-Path $env:SystemRoot "System32\netstat.exe"
        $netstatLines = & $netstatPath -ano -p TCP

        foreach ($line in $netstatLines) {
            if (
                $line -match
                "^\s*TCP\s+\S+:$port\s+\S+\s+LISTENING\s+(\d+)\s*$"
            ) {
                $processIds += [int]$Matches[1]
            }
        }
    }

    return @(
        $processIds |
        Where-Object {
            $_ -gt 0 -and $_ -ne $PID
        } |
        Sort-Object -Unique
    )
}

$initialListeners = @(Get-WhuListenerProcessIds)

if ($initialListeners.Count -eq 0) {
    Write-Host "WHU is not running." -ForegroundColor Yellow
    exit 0
}

Write-Host "Stopping Watch History Ultimatum..."

# Try the graceful local shutdown endpoint first.
try {
    Invoke-WebRequest `
        -UseBasicParsing `
        -Method Post `
        -Uri $shutdownUrl `
        -Headers @{
            "X-WHU-Command" = "stop"
        } `
        -TimeoutSec 3 |
    Out-Null
} catch {
    # Older running server versions do not have this endpoint.
}

# Give the server a moment to close normally.
for ($attempt = 0; $attempt -lt 15; $attempt++) {
    Start-Sleep -Milliseconds 200

    $listeners = @(Get-WhuListenerProcessIds)

    if ($listeners.Count -eq 0) {
        Write-Host "WHU stopped successfully." -ForegroundColor Green
        exit 0
    }
}

# Fallback: terminate only the process tree listening on WHU's port.
$listeners = @(Get-WhuListenerProcessIds)

foreach ($ownerProcessId in $listeners) {
    Write-Host "Stopping listener process $ownerProcessId..."

    & $taskkillPath `
        /PID $ownerProcessId `
        /T `
        /F |
    Out-Null
}

Start-Sleep -Milliseconds 700

$remainingListeners = @(Get-WhuListenerProcessIds)

if ($remainingListeners.Count -eq 0) {
    Write-Host "WHU stopped successfully." -ForegroundColor Green
    exit 0
}

Write-Host ""
Write-Host "WHU is still listening on port $port." -ForegroundColor Red
Write-Host "Remaining process IDs: $($remainingListeners -join ', ')"
exit 1
