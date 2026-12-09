# Extension de CDS Hooks para HAPI

Corrige el modulo de CDS Hooks de HAPI 9.0.0 para las reglas del laboratorio. Se carga por el
mecanismo de extension oficial de la imagen (`/app/extra-classes` y
`hapi.fhir.custom-bean-packages`), sin recompilar HAPI. Ver [el analisis](../../docs/05-cds-hooks.md).

| Clase | Que hace |
|---|---|
| `CdsHooksExtensionConfig` | Redeclara el bean `cdsHooksObjectMapperFactory` como `JsonMapper` (HAPI 9.0.0 no arranca sin esto) y registra `TerminologyCdsCrService` para R4 |
| `TerminologyCdsCrService` | Agrega `terminologyEndpoint` (`CCG_TERMINOLOGY_ENDPOINT`) al `$apply` y no devuelve cards si el resultado trae errores |

## Compilar

```bash
node scripts/compilar-extension-cds.mjs
```

Saca `main.war` de la imagen HAPI fijada en `infra/compose.yaml` (lo guarda en `tmp/hapi-war`) y
compila con `eclipse-temurin` 21 en Docker. Las clases quedan en `classes/`, que no se versiona y
que el compose monta en `/app/extra-classes`. Recompilar al cambiar la imagen HAPI.

## Probar

```bash
node scripts/probar-diabetes.mjs
node scripts/probar-cds-hooks.mjs
```
