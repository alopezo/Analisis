# Prototipo IHE CCG de alertas de medicamentos

Proyecto didáctico para comprender las transacciones QRPH-61, QRPH-62,
QRPH-63 y QRPH-64 mediante un ejemplo pequeño y trazable.

## Estado actual

Laboratorio con HAPI FHIR R4, motor CQL, interfaz de `$apply`, servicio de
terminologia SNOMED CT y registro NPM local.
Las reglas de alergia, dosis e interacciones se generan desde el Excel y evaluan
los medicamentos y alergias sobre toda la jerarquia de SNOMED CT.
Los artefactos siguen en estado draft y no se declara conformidad completa IHE CCG.
Los datos son ficticios y exclusivamente didacticos.

Ver [instrucciones de ejecucion y limites](docs/02-ejecucion.md).

## Organización

| Ruta | Contenido |
| --- | --- |
| `contexto/` | Documentación original del proyecto |
| `datos/` | Excel original, conservado sin cambios |
| `guias/alertas-medicamentos/` | Catálogo de reglas y borradores FHIR |
| `ejemplos/alergia/` | Entradas y resultados esperados del primer caso |
| `docs/` | Modelo, decisiones y pasos de implementación |
| `infra/` | Docker Compose: HAPI, motor y Verdaccio |
| `motor/` | Adaptacion de apply y comprobacion del contexto |
| `terminologia/` | Fachada de terminologia: expande ValueSets ECL en SnowstormX para el CQL |
| `paquetes/` | Paquete FHIR distribuible por NPM |
| `reportes/` | Evidencia de las ejecuciones y validaciones |
| `scripts/` | Comprobaciones locales de los archivos |

Empezar por [el primer caso](docs/01-caso-alergia.md).

## Comprobación local

Desde la raíz, en PowerShell:

```powershell
./scripts/validar-estructura.ps1
```

Esta comprobación verifica JSON, referencias locales y casos didácticos.
No sustituye un validador FHIR ni un motor de ejecución CCG.

## Etapas de trabajo

1. Mapeo FHIR y logica CQL de alergia: implementados.
2. Validacion de 10 artefactos con los perfiles declarados CCG/CPG: cero errores,
   tres advertencias con terminologia remota deshabilitada.
3. HAPI FHIR Docker y consulta de capacidades: implementados.
4. Flujo didactico de QRPH-64 con motor HAPI: implementado; conformidad completa pendiente.
5. Paquete 0.3.1 publicado, encontrado e instalado desde el registro NPM local;
   archivos recuperados verificados por SHA-256.
6. Dosis e interacciones: incorporadas, incluyendo limites e interaccion inversa.
7. SNOMED CT: medicamentos y alergias codificados en SNOMED CT; las reglas usan
   ValueSets ECL resueltos en tiempo de ejecucion por `terminologyEndpoint`
   ([diseno](docs/03-mapeo-snomed.md)).
8. Contenido externo: la regla de diabetes DM-2024-OGTT-01 de IHTSDO corre sin cambios
   ([guia](guias/diabetes-jm/README.md)).
9. CDS Hooks: modulo oficial de HAPI mas una extension que corrige el arranque en 9.0.0, usa la
   fachada de terminologia y solo emite cards de reglas aplicables. Las tres reglas de medicacion se
   publican como servicios `order-select` y pasan los 40 escenarios ([analisis](docs/05-cds-hooks.md)).

Pruebas: 40 escenarios de ejecucion aprobados, incluidos los 20 ejemplos del
Excel; once pruebas de contrato de entrada aprobadas. Ver la
[tabla de escenarios](docs/04-escenarios.md) y el
[resumen de evidencia](reportes/resumen.json).
