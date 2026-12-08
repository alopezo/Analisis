# Paso 1: alerta de alergia

Este documento registra el diseno inicial del paso 1. Para el estado implementado,
las reglas CQL y los servicios Docker, consultar [el manual de ejecucion](02-ejecucion.md).
Desde la version 0.3.0 las categorias se reemplazan por subsuncion en SNOMED CT y
los datos ausentes no generan `datos-insuficientes`: ver [el paso 3](03-mapeo-snomed.md).

## Objetivo

Representar una guía de alertas de medicamentos y una primera recomendación:
si la categoría del medicamento coincide con una alergia activa del paciente,
proponer revisar la prescripción y mostrar una alerta.

## Fuente y alcance

Fuente: `datos/cdss_farmacia_excel.xlsx`.
En `Medicamentos_Referencia!A1:D15` se encuentra el catálogo; la fila 2 asocia
Amoxicilina con Penicilina. `Prescripciones!A3:P3` contiene un caso positivo.
`Notas` aclara que los pacientes y las dosis son ficticios y pedagógicos.

La comparación por categoría reproduce una simplificación didáctica del Excel.
No modela reactividad cruzada ni sustituye una evaluación clínica.
En esta etapa se usan códigos locales explícitos, sin atribuirles códigos de
SNOMED CT o de otros sistemas terminológicos.

## Regla y contrato

Identificador: `alergia-medicamento`, versión `0.1.0`.

- Entrada: alergias activas del paciente, medicamento propuesto y catálogo de categorías.
- Condición: la categoría conocida del medicamento está en las alergias activas.
- Acción propuesta: mostrar alerta y solicitar revisión de la prescripción.
- Resultado positivo: `alerta`, código `ALERGIA_MEDICAMENTO`.
- Resultado negativo: `sin-alerta`; se refiere solamente a esta regla.
- Entrada incompleta o medicamento desconocido: `datos-insuficientes`.

Una lista vacía de alergias significa ausencia de alergias conocidas en el
ejemplo. `null` significa que falta el dato; no se interpreta como ausencia.
Los resultados esperados son una especificación local, no respuestas FHIR de `$apply`.

## Estructura FHIR propuesta

| Concepto | Recurso previsto | Estado |
| --- | --- | --- |
| Guía de alertas | PlanDefinition Folder | Borrador JSON |
| Recomendación por alergia | PlanDefinition CARD | Borrador JSON |
| Condición ejecutable | Library y lógica por definir | Pendiente |
| Acción de informar/revisar | ActivityDefinition | Pendiente |
| Paciente sintético | Patient | Pendiente |
| Alergia activa | AllergyIntolerance | Pendiente |
| Prescripción propuesta | MedicationRequest | Pendiente |
| Contexto de ejecución | Bundle y parámetros de `$apply` | Pendiente |
| Recomendación del motor | Recursos Request según contrato CPG/CCG | Pendiente |

Los PlanDefinition actuales contienen una condición expresada en texto.
No declaran perfiles CCG en `meta.profile` hasta completar y validar sus requisitos.
Las URL `https://example.org/ccg/...` son identificadores de demostración;
no son servicios desplegados.

## Criterio de cierre de esta etapa

Existe una guía con una regla identificada, una referencia entre ambos borradores,
un catálogo mínimo con procedencia y cuatro casos: alerta, sin alerta,
alergia desconocida y medicamento fuera del catálogo.

## Transacciones y componentes

| Transacción | Función | Componente previsto |
| --- | --- | --- |
| QRPH-61 | Buscar guías mediante `npm search` | Registro NPM |
| QRPH-62 | Recuperar una guía mediante `npm install` | Registro NPM |
| QRPH-63 | Publicar una guía mediante `npm publish` | Registro NPM |
| QRPH-64 | Aplicar la guía al contexto del paciente mediante `$apply` | Guideline Engine |

HAPI FHIR será el servidor de recursos del prototipo. Su almacenamiento REST
no demuestra por sí solo la ejecución de CCG; se verificará la configuración
del motor y su operación `$apply` antes de dar por implementada QRPH-64.

## Referencias técnicas consultadas

- [IHE CCG: búsqueda](https://profiles.ihe.net/QRPH/CCG/CCG_v2_x1.html)
- [IHE CCG: recuperación](https://profiles.ihe.net/QRPH/CCG/CCG_v2_x2.html)
- [IHE CCG: publicación](https://profiles.ihe.net/QRPH/CCG/CCG_v2_x3.html)
- [IHE CCG: aplicación](https://profiles.ihe.net/QRPH/CCG/CCG_v2_x4.html)
- [Perfil Folder](https://profiles.ihe.net/QRPH/CCG/StructureDefinition-ccg-card-folder.html)

Referencia de diseño inicial: CCG 1.0.0 y FHIR R4. No se declara conformidad.
