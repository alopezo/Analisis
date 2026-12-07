$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$catalog = Get-Content -Raw -LiteralPath (Join-Path $projectRoot 'guias/alertas-medicamentos/catalogo.json') | ConvertFrom-Json
$folder = Get-Content -Raw -LiteralPath (Join-Path $projectRoot 'guias/alertas-medicamentos/fhir/PlanDefinition-alertas-medicamentos.json') | ConvertFrom-Json
$card = Get-Content -Raw -LiteralPath (Join-Path $projectRoot 'guias/alertas-medicamentos/fhir/PlanDefinition-alergia-medicamento.json') | ConvertFrom-Json
$examples = Get-Content -Raw -LiteralPath (Join-Path $projectRoot 'ejemplos/alergia/casos.json') | ConvertFrom-Json

if ($folder.action[0].definitionCanonical -ne ($card.url + '|' + $card.version)) {
    throw 'La referencia del Folder no coincide con la CARD y su version.'
}
if ($catalog.reglas[0].id -ne $card.id -or $examples.regla -ne $card.id -or $examples.version -ne $card.version) {
    throw 'Los identificadores o versiones de la regla no coinciden.'
}
foreach ($case in $examples.casos) {
    $med = @($catalog.medicamentos | Where-Object { $_.codigo -eq $case.entrada.medicamentoPropuesto })
    if ($null -eq $case.entrada.alergiasActivas -or $med.Count -ne 1) {
        $state = 'datos-insuficientes'
    } elseif ($case.entrada.alergiasActivas -contains $med[0].categoriaAlergia) {
        $state = 'alerta'
    } else {
        $state = 'sin-alerta'
    }
    if ($state -ne $case.esperado.estado) { throw "Resultado incoherente: $($case.id)" }
    if ($state -eq 'alerta' -and $case.esperado.codigo -ne $catalog.reglas[0].codigoAlerta) {
        throw "Codigo de alerta incoherente: $($case.id)"
    }
    Write-Output "OK: $($case.id) -> $state"
}
Write-Output 'Estructura local consistente. No se ha validado conformidad FHIR/CCG ni ejecutado $apply.'
