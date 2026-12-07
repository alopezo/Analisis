$ErrorActionPreference = 'Stop'
function Invoke-Npm { $ErrorActionPreference = 'Continue'; & npm.cmd @args }
$root = Split-Path -Parent $PSScriptRoot
$registry = 'http://localhost:4873'
$cache = Join-Path $root 'tmp/npm-cache'
$consumer = Join-Path $root 'tmp/consumidor'
$report = Join-Path $root 'reportes'
New-Item -ItemType Directory -Force $consumer,$report | Out-Null
$manifest = Get-Content -Raw -LiteralPath (Join-Path $root 'paquetes/alertas-medicamentos/package.json') | ConvertFrom-Json
# El registro aislado tambien necesita las dependencias FHIR oficiales.
& node (Join-Path $PSScriptRoot 'sembrar-registro.mjs')
if ($LASTEXITCODE -ne 0) { throw 'No se pudieron preparar las dependencias del registro.' }
$package = "$($manifest.name)@$($manifest.version)"
Invoke-Npm view $package version --registry $registry --cache $cache 2>$null | Out-Null
if ($LASTEXITCODE -ne 0) {
    Invoke-Npm publish (Join-Path $root 'paquetes/alertas-medicamentos') --registry $registry --ignore-scripts --cache $cache --//localhost:4873/:_authToken=didactic-local-only --loglevel error
    if ($LASTEXITCODE -ne 0) { throw 'Fallo QRPH-63 (publicacion local).' }
}
$search = Invoke-Npm search org.example.ccg.alertas --json --registry $registry --cache $cache
if ($LASTEXITCODE -ne 0) { throw 'Fallo QRPH-61 (busqueda).' }
$search | Set-Content -Encoding UTF8 -LiteralPath (Join-Path $report 'npm-search.json')
if (-not (($search | ConvertFrom-Json) | Where-Object name -eq $manifest.name)) { throw 'La busqueda no devolvio la guia.' }
Invoke-Npm install $package --prefix $consumer --registry $registry --ignore-scripts --no-audit --no-fund --cache $cache
if ($LASTEXITCODE -ne 0) { throw 'Fallo QRPH-62 (instalacion).' }
$installed = Join-Path $consumer 'node_modules/org.example.ccg.alertas'
foreach ($file in Get-ChildItem -LiteralPath (Join-Path $root 'paquetes/alertas-medicamentos') -Filter '*.json') {
    $received = Join-Path $installed $file.Name
    if ((Get-FileHash -LiteralPath $file.FullName).Hash -ne (Get-FileHash -LiteralPath $received).Hash) {
        throw "El recurso recuperado difiere: $($file.Name)"
    }
}
@{package=$package; registry=$registry; publish='disponible'; search='ok'; install='ok'; hashes='coinciden'} |
    ConvertTo-Json | Set-Content -Encoding UTF8 -LiteralPath (Join-Path $report 'resultados-registro.json')
Write-Output 'Publicacion disponible, busqueda e instalacion verificadas; hashes iguales al origen.'
