param(
    [string]$DotnetCommand = "dotnet",
    [string]$AndroidSdkDirectory = $env:ANDROID_HOME,
    [string]$JavaSdkDirectory = $env:JAVA_HOME,
    [string]$KeyStore,
    [string]$PasswordFile,
    [int]$VersionCode = 11,
    [string]$DisplayVersion = "1.2.4"
)
$ErrorActionPreference = "Stop"
$taskRoot = $PSScriptRoot
$taskPortable = Join-Path $env:LOCALAPPDATA 'Temp\guitartoolkit-dotnet\dotnet.exe'
$taskToolchain = Join-Path $env:LOCALAPPDATA 'Temp\guitartoolkit-android-toolchain'
if ($DotnetCommand -eq 'dotnet' -and (Test-Path -LiteralPath $taskPortable)) { $DotnetCommand = $taskPortable }
if (-not $AndroidSdkDirectory -and (Test-Path -LiteralPath (Join-Path $taskToolchain 'sdk'))) { $AndroidSdkDirectory = Join-Path $taskToolchain 'sdk' }
if (-not $JavaSdkDirectory -and (Test-Path -LiteralPath (Join-Path $taskToolchain 'jdk'))) { $JavaSdkDirectory = Join-Path $taskToolchain 'jdk' }
if (-not (Test-Path -LiteralPath $AndroidSdkDirectory) -or -not (Test-Path -LiteralPath $JavaSdkDirectory)) { throw 'Specify existing AndroidSdkDirectory and JavaSdkDirectory. See docs/user/ANDROID.md.' }
if (-not $KeyStore -or -not $PasswordFile) { throw 'Provide KeyStore and PasswordFile for a stable release signing identity; do not put passwords in source files.' }
if (-not (Test-Path -LiteralPath $KeyStore) -or -not (Test-Path -LiteralPath $PasswordFile)) { throw 'Signing key or password file not found.' }
$taskProject = Join-Path $taskRoot 'GuitarToolkit.Android\GuitarToolkit.Android.csproj'
& $DotnetCommand build $taskProject -c Release `
    "-p:AndroidSdkDirectory=$AndroidSdkDirectory" "-p:JavaSdkDirectory=$JavaSdkDirectory" `
    '-p:AndroidKeyStore=false' '-p:AndroidBuildApplicationPackage=true' `
    "-p:ApplicationVersion=$VersionCode" "-p:ApplicationDisplayVersion=$DisplayVersion" --verbosity minimal
if ($LASTEXITCODE -ne 0) { throw 'Android release build failed.' }
$taskApk = Join-Path $taskRoot 'GuitarToolkit.Android\bin\Release\net9.0-android35.0\org.guitartoolkit.mobile.apk'
if (-not (Test-Path -LiteralPath $taskApk)) { throw 'APK was not generated.' }
$taskOutput = Join-Path $taskRoot 'artifacts\android'
New-Item -ItemType Directory -Path $taskOutput -Force | Out-Null
$taskTarget = Join-Path $taskOutput "GuitarToolkit-Android-$DisplayVersion.apk"
$taskAligned = Join-Path $taskOutput '.guitartoolkit-aligned.apk'
$taskBuildTools = Get-ChildItem -LiteralPath (Join-Path $AndroidSdkDirectory 'build-tools') -Directory | Sort-Object Name -Descending | Select-Object -First 1
if (-not $taskBuildTools) { throw 'Android Build Tools not found.' }
$taskJava = Join-Path $JavaSdkDirectory 'bin\java.exe'
$taskApkSigner = Join-Path $taskBuildTools.FullName 'lib\apksigner.jar'
& (Join-Path $taskBuildTools.FullName 'zipalign.exe') -f -P 16 4 $taskApk $taskAligned
if ($LASTEXITCODE -ne 0) { throw 'APK alignment failed.' }
$taskPreviousPassword = [Environment]::GetEnvironmentVariable('GUITARTOOLKIT_ANDROID_SIGNING_PASSWORD', 'Process')
try {
    # Always sign the aligned output explicitly; do not trust MSBuild's incremental signing cache.
    # A process-only variable avoids exposing passwords in arguments or reading one file twice.
    [Environment]::SetEnvironmentVariable('GUITARTOOLKIT_ANDROID_SIGNING_PASSWORD', [System.IO.File]::ReadAllText($PasswordFile).Trim(), 'Process')
    & $taskJava -jar $taskApkSigner sign --ks $KeyStore --ks-key-alias guitartoolkit `
        --ks-pass env:GUITARTOOLKIT_ANDROID_SIGNING_PASSWORD --key-pass env:GUITARTOOLKIT_ANDROID_SIGNING_PASSWORD `
        --out $taskTarget $taskAligned
    if ($LASTEXITCODE -ne 0) { throw 'APK signing failed.' }
} finally {
    [Environment]::SetEnvironmentVariable('GUITARTOOLKIT_ANDROID_SIGNING_PASSWORD', $taskPreviousPassword, 'Process')
}
& $taskJava -jar $taskApkSigner verify --verbose $taskTarget
if ($LASTEXITCODE -ne 0) { throw 'APK signature verification failed; do not distribute this output.' }
Remove-Item -LiteralPath $taskAligned -Force
Copy-Item -LiteralPath (Join-Path $taskRoot 'docs\user\ANDROID.md') -Destination (Join-Path $taskOutput 'ANDROID.md') -Force
Copy-Item -LiteralPath (Join-Path $taskRoot 'docs\user\OFFLINE_IMAGE_SCORE.md') -Destination (Join-Path $taskOutput 'OFFLINE_IMAGE_SCORE.md') -Force
Get-FileHash -LiteralPath $taskTarget -Algorithm SHA256 | ForEach-Object { "$($_.Hash.ToLowerInvariant())  $(Split-Path -Leaf $taskTarget)" } | Set-Content -LiteralPath (Join-Path $taskOutput 'SHA256SUMS.txt') -Encoding ascii
Write-Output "Signed APK: $taskTarget"
