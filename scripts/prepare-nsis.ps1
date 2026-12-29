# Tauri CLI 2.13.1. Recheck hashes and cache paths against tauri-bundler's
# bundle/windows/nsis/mod.rs when updating app/package-lock.json.
param([Parameter(Mandatory)][string]$ArchiveDir)
$ErrorActionPreference = 'Stop'
$cache = Join-Path $env:LOCALAPPDATA 'tauri'
$compiler = Join-Path $ArchiveDir 'nsis-3.13.zip'
$plugins = Join-Path $ArchiveDir 'nsis_tauri_utils.zip'

function Assert-ArchiveHash($Path, $Expected) {
    if ((Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash -ne $Expected) {
        throw "SHA256 mismatch for $Path. Cache unchanged."
    }
}
Assert-ArchiveHash $compiler 'BA63DFFC4410EE89193E1CB5A41989991BD77C61068DA17E3156D136B7B0B3D8'
Assert-ArchiveHash $plugins '83AEDE92017AC290A7F2BD606B01950CAB2C0E88093D5F2DC9D2AE83BD94DB96'

# The compiler ZIP contains nsis-3.13/ already. The plugin ZIP starts at Plugins/.
Expand-Archive -LiteralPath $compiler -DestinationPath $cache -Force
Expand-Archive -LiteralPath $plugins -DestinationPath (Join-Path $cache 'NSIS-plugins\nsis_tauri_utils-0.6.1') -Force
Write-Host "Prepared NSIS 3.13 and Tauri plugins 0.6.1 in $cache"
