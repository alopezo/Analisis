# Diabetes tipo 2, Jamaica 2024: regla DM-2024-OGTT-01

Regla traida de [IHTSDO/snomed-fhir-cds-service](https://github.com/IHTSDO/snomed-fhir-cds-service),
`knowledge-bases/smart/diabetes-jm`, commit `1df16d6` (licencia Apache 2.0). Los recursos y el CQL
se copiaron sin cambios para comprobar que contenido CPG escrito para otro motor corre en este
laboratorio con `$apply` de HAPI y la fachada de terminologia.

La regla sugiere diabetes tipo 2 cuando la glucemia a las 2 horas de una prueba de tolerancia oral
(113076002 con el calificador 123030002 |2 hours|) es de 11,1 mmol/L o mas en dos dias distintos, o
una vez con sintomas clasicos o crisis hiperglucemica. No se dispara si ya hay diabetes tipo 2
registrada (o un subtipo).

| Archivo | Rol |
|---|---|
| `cql/JMDiabetesElements.cql` | Criterios con logica de tres valores (`null` = desconocido) |
| `cql/JMDiabetesLogic.cql` | Expresion de la regla, supresion y texto de la tarjeta |
| `fhir/Library-*.json` | El mismo CQL embebido en Library |
| `fhir/ValueSet-dm-classic-hyperglycaemic-symptoms.json` | ValueSet intensional con filtro ECL (`constraint`) |
| `fhir/ActivityDefinition-JMDiabetesGuidance.json` | Recomendacion como `CommunicationRequest` |
| `fhir/PlanDefinition-DM2024OGTT01.json` | Regla ECA, trigger `patient-view` |

Usa las dos formas de ValueSet SNOMED CT:

- URL implicita `http://snomed.info/sct?fhir_vs=ecl/...` (crisis hiperglucemica con `MINUS`,
  diabetes tipo 2 y subtipos): la fachada la expande directamente.
- ValueSet intensional con URL propia (sintomas clasicos): la fachada lo busca en HAPI
  (`CONTENT_BASE`), traduce su `compose` a ECL y lo expande.

FHIRHelpers 4.0.1 lo provee HAPI (`HAPI_FHIR_CQL_USE_EMBEDDED_LIBRARIES`).

## Prueba

Con el laboratorio levantado:

```bash
node scripts/probar-diabetes.mjs
```

Carga los recursos en HAPI y corre 9 escenarios con `$r5.apply` (`OP='$apply'` para el `$apply`
R4, que devuelve CarePlan). Cubre: sin datos; un OGTT sin sintomas; dos OGTT en dias distintos y
el mismo dia; OGTT con poliuria (ValueSet intensional) y bajo el umbral; OGTT con cetoacidosis
diabetica (ECL implicita) y con cetoacidosis por diabetes tipo 1 (excluida por `MINUS`); y
supresion por diabetes tipo 2 registrada.
