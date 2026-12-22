$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$application = Join-Path $root 'server/Application'
Get-ChildItem -LiteralPath $application -Filter '*.cs' | ForEach-Object {
    $source = Get-Content -LiteralPath $_.FullName -Raw
    if ($source -match 'Microsoft\.AspNetCore|MinGo\.Projects\.Mcp|\b(HttpContext|IHeaderDictionary)\b') {
        throw "Application transport dependency: $($_.Name)"
    }
}
$paths = @((Join-Path $root 'server/Program.cs'), (Join-Path $root 'server/Mcp/ToolContract.cs'))
$paths += Get-ChildItem -LiteralPath $application -Filter '*.cs' | ForEach-Object FullName
foreach ($path in $paths) {
    if ((Get-Content -LiteralPath $path -Raw) -match '\bWorkspace\b') {
        throw "Legacy Workspace dependency: $path"
    }
}
Write-Output 'PASS application dependency boundaries'
