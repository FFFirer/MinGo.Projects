param(
    [Parameter(Mandatory = $true)][string]$Backup,
    [Parameter(Mandatory = $true)][string]$Target,
    [string]$Dll = (Join-Path $PSScriptRoot "..\server\bin\Release\net10.0\Projects.dll")
)
$ErrorActionPreference = 'Stop'
if (-not (Test-Path $Dll)) {
    dotnet build (Join-Path $PSScriptRoot "..\server") -c Release --nologo
    if ($LASTEXITCODE -ne 0) { throw 'Build failed' }
    $Dll = Join-Path $PSScriptRoot "..\server\bin\Release\net10.0\Projects.dll"
}
& dotnet $Dll --restore $Backup $Target
if ($LASTEXITCODE -ne 0) { throw "Restore failed with exit code $LASTEXITCODE" }
Write-Output "Restored database written to $Target"
