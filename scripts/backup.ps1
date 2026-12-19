param(
    [Parameter(Mandatory = $true)][string]$Source,
    [Parameter(Mandatory = $true)][string]$Destination,
    [string]$Dll = (Join-Path $PSScriptRoot "..\server\bin\Release\net10.0\Projects.dll")
)
$ErrorActionPreference = 'Stop'
if (-not (Test-Path $Dll)) {
    dotnet build (Join-Path $PSScriptRoot "..\server") -c Release --nologo
    if ($LASTEXITCODE -ne 0) { throw 'Build failed' }
    $Dll = Join-Path $PSScriptRoot "..\server\bin\Release\net10.0\Projects.dll"
}
& dotnet $Dll --backup $Source $Destination
if ($LASTEXITCODE -ne 0) { throw "Backup failed with exit code $LASTEXITCODE" }
Write-Output "Backup written to $Destination"
