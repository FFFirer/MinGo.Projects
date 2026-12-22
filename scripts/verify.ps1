$ErrorActionPreference = 'Stop'
$root = Resolve-Path (Join-Path $PSScriptRoot "..")
Push-Location $root
try {
    function Step([string]$Name, [scriptblock]$Command) {
        Write-Output "== $Name =="
        & $Command
        if ($LASTEXITCODE -ne 0) { throw "$Name failed with exit code $LASTEXITCODE" }
    }
    Step "Restore locked web dependencies" { pnpm --dir web install --frozen-lockfile }
    Step "Application boundaries" { & ./scripts/check-application-boundaries.ps1 }
    Step "Build server" { dotnet build server --nologo }
    Step "P1 tests" { dotnet run --project tests/P1 }
    Step "P2 tests" { dotnet run --project tests/P2 }
    Step "P3 tests" { dotnet run --project tests/P3 }
    Step "P4 tests" { dotnet run --project tests/P4 }
    Step "Build web" { pnpm --dir web build }
    Step "Smoke test" { pwsh -NoProfile -File ./tests/smoke.ps1 }
    Step "OpenSpec validation" { openspec validate --changes --strict }
} finally {
    Pop-Location
}
