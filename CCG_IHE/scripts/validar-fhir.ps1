$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$jar = Join-Path $root 'tmp/vendor/validator_cli.jar'
$ig = Join-Path $root 'tmp/vendor/ihe.qrph.ccg-1.0.0.tgz'
$cache = Join-Path $root 'tmp/validator-seeded'
$inputs = Join-Path $root 'guias/alertas-medicamentos/fhir'
$output = Join-Path $root 'reportes/validacion-fhir.json'
if (-not (Test-Path -LiteralPath $jar)) { throw 'Falta validator_cli.jar 7.0.9; ver docs/02-ejecucion.md.' }
# Una sola instancia por cache: el validador utiliza archivos de bloqueo.
& java "-Duser.home=$cache" -jar $jar $inputs -version 4.0.1 -ig $ig -ig $inputs -allow-example-urls true -tx n/a -output $output
if ($LASTEXITCODE -ne 0) { throw 'Validacion con errores. Revisar informe y salida del validador.' }
$result = Get-Content -Raw -Encoding UTF8 -LiteralPath $output | ConvertFrom-Json
$issues = @($result.entry | ForEach-Object { $_.resource.issue })
if ($issues | Where-Object { $_.severity -in @('error','fatal') }) { throw 'El informe contiene errores o fallos fatales.' }
