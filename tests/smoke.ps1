$ErrorActionPreference = 'Stop'
$root = Resolve-Path "$PSScriptRoot/../server"
dotnet build $root
if ($LASTEXITCODE) { throw 'Build failed' }
$db = Join-Path ([System.IO.Path]::GetTempPath()) "projects-$(New-Guid).db"
$port = Get-Random -Minimum 30000 -Maximum 49000
$url = "http://127.0.0.1:$port"
$api = "$url/api/v1/projects"
$processOptions = @{ PassThru = $true }
if ($IsWindows) { $processOptions.WindowStyle = 'Hidden' }
$proc = Start-Process dotnet -WorkingDirectory $root -ArgumentList @(
    'bin/Debug/net10.0/Projects.dll', '--environment', 'Development', '--urls', $url,
    '--ConnectionStrings:Projects', ('"Data Source=' + $db + '"'),
    '--Vite:Server:AutoRun=false', '--Logging:LogLevel:Default', 'Warning'
) @processOptions
try {
    for ($i = 0; $i -lt 80; $i++) {
        try { $null = Invoke-RestMethod "$url/api/v1/auth/status" -TimeoutSec 5; break }
        catch { Start-Sleep -Milliseconds 250 }
    }
    $session = New-Object Microsoft.PowerShell.Commands.WebRequestSession
    function Invoke-ProjectsRequest($uri, $body, $method = 'Post', $version = $null) {
        $headers = @{}
        if ($version) { $headers['If-Match'] = '"' + $version + '"' }
        Invoke-RestMethod $uri -Method $method -Headers $headers -Body ($body | ConvertTo-Json) -ContentType 'application/json' -WebSession $session
    }
    $null = Invoke-ProjectsRequest "$url/api/v1/auth/setup" @{username='owner'; displayName='Owner'; password='secret'}
    $a = Invoke-ProjectsRequest $api @{name='A'; statuses=@('Draft','Published')}
    $b = Invoke-ProjectsRequest $api @{name='B'}
    $items = "$api/$($a.id)/items"
    $item = Invoke-ProjectsRequest $items @{title='Spec'}
    $status = $a.fields[0]
    if ($item.values[0].choiceId -ne $status.choices[0].id) { throw 'Wrong default' }
    $field = "$items/$($item.id)/fields/$($status.id)"
    $next = $status.choices[1].id
    $saved = Invoke-ProjectsRequest $field @{choiceId=$next} Put $item.version
    try {
        Invoke-ProjectsRequest $field @{choiceId=$b.fields[0].choices[0].id} Put $saved.version
        throw 'Foreign option accepted'
    } catch { if ($_.Exception.Response.StatusCode.value__ -ne 400) { throw } }
    if ((Invoke-RestMethod "$api/$($b.id)/items" -WebSession $session).Count) { throw 'Project leak' }
    if ((Invoke-RestMethod $items -WebSession $session)[0].values[0].choiceId -ne $next) { throw 'Write failed' }
    'PASS'
} finally {
    if (!$proc.HasExited) { $proc.Kill(); $proc.WaitForExit() }
    if (Test-Path $db) { Remove-Item -LiteralPath $db }
}
