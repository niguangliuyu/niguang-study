param([switch]$AcceptSdkLicenses)
$ErrorActionPreference = 'Stop'
$taskRoot = Split-Path -Parent $PSScriptRoot
$toolRoot = Join-Path $taskRoot '.toolchain'
New-Item -ItemType Directory -Path $toolRoot -Force | Out-Null
$headers = @{ 'User-Agent' = 'Codex-Restorer-Build' }
if (-not (Test-Path -LiteralPath (Join-Path $toolRoot 'jdk'))) {
    $release = Invoke-RestMethod -Uri 'https://api.github.com/repos/adoptium/temurin21-binaries/releases/latest' -Headers $headers
    $asset = $release.assets | Where-Object { $_.name -match '^OpenJDK21U-jdk_x64_windows_hotspot.*\.zip$' } | Select-Object -First 1
    if (-not $asset) { throw 'Cannot find official Temurin JDK 21 package.' }
    $jdkArchive = Join-Path $toolRoot 'jdk.zip'
    Write-Output 'Downloading official JDK 21...'
    Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $jdkArchive -Headers $headers
    if ($asset.digest -and $asset.digest.StartsWith('sha256:')) {
        $actual = (Get-FileHash -LiteralPath $jdkArchive -Algorithm SHA256).Hash.ToLower()
        if ($actual -ne $asset.digest.Substring(7)) { throw 'JDK checksum mismatch.' }
    }
    Expand-Archive -LiteralPath $jdkArchive -DestinationPath (Join-Path $toolRoot 'jdk-unpack') -Force
    $jdkSource = Get-ChildItem -LiteralPath (Join-Path $toolRoot 'jdk-unpack') -Directory | Select-Object -First 1
    Move-Item -LiteralPath $jdkSource.FullName -Destination (Join-Path $toolRoot 'jdk')
}
$env:JAVA_HOME = Join-Path $toolRoot 'jdk'
$env:ANDROID_HOME = Join-Path $toolRoot 'sdk'
$manager = Join-Path $env:ANDROID_HOME 'cmdline-tools\latest\bin\sdkmanager.bat'
if (-not (Test-Path -LiteralPath $manager)) {
    Write-Output 'Downloading official Android command-line tools...'
    $sdkArchive = Join-Path $toolRoot 'cmdline-tools.zip'
    Invoke-WebRequest -Uri 'https://dl.google.com/android/repository/commandlinetools-win-15859902_latest.zip' -OutFile $sdkArchive
    Expand-Archive -LiteralPath $sdkArchive -DestinationPath (Join-Path $toolRoot 'sdk-unpack') -Force
    New-Item -ItemType Directory -Path (Join-Path $env:ANDROID_HOME 'cmdline-tools') -Force | Out-Null
    Move-Item -LiteralPath (Join-Path $toolRoot 'sdk-unpack\cmdline-tools') -Destination (Join-Path $env:ANDROID_HOME 'cmdline-tools\latest')
}
if ($AcceptSdkLicenses) { (1..20 | ForEach-Object { 'y' }) | & $manager "--sdk_root=$env:ANDROID_HOME" --licenses *> (Join-Path $toolRoot 'sdk-licenses.log') }
else { & $manager "--sdk_root=$env:ANDROID_HOME" --licenses }
if ($LASTEXITCODE -ne 0) { throw 'SDK license setup failed.' }
& $manager "--sdk_root=$env:ANDROID_HOME" 'platforms;android-36' 'build-tools;36.0.0' 'platform-tools'
if ($LASTEXITCODE -ne 0) { throw 'SDK installation failed.' }
$sdkProperty = $env:ANDROID_HOME.Replace('\', '/')
Set-Content -LiteralPath (Join-Path $taskRoot 'android\local.properties') -Value "sdk.dir=$sdkProperty" -Encoding ASCII
Write-Output "Toolchain ready at $toolRoot"
Write-Output 'Run with JAVA_HOME set to .toolchain\jdk and ANDROID_HOME to .toolchain\sdk.'
