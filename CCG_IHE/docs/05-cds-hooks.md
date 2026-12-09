# Paso 5: CDS Hooks con el modulo oficial de HAPI

Objetivo: ejecutar las reglas CQL por CDS Hooks con el modulo que trae HAPI
(`hapi-fhir-server-cds-hooks` mas el servicio CDS de Clinical Reasoning), sin escribir un servicio
propio. Se probo con la regla [`diabetes-jm`](../guias/diabetes-jm/README.md).

## Resumen

El modulo de serie no sirve para estas reglas, por tres problemas. Una extension chica, cargada por
el mecanismo de extension oficial de la imagen, los corrige sin recompilar HAPI ni cambiar la imagen:

| Problema del modulo de serie | Con la extension |
|---|---|
| HAPI 9.0.0 no arranca con CDS Hooks activado (bug de Spring/Jackson 3) | Arranca |
| El `$apply` del servicio CDS no recibe `terminologyEndpoint`: las ECL de SNOMED CT fallan | Usa la fachada de terminologia |
| Si una condicion CQL falla, emite la card igual (falla abierta) | Responde error, sin cards |

Resultado en el HAPI 9.0.0 del laboratorio: 7/7 escenarios por CDS Hooks
(`node scripts/probar-cds-hooks.mjs`), y con la fachada caida el hook responde 500 sin cards. Las
pruebas de `$apply` siguen igual (40/40 por HAPI y por el motor, 9/9 de diabetes).

## La extension

Codigo en [`extensiones/cds-hooks`](../extensiones/cds-hooks/README.md), dos clases Java:

- `CdsHooksExtensionConfig`:
  - redeclara el bean `cdsHooksObjectMapperFactory` con tipo `JsonMapper`;
  - registra `TerminologyCdsCrService` como servicio CDS de R4 en el `ICdsCrServiceRegistry` de
    Clinical Reasoning.
- `TerminologyCdsCrService` extiende `CdsCrService`:
  - `encodeParams` agrega `terminologyEndpoint` (variable `CCG_TERMINOLOGY_ENDPOINT`);
  - `encodeResponse` busca OperationOutcome con errores en el resultado del `$apply` (Parameters,
    Bundle y recursos contenidos) y, si hay, lanza una excepcion en vez de devolver cards.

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

## Escenarios (`scripts/probar-cds-hooks.mjs`)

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
4. **Texto de la card.** La card usa `title` y `description` de la accion y los `relatedArtifact`
   como links; el texto calculado en `dynamicValue` (`payload.contentString`) no aparece.
5. **Prefetch.** El discovery declara solo el Patient: no deriva los requisitos de datos del CQL.
   Todos los recursos que el cliente mande en `prefetch` pasan a `data`.
6. **Registro de servicios.** Un listener de cambios registra las PlanDefinition. Si se cargan
   mientras HAPI termina de arrancar, puede no verlas; alcanza con actualizarlas.
   `probar-cds-hooks.mjs` lo hace si el servicio no aparece.
7. **Base H2 no persistente.** En esta imagen la base no queda en el volumen `hapi-data`: al
   reiniciar HAPI se pierden las guias. `probar-hapi.mjs` y `probar-diabetes.mjs` las recargan.
8. **Las PlanDefinition de `alertas-medicamentos` no tienen trigger**, asi que no se publican como
   servicios. Para usarlas por CDS Hooks habria que agregarles un trigger (por ejemplo
   `order-select`) y mandar la prescripcion propuesta en `draftOrders`.

## Para reportar a los proyectos

- hapi-fhir: declarar `cdsHooksObjectMapperFactory` como `JsonMapper`.
- clinical-reasoning: `terminologyEndpoint` configurable en el servicio CDS, y no emitir cards si el
  resultado del `$apply` trae errores.

Si se aceptan, la extension se reduce o desaparece.
