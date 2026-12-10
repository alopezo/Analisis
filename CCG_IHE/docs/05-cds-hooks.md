# Paso 5: CDS Hooks con el modulo oficial de HAPI

Objetivo: ejecutar las reglas CQL por CDS Hooks con el modulo que trae HAPI
(`hapi-fhir-server-cds-hooks` mas el servicio CDS de Clinical Reasoning), sin escribir un servicio
propio. Se probo con las tres reglas de `alertas-medicamentos` (hook `order-select`) y con la regla
[`diabetes-jm`](../guias/diabetes-jm/README.md) (hook `patient-view`).

## Resumen

El modulo de serie no sirve para estas reglas. Una extension chica, cargada por el mecanismo de
extension oficial de la imagen, corrige sus problemas sin recompilar HAPI ni cambiar la imagen:

| Problema del modulo de serie | Con la extension |
|---|---|
| HAPI 9.0.0 no arranca con CDS Hooks activado (bug de Spring/Jackson 3) | Arranca |
| El `$apply` del servicio CDS no recibe `terminologyEndpoint`: las ECL de SNOMED CT fallan | Usa la fachada de terminologia |
| Si una condicion CQL falla, emite la card igual (falla abierta) | Responde error, sin cards |
| Si una condicion da `null` (dato ausente, por ejemplo sin peso), emite la card | Sin card |
| `draftOrders` solo llega como parametro CQL, no como dato clinico | Se agrega a `data` |

Resultado en el HAPI 9.0.0 del laboratorio:

| Prueba | Resultado |
|---|---|
| Medicacion por `order-select` (`probar-cds-hooks-medicacion.mjs`) | 40/40, los mismos esperados que `$apply` |
| Diabetes por `patient-view` (`probar-cds-hooks.mjs`) | 7/7 |
| Fachada de terminologia caida (alergia y diabetes) | 500, sin cards |
| `$apply` por HAPI y por el motor, diabetes | 40/40, 40/40, 9/9 |

## La extension

Codigo en [`extensiones/cds-hooks`](../extensiones/cds-hooks/README.md), dos clases Java:

- `CdsHooksExtensionConfig`:
  - redeclara el bean `cdsHooksObjectMapperFactory` con tipo `JsonMapper`;
  - registra `TerminologyCdsCrService` como servicio CDS de R4 en el `ICdsCrServiceRegistry` de
    Clinical Reasoning.
- `TerminologyCdsCrService` extiende `CdsCrService`:
  - `encodeParams` suma los recursos de `context.draftOrders` al parametro `data` y agrega
    `terminologyEndpoint` (variable `CCG_TERMINOLOGY_ENDPOINT`);
  - `encodeResponse` busca OperationOutcome con errores en el resultado del `$apply` (Parameters,
    Bundle y recursos contenidos) y, si hay, lanza una excepcion en vez de devolver cards;
  - despues quita del `RequestGroup` las acciones cuya condicion no dio `true` (extension CPG
    `cpg-action-condition-result` con `false` o `data-absent-reason`), para que solo las reglas
    aplicables se conviertan en cards.

Como se carga: la imagen arranca con `PropertiesLauncher` y
`-Dloader.path=...,/app/extra-classes`, y el starter hace
`@ComponentScan("${hapi.fhir.custom-bean-packages:}")`. El compose monta
`extensiones/cds-hooks/classes` en `/app/extra-classes` y define:

```yaml
HAPI_FHIR_CDSHOOKS_ENABLED: "true"
HAPI_FHIR_CUSTOM_BEAN_PACKAGES: org.example.ccg.cdshooks
CCG_TERMINOLOGY_ENDPOINT: http://terminologia:8099/fhir
```

Compilar antes de levantar HAPI: `node scripts/compilar-extension-cds.mjs`. El script saca el WAR
de la misma imagen HAPI del compose y compila con un JDK 21 en Docker (imagen fijada por digest).
Sin las clases compiladas, HAPI no arranca, porque CDS Hooks esta activado y el bug de 9.0.0 queda
sin corregir.

La extension depende de clases internas de HAPI y de Clinical Reasoning (`CdsCrService`, su
constructor, el nombre del bean, `ICdsCrServiceRegistry`). Al cambiar la imagen HAPI hay que
recompilarla y volver a correr `probar-cds-hooks.mjs`.

## Uso

`GET http://localhost:8080/cds-services` publica cada PlanDefinition que tenga una accion con
trigger `named-event`. El hook es el nombre del evento:

```json
{"services": [{"hook": "patient-view", "id": "DM2024OGTT01",
  "title": "Diagnostic support: type 2 diabetes mellitus, OGTT pathway (CQL)",
  "prefetch": {"item1": "Patient?_id={{context.patientId}}"}}]}
```

`POST http://localhost:8080/cds-services/DM2024OGTT01`:

```json
{"hook": "patient-view", "hookInstance": "<uuid>",
 "context": {"userId": "Practitioner/u1", "patientId": "p1"},
 "prefetch": {"item1": {"resourceType": "Patient", "id": "p1"},
              "observations": {"resourceType": "Bundle", "type": "searchset", "entry": ["..."]}}}
```

El servicio CDS de Clinical Reasoning traduce el pedido a `$apply`: `subject` (patientId),
`practitioner` (userId), `encounter` (encounterId), `parameters` (contexto, incluidas
`draftOrders`) y `data` (todos los recursos del prefetch), y ahora tambien `terminologyEndpoint`.

## Medicacion por `order-select`

Las tres PlanDefinition de regla (`alergia-medicamento`, `dosis-medicamento`,
`interaccion-medicamento`) tienen desde la version 0.3.1 un trigger `named-event` `order-select`, y
HAPI las publica como tres servicios. La carpeta `alertas-medicamentos` no tiene trigger: el cliente
CDS Hooks llama a cada servicio del hook y junta las cards, que es como CDS Hooks combina reglas.

`scripts/probar-cds-hooks-medicacion.mjs` convierte cada ejemplo de `$apply` en un pedido:

```json
{"hook": "order-select", "hookInstance": "<uuid>",
 "context": {"userId": "Practitioner/ejemplo", "patientId": "<id>", "encounterId": "<id>",
             "selections": ["MedicationRequest/<propuesta>"],
             "draftOrders": {"resourceType": "Bundle", "entry": [{"resource": "<propuesta>"}]}},
 "prefetch": {"item1": "<Patient>",
              "contexto": {"resourceType": "Bundle", "entry": ["Encounter, AllergyIntolerance, Observation, MedicationRequest activas"]}}}
```

El CQL no cambia: la extension pone la propuesta en `data` y la regla la encuentra como en `$apply`.
Las cards se identifican por su `summary` (el `title` de la accion) y se comparan con
`ejemplos/esperados`. Resultado: 40/40 (`reportes/resultados-cds-hooks.json`).

## Escenarios de diabetes (`scripts/probar-cds-hooks.mjs`)

| Escenario | Esperado | De serie (8.12.0) | Con la extension (9.0.0) |
|---|---|---|---|
| Sin datos | sin card | sin card | sin card |
| Dos OGTT en dias distintos | card | card | card |
| Dos OGTT el mismo dia | sin card | sin card | sin card |
| Un OGTT + fiebre (no es sintoma) | sin card | **card** | sin card |
| Un OGTT + poliuria (ValueSet intensional) | card | card (por la falla) | card |
| Un OGTT + cetoacidosis diabetica (ECL implicita) | card | card (por la falla) | card |
| Dos OGTT + diabetes tipo 2 ya registrada | sin card | **card** | sin card |
| Terminologia caida | error | (card) | 500, sin cards |

## Hallazgos

1. **Bug de arranque en 9.0.0.** Con `HAPI_FHIR_CDSHOOKS_ENABLED=true` el contexto Spring falla:
   `No qualifying bean of type 'tools.jackson.databind.json.JsonMapper' available`.
   `CdsHooksConfig` declara `cdsHooksObjectMapperFactory` como `ObjectMapper`, pero
   `cdsServiceRegistry` y `cdsConfigService` lo inyectan como `JsonMapper`. Sigue igual en master
   de hapi-fhir. No hay imagen oficial posterior a 9.0.0.
2. **Sin endpoint de terminologia.** `CdsParametersEncoderService` (cqf-fhir-cr-hapi) no tiene forma
   de pasar `terminologyEndpoint`: los ValueSets se buscan en la base del propio HAPI. Sigue igual en
   master de clinical-reasoning. Guardar en HAPI los ValueSets ya expandidos no alcanza: HAPI indexa
   `ValueSet.url` hasta 200 caracteres (`HAPI-1768`) y no sirve para ValueSets dinamicos.
3. **Falla abierta.** Cuando la condicion falla, el `RequestGroup` conserva la accion (sin recurso)
   y un OperationOutcome; `CdsResponseEncoderService` convierte cada accion en card sin mirar el
   error.
4. **Condicion desconocida.** Si la condicion da `null` (por ejemplo `DosisFueraDeRango` sin peso),
   HAPI deja la accion en el `RequestGroup`, sin recurso y con `cpg-action-condition-result` =
   `data-absent-reason: asked-unknown`. El codificador de serie la convierte en card. Por `$apply`
   no se ve porque el motor solo toma las acciones con `CommunicationRequest`.
5. **Texto de la card.** La card usa `title` y `description` de la accion y los `relatedArtifact`
   como links; el texto calculado en `dynamicValue` (`payload.contentString`) no aparece.
6. **Prefetch.** El discovery declara solo el Patient: no deriva los requisitos de datos del CQL.
   Todos los recursos que el cliente mande en `prefetch` pasan a `data`.
7. **Registro de servicios.** Un listener de cambios registra las PlanDefinition. Si se cargan
   mientras HAPI termina de arrancar, puede no verlas; alcanza con actualizarlas.
   Los scripts de prueba lo hacen si el servicio no aparece.
8. **Base H2 no persistente.** En esta imagen la base no queda en el volumen `hapi-data`: al
   reiniciar HAPI se pierden las guias. `probar-hapi.mjs` y `probar-diabetes.mjs` las recargan.
9. **`draftOrders`.** El servicio de serie solo pasa `context.draftOrders` como parametro CQL
   `draftOrders`; una regla que busca la propuesta con `[MedicationRequest]` no la ve.

## Para reportar a los proyectos

- hapi-fhir: declarar `cdsHooksObjectMapperFactory` como `JsonMapper`.
- clinical-reasoning: `terminologyEndpoint` configurable en el servicio CDS; no emitir cards si el
  resultado del `$apply` trae errores ni para acciones cuya condicion no dio `true`.

Si se aceptan, la extension se reduce o desaparece.
