param(
    [string]$Configuration = 'Release',
    [string]$OutputDirectory = '',
    [string]$Dotnet = 'dotnet'
)
$ErrorActionPreference = 'Stop'
$taskRoot = $PSScriptRoot
if (-not $OutputDirectory) { $OutputDirectory = Join-Path $taskRoot 'artifacts\pc-web\GuitarToolkit-PC-Web-1.2.9' }
$taskOutput = [IO.Path]::GetFullPath($OutputDirectory)
$env:MSBUILDDISABLENODEREUSE = '1'
& $Dotnet publish (Join-Path $taskRoot 'GuitarToolkit.Web\GuitarToolkit.Web.csproj') -c $Configuration -r win-x64 --self-contained true -p:NuGetAudit=false -p:UseSharedCompilation=false -m:1 -nr:false -o $taskOutput
if ($LASTEXITCODE -ne 0) { throw 'PC web publish failed.' }
foreach ($taskFile in @('LICENSE', 'THIRD_PARTY_NOTICES.md')) { Copy-Item -LiteralPath (Join-Path $taskRoot $taskFile) -Destination $taskOutput -Force }
foreach ($taskFile in @('PC_WEB.md', 'OFFLINE_IMAGE_SCORE.md')) { Copy-Item -LiteralPath (Join-Path $taskRoot ('docs\user\' + $taskFile)) -Destination $taskOutput -Force }
Copy-Item -LiteralPath (Join-Path $taskRoot 'GuitarToolkit.Web\启动PC网页版.cmd') -Destination $taskOutput -Force
$taskZip = $taskOutput + '.zip'
Compress-Archive -LiteralPath $taskOutput -DestinationPath $taskZip -Force
$taskHash = Get-FileHash -LiteralPath $taskZip -Algorithm SHA256
('{0}  {1}' -f $taskHash.Hash.ToLowerInvariant(), [IO.Path]::GetFileName($taskZip)) | Set-Content -LiteralPath ($taskZip + '.sha256') -Encoding ascii
Get-Item -LiteralPath $taskZip | Select-Object FullName, Length
