# Servicios del laboratorio

Compilar primero la extension de CDS Hooks (`node scripts/compilar-extension-cds.mjs`): sin ella
HAPI 9.0.0 no arranca con CDS Hooks activado. Despues, ejecutar
`docker compose -f infra/compose.yaml up -d` desde la raiz.
HAPI FHIR R4 en localhost:8080, adaptador del motor en localhost:8090, fachada de
terminologia en localhost:8099 y registro Verdaccio en localhost:4873. Las imagenes
estan fijadas por digest. La fachada consulta SnowstormX (`TX_BASE`) y requiere
acceso a Internet; busca los ValueSets intensionales en HAPI (`CONTENT_BASE`).

Componentes previstos:

- HAPI FHIR: almacenamiento de recursos y consulta de capacidades.
- Guideline Engine: evaluación de las reglas y respuesta de QRPH-64.
- Registro NPM local: distribución de paquetes de guías para QRPH-61/62/63.
- Terminologia: expansion de ValueSets ECL de SNOMED CT para el motor CQL.

Esperar a que HAPI responda `/fhir/metadata` antes de cargar las guias.
Ver [el manual de ejecucion](../docs/02-ejecucion.md) para pruebas, paquetes,
validacion y limites de conformidad.
