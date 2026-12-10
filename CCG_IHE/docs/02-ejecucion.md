# Ejecucion del laboratorio

## Componentes

| URL local | Funcion |
| --- | --- |
| `http://localhost:8080/fhir` | HAPI FHIR R4 y Clinical Reasoning habilitado |
| `http://localhost:8080/cds-services` | CDS Hooks de HAPI con la extension del laboratorio |
| `http://localhost:8090/fhir` | Interfaz didactica de Apply Guideline |
| `http://localhost:8099/fhir` | Fachada de terminologia SNOMED CT para el CQL |
| `http://localhost:4873` | Registro NPM Verdaccio aislado |

Las imagenes se fijan por digest en `infra/compose.yaml`. El registro permite
publicacion anonima y solo se expone en loopback. Todos los ejemplos son sinteticos.
La base H2 de HAPI es efimera en esta configuracion; los scripts recargan los
artefactos. El volumen del registro conserva los paquetes entre reinicios.

```mermaid
flowchart LR
  Excel[Excel didactico] --> Generador[Generador de guia y CQL]
  Generador --> Paquete[Paquete FHIR]
  Paquete -->|QRPH-63: npm publish| Registro[Registro NPM local]
  Registro -->|QRPH-61: npm search| Cliente[Cliente de guias]
  Registro -->|QRPH-62: npm install| Cliente
  Cliente -->|Carga de artefactos| HAPI[HAPI FHIR y CQL]
  Contexto[Contexto FHIR del paciente] -->|Apply Guideline| Motor[Interfaz didactica]
  Motor -->|r5.apply + terminologyEndpoint| HAPI
  HAPI -->|ValueSet?url=ECL| Terminologia[Fachada de terminologia]
  Terminologia -->|ValueSet/$expand| Snowstorm[SnowstormX SNOMED CT]
  HAPI -->|Resultado de evaluacion| Motor
  Motor --> Bundle[Bundle de recomendaciones]
```

## Arranque y pruebas

Requiere Docker Desktop con contenedores Linux, Node 24 y Java 21 o posterior.
La regeneracion desde Excel requiere Python y `openpyxl`.

Desde la raiz en PowerShell:

```powershell
node scripts/compilar-extension-cds.mjs   # una vez, y al cambiar la imagen HAPI
docker compose -f infra/compose.yaml up -d
# Esperar a que http://localhost:8080/fhir/metadata responda.
node --test scripts/contexto.test.mjs
node scripts/probar-hapi.mjs
$env:APPLY_BASE = 'http://localhost:8090/fhir'
node scripts/probar-hapi.mjs
Remove-Item Env:APPLY_BASE
```

`probar-hapi.mjs` carga las definiciones, guarda el CapabilityStatement y ejecuta
los casos. Verifica las CARDs efectivamente asociadas a CommunicationRequest y
rechaza OperationOutcome con errores aunque el HTTP sea 200. No modifica pacientes
persistidos: entrega el contexto en el parametro `data`.

Los informes quedan en `reportes/resultados-hapi.json` y
`reportes/resultados-motor.json`. Cada peticion tiene una respuesta completa
con prefijos `hapi-apply-` y `motor-apply-`.

La suite contiene 40 escenarios: los 20 ejemplos del Excel, cuyos resultados
esperados se toman de sus celdas guardadas, nueve casos adicionales y once casos
de SNOMED CT (alergia como hallazgo o producto, sin reactividad cruzada, via de
uso local, alergia refutada, productos combinados, datos ausentes y un producto
fuera de la guia). Ademas, once pruebas locales comprueban el contrato de entrada:
se aceptan datos ausentes y se rechazan los datos mal formados o inconsistentes.
Ver la [tabla de escenarios](04-escenarios.md) con la regla que prueba cada caso.

## Terminologia SNOMED CT

El CQL define los conjuntos de productos con ECL (ValueSets implicitos
`http://snomed.info/sct?fhir_vs=ecl/...`), incluso a partir del alergeno del
paciente. HAPI los resuelve en el servidor indicado en el parametro
`terminologyEndpoint` de `$apply`: el motor lo agrega con `TERMINOLOGY_ENDPOINT` y
`probar-hapi.mjs` lo agrega al llamar a HAPI directamente.

El servicio `terminologia` responde la busqueda por URL que hace Clinical Reasoning
y devuelve el ValueSet ya expandido desde SnowstormX (`TX_BASE`), con la version
fijada en `SNOMED_VERSION` (por defecto, Edicion Internacional 20260701). Requiere
acceso a Internet.

Tambien resuelve ValueSets intensionales con URL propia: los busca en el servidor de
contenido (`CONTENT_BASE`, en el compose el propio HAPI), traduce su `compose` a ECL y los
expande igual. Soporta includes de SNOMED CT con lista de conceptos o filtros `constraint`,
`concept is-a`, `concept descendent-of` y `concept in` (refset), y excludes. La guia
[`diabetes-jm`](../guias/diabetes-jm/README.md) usa las dos formas. HAPI conserva las expansiones en cache entre peticiones. Si el
servidor de terminologia no responde, el motor devuelve 502: nunca "sin alerta".
Ver [el diseno](03-mapeo-snomed.md).

## CDS Hooks

HAPI publica en `/cds-services` cada PlanDefinition con trigger `named-event`: las tres reglas de
medicacion (`order-select`) y la de [`diabetes-jm`](../guias/diabetes-jm/README.md)
(`patient-view`). El modulo de serie de HAPI 9.0.0 no arranca, no usa la fachada de terminologia y
emite cards de reglas que no aplican o cuya condicion fallo. La extension
[`extensiones/cds-hooks`](../extensiones/cds-hooks/README.md) corrige esos puntos; hay que compilarla
antes de levantar HAPI (`node scripts/compilar-extension-cds.mjs`), porque sin ella HAPI no arranca.

```powershell
node scripts/probar-cds-hooks-medicacion.mjs   # 40 escenarios por order-select
node scripts/probar-cds-hooks.mjs              # 7 escenarios de diabetes por patient-view
```

Ver [el analisis](05-cds-hooks.md).

## Repetir una peticion manualmente

```powershell
$request = Get-Content -Raw -Encoding UTF8 ejemplos/fhir/alergia-positiva.json
Invoke-RestMethod -Method Post `
  -Uri 'http://localhost:8090/fhir/PlanDefinition/alertas-medicamentos/$apply' `
  -ContentType 'application/fhir+json' -Body ([Text.Encoding]::UTF8.GetBytes($request))
```

El caso `negativo.json` debe devolver un Bundle sin propuestas. El caso
`multiples-alertas.json` debe devolver tres recomendaciones. Dosis minima y maxima
son limites inclusivos; una dosis menor al minimo genera alerta. La interaccion
se evalua en ambos sentidos.

## Distribucion de las guias

```powershell
# Preparar paquetes oficiales si todavia no estan en tmp/vendor:
# python scripts/preparar-cache-fhir.py
./scripts/demo-registro.ps1
$env:GUIDE_DIR = Join-Path (Get-Location) 'tmp/consumidor/node_modules/org.example.ccg.alertas'
$env:APPLY_BASE = 'http://localhost:8090/fhir'
node scripts/probar-hapi.mjs
Remove-Item Env:GUIDE_DIR,Env:APPLY_BASE
```

El script puebla las dependencias oficiales del registro, publica la version local
si no existe, ejecuta `npm search` e instala la guia con `npm install` en
`tmp/consumidor`. Compara SHA-256 de cada JSON recibido con el origen.
Usa `--ignore-scripts`. El token didactico es solo un marcador que exige el cliente
NPM; no es una credencial de una cuenta ni autoriza un servicio externo.
Publicacion y busqueda requieren que el registro haya terminado de arrancar.

Ultima version verificada en esta etapa: `org.example.ccg.alertas@0.3.1`.
No se asigna una licencia abierta a los datos originales: el paquete del
prototipo usa `UNLICENSED`. Las dependencias oficiales conservan sus manifiestos.

Paquete: `org.example.ccg.alertas`, version del archivo
`paquetes/alertas-medicamentos/package.json`. Las dependencias NPM son los paquetes
FHIR oficiales del IG; no son librerias de codigo del motor.

## Validacion oficial

Herramienta usada: HL7 Validator CLI 7.0.9. Guardar su JAR en
`tmp/vendor/validator_cli.jar`; la descarga es
`https://github.com/hapifhir/org.hl7.fhir.core/releases/download/7.0.9/validator_cli.jar`.
El paquete CCG 1.0.0 se obtiene de `https://profiles.ihe.net/QRPH/CCG/package.tgz`.

```powershell
python scripts/preparar-cache-fhir.py
./scripts/validar-fhir.ps1
```

No ejecutar dos validadores contra la misma cache. La primera carga de
dependencias puede tardar varios minutos. `-tx n/a` deshabilita el servidor
terminologico remoto: el informe no demuestra validacion terminologica completa.

Perfiles declarados: Folder CCG, Library CCG, PlanDefinition computable CPG y
ActivityDefinition computable CPG. Declarar `meta.profile` solicita validacion;
no acredita por si solo cumplimiento. El paquete incluye ImplementationGuide,
pero aun no declara el perfil `ccg-deployment`.

Resultado de esta etapa (version 0.3.1): 10 recursos revisados, cero errores,
cero fallos fatales y tres advertencias relativas al tipo MIME
`text/cql-identifier` sin servicio terminologico remoto. Se permitieron
explicitamente las URLs `example.org`, ya que son identificadores didacticos.
El resumen verificable esta en `reportes/resumen.json` y el detalle en
`reportes/validacion-fhir.json`. Esto valida los perfiles declarados en el alcance
indicado, no la conformidad completa del sistema con IHE CCG.

SHA-256 del JAR utilizado:
`231fad8b6787b29c78d58057aec29210261c1c2c7436669fb8283e76a5b0c350`.

## Regenerar artefactos

```powershell
python scripts/construir.py
./scripts/validar-estructura.ps1
```

Se conserva el Excel original y su SHA-256 en el catalogo. Al cambiar la logica,
incrementar VERSION en `scripts/construir.py`: el motor cachea compilaciones CQL
por nombre y version. Las versiones publicadas no se sobrescriben.

## Limites de conformidad pendientes

El adaptador ejecuta CQL real en HAPI mediante `$r5.apply`, extrae el Bundle de
Parameters y normaliza las propuestas a `$apply`. Agrega un vinculo canonico a la
CARD en cada CommunicationRequest. La evaluacion no esta reimplementada en JavaScript.

No se declara conformidad completa IHE CCG: faltan el contexto IPS completo del
Common Content Model (organizacion, ubicacion, profesionales y Bundle IPS), la
auditoria BALP con AuditEvent, firma/Provenance, cierre del ciclo de recomendaciones
y validacion del paquete contra `ccg-deployment`. El log NDJSON del motor es una
traza de desarrollo, no una implementacion BALP.

La alerta al prescriptor usa CommunicationRequest de CPG. No se fuerza el tipo
CCG Provide Information, cuyo proposito publicado es informar al paciente.
Debe resolverse la representacion de este caso de uso antes de reclamar un tipo
de CARD CCG especifico. El paquete oficial 1.0.0 tambien contiene una discrepancia
en `CCG-ID-and-URL-match`: el texto exige coincidencia, mientras la expresion usa
`url.contains(id).not()`. No se alteran perfiles oficiales para ocultarla.

Las dosis son magnitudes didacticas del Excel; no se infieren periodicidad,
via ni dosis diaria. El prototipo admite exclusivamente mg y kg. Medicamento
desconocido, alergias ausentes, peso invalido o unidades diferentes se rechazan
antes de ejecutar el motor; no se interpretan como ausencia de riesgo.

## Detener los servicios

```powershell
docker compose -f infra/compose.yaml down
```

Este comando conserva los volumenes. No usar `down -v` si se quiere conservar
la publicacion local de las guias.
