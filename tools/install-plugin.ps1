$ErrorActionPreference = 'Stop'
$taskRoot = Split-Path -Parent $PSScriptRoot
& codex plugin marketplace add $taskRoot --json
if ($LASTEXITCODE -ne 0) { throw 'Could not register the local plugin marketplace.' }
& codex plugin add 'codexview@codexview-local' --json
if ($LASTEXITCODE -ne 0) { throw 'Could not install the CodexView plugin.' }
Write-Output 'Installed. Open a new Codex chat; restart the app if the plugin is not listed.'
