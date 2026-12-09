# Paso 5: CDS Hooks con el modulo oficial de HAPI (exploracion)

Objetivo: ejecutar las reglas CQL por CDS Hooks usando el modulo de CDS Hooks que trae HAPI
(`hapi-fhir-server-cds-hooks` mas el servicio CDS de Clinical Reasoning), sin escribir un
servicio propio. Se probo con la regla [`diabetes-jm`](../guias/diabetes-jm/README.md).

## Resumen

| Pregunta | Resultado |
|---|---|
| ¿La imagen HAPI 9.0.0 del laboratorio trae el modulo? | Si, apagado (`hapi.fhir.cdshooks.enabled: false`) |
| ¿Arranca al activarlo en 9.0.0? | **No**: HAPI no inicia (bug de Spring/Jackson 3, ver abajo) |
| ¿Funciona en la imagen oficial anterior, 8.12.0? | Si: discovery y llamada al hook responden |
| ¿Publica las PlanDefinition como servicios? | Si, automaticamente, con el trigger `named-event` como hook |
| ¿Resuelve ECL de SNOMED CT? | **No**: el servicio CDS no pasa `terminologyEndpoint` al `$apply` |
| ¿Que pasa si una condicion CQL falla? | **Emite la card igual** (falla abierta) |

Conclusion: por ahora el modulo oficial no sirve para estas reglas. Las reglas que dependen
de SNOMED CT tienen que seguir ejecutandose con `$apply` mas `terminologyEndpoint` (el motor
del laboratorio), o con un servicio CDS Hooks propio que haga esa llamada.

## 1. HAPI 9.0.0 no arranca con CDS Hooks

Se activa con `HAPI_FHIR_CDSHOOKS_ENABLED=true`. Con la imagen
`hapiproject/hapi@sha256:08afec00...` (9.0.0, la del compose) el contexto Spring falla:

```
No qualifying bean of type 'tools.jackson.databind.json.JsonMapper' available ...
@Qualifier("cdsHooksObjectMapperFactory")
```

`CdsHooksConfig` declara el bean `cdsHooksObjectMapperFactory` con tipo
`tools.jackson.databind.ObjectMapper`, pero `cdsServiceRegistry` y `cdsConfigService` piden
`JsonMapper` (subclase). Spring resuelve por el tipo declarado y no encuentra candidato. Es un
resto de la migracion a Jackson 3. No hay imagen oficial posterior (`latest` = 9.0.0). Corregirlo
requiere recompilar HAPI o agregar un bean, es decir, modificar el servidor.

Ademas, la base H2 de esta imagen no queda en el volumen `hapi-data`: al reiniciar HAPI se
pierden las guias cargadas. `probar-hapi.mjs` y `probar-diabetes.mjs` las vuelven a cargar.

## 2. Prueba en HAPI 8.12.0

Se levanto aparte, sin tocar el laboratorio:

```bash
docker run -d --name hapi-cds-test --network ccg-ihe_default -p 127.0.0.1:8081:8080 \
  -e HAPI_FHIR_FHIR_VERSION=R4 -e HAPI_FHIR_CR_ENABLED=true \
  -e HAPI_FHIR_CQL_USE_EMBEDDED_LIBRARIES=true -e HAPI_FHIR_CDSHOOKS_ENABLED=true \
  hapiproject/hapi@sha256:0ff86aac4c7bd13a1ee226444a70263bb46ed1c28ef543c30a44f865b80ca04e
FHIR_BASE=http://localhost:8081/fhir node scripts/probar-diabetes.mjs   # carga la guia
CDS_BASE=http://localhost:8081 node scripts/probar-cds-hooks.mjs
```

Al cargar la PlanDefinition, `GET /cds-services` la publica:

```json
{"services": [{"hook": "patient-view", "id": "DM2024OGTT01",
  "title": "Diagnostic support: type 2 diabetes mellitus, OGTT pathway (CQL)",
  "prefetch": {"item1": "Patient?_id={{context.patientId}}"}}]}
```

- El prefetch declarado es solo el Patient: no se derivan los requisitos de datos del CQL.
  El cliente puede mandar mas recursos en `prefetch` y todos pasan al parametro `data`.
- `POST /cds-services/DM2024OGTT01` con `hook: patient-view` devuelve cards. La card usa el
  `title` y la `description` de la accion y los `relatedArtifact` como links; el texto
  calculado en `dynamicValue` (`payload.contentString`) no aparece.

### Como arma el `$apply`

`CdsParametersEncoderService` (cqf-fhir-cr-hapi) traduce el pedido CDS Hooks a parametros de
`$apply`: `subject` (patientId), `practitioner` (userId), `encounter` (encounterId),
`parameters` (contexto, incluidas `draftOrders`) y `data` (recursos del prefetch). No hay forma
de pasar `terminologyEndpoint`, asi que los ValueSets se buscan en la base del propio HAPI y la
fachada de terminologia no participa.

### Falla abierta

Sin terminologia, la condicion `DM-2024-OGTT-01 Applies` falla con
`ValueSet ... requires $expand to support correctly, and $expand is not available`. Por
`$apply`, ese error vuelve como OperationOutcome y no hay recomendacion. Por CDS Hooks la card
**se emite igual**:

| Escenario | Esperado | CDS Hooks 8.12 |
|---|---|---|
| Sin datos | sin card | sin card |
| Dos OGTT en dias distintos | card | card |
| Dos OGTT el mismo dia | sin card | sin card |
| Un OGTT + fiebre (no es sintoma) | sin card | **card** |
| Un OGTT + poliuria | card | card (por la falla, no por la regla) |
| Un OGTT + cetoacidosis diabetica | card | card (por la falla, no por la regla) |
| Dos OGTT + diabetes tipo 2 ya registrada | sin card | **card** (no suprime) |

Los casos sin Condition no evaluan ValueSets y dan el resultado correcto.

### Intento: precargar las expansiones en HAPI

Se probo guardar en HAPI los ValueSets ya expandidos (pedidos a la fachada), para que el
servicio CDS los encuentre localmente. Funciona para el ValueSet intensional y para
`ecl/<< 44054006`, pero HAPI rechaza el de la crisis hiperglucemica:
`HAPI-1768: URL exceeds maximum length (200): 401`. HAPI indexa `ValueSet.url` con un maximo de
200 caracteres, y las URL `ecl/` largas no se pueden guardar. Aunque se pudieran, no sirve para
ValueSets dinamicos como el del alergeno en `alertas-medicamentos`, que dependen del paciente.

## Opciones

1. **Servicio CDS Hooks propio delante del motor**: recibe el hook, arma `$apply` con
   `terminologyEndpoint` (como ya hace el motor), revisa los OperationOutcome y traduce el
   resultado a cards. Mantiene la semantica de "si falla, 502" y no toca HAPI.
2. **Usar el servicio IHTSDO/snomed-fhir-cds-service**, que ya es un servicio CDS Hooks con el
   mismo motor de Clinical Reasoning embebido y ejecuta esta misma regla.
3. **Esperar o contribuir arreglos a HAPI**: el bean de Jackson 3, un `terminologyEndpoint`
   configurable para el servicio CDS y no emitir cards cuando la condicion falla.
