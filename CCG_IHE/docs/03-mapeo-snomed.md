# Paso 3: SNOMED CT en las reglas CQL

Estado: implementado en la version 0.3.0. Reemplaza los codigos locales
`https://example.org/ccg/CodeSystem/{medicamentos,categorias-alergia}` por SNOMED CT.
Las tres reglas siguen en CQL, pero los conjuntos de productos se definen con ECL sobre
toda la jerarquia de SNOMED CT y se resuelven en tiempo de ejecucion con el parametro
`terminologyEndpoint` de `$apply` (CPG).

Todos los identificadores se verificaron el 2026-12-08 contra SnowstormX
(`https://implementation-demo.snomedtools.org/fhir`), Edicion Internacional
`http://snomed.info/sct/900000000000207008/version/20260701`.

Referencia de uso por nivel de producto:
[SNOMED CT Drug Model Implementation Guide](https://docs.snomed.org/implementation-guides/drug-model-implementation-guide).
Para soporte a la decision recomienda MP en interacciones, MPF en logica dependiente
de la forma farmaceutica y clinical drug (CD) para validar dosis; la prescripcion se
hace a nivel CD.

## Objetivo

En la version 0.2.4 las reglas funcionaban porque el CQL tenia `case` sobre 14 codigos
locales: categorias de alergia, rangos de dosis y 8 pares de interaccion. Con SNOMED CT
la guia:

- acepta cualquier producto real de la HCE (generico, forma farmacologica o clinical drug),
  no solo los 14 del Excel;
- detecta combinaciones (amoxicilina + acido clavulanico, por ejemplo);
- acepta alergias registradas como sustancia, producto o hallazgo ("Allergy to penicillin"),
  a cualquier nivel de la jerarquia, sin categorias;
- se alinea con IPS, que usa SNOMED CT para alergias y medicamentos.

Fuera de alcance: reactividad cruzada que no este en la jerarquia (penicilinas y
cefalosporinas, por ejemplo), excipientes y dosis por periodo o por via.

## Principio de validacion

**Si no hay informacion, no hay alerta.** Un dato ausente no genera alerta ni
contraindicacion: la regla correspondiente simplemente no se dispara.

- Sin `AllergyIntolerance`, no hay alerta de alergia.
- Sin peso o sin dosis, la regla de dosis no se evalua.
- Un producto que no pertenece a ningun conjunto de la guia no dispara reglas.

El motor responde 422 solo ante pedidos mal formados o inconsistentes: no es un
`Parameters`, falta `subject` o `encounter`, hay recursos de otro paciente o de otro
encuentro, no hay exactamente una prescripcion propuesta, o un peso o una dosis
presentes tienen valores o unidades invalidos. Si el servidor de terminologia no
responde, la evaluacion falla y el motor devuelve 502, nunca "sin alerta".

## Arquitectura

```mermaid
flowchart LR
  Motor[Motor didactico] -->|r5.apply + terminologyEndpoint| HAPI[HAPI FHIR + Clinical Reasoning]
  HAPI -->|ValueSet?url=ECL| Fachada[terminologia/servidor.mjs]
  Fachada -->|ValueSet/$expand| TX[SnowstormX]
  Fachada -->|ValueSet con expansion| HAPI
```

### Como resuelve HAPI los ValueSets

Verificado en HAPI 9.0.0 (la misma imagen que fija `infra/compose.yaml`), que incluye
Clinical Reasoning 4.16 y el motor CQL 5.7:

1. Si `$apply` recibe `terminologyEndpoint`, Clinical Reasoning arma un
   `ProxyRepository` que envia las lecturas y busquedas de ValueSet y CodeSystem a ese
   servidor.
2. El operador `in` de CQL siempre expande: busca el ValueSet por URL y usa, en orden,
   la expansion incluida en el recurso, un `$expand` de instancia o una expansion
   ingenua del `compose`. No usa `$validate-code`.
3. En `cqf-fhir-utility` 4.16 los `invoke` de instancia de `ProxyRepository` no estan
   implementados (devuelven `null`): el `$expand` remoto nunca se envia.
4. SnowstormX expande ValueSets implicitos (`?fhir_vs=ecl/...`) pero no los devuelve en
   una busqueda por URL.

Por eso la guia usa ValueSets implicitos y el laboratorio agrega una fachada
(`terminologia/servidor.mjs`, sin dependencias) que responde la busqueda por URL con el
ValueSet ya expandido. Detalles que resuelve:

- **Escape de busqueda FHIR.** HAPI envia las comas de la ECL como `\,`; la fachada las
  desescapa.
- **Paginacion.** Expande de a 1000 conceptos hasta completar el total.
- **Version fija.** Envia `system-version` con `SNOMED_VERSION`; la respuesta registra la
  version que respondio.
- **Expansion vacia.** Clinical Reasoning trata una expansion sin codigos como
  inexistente y falla. Para un conjunto vacio (el alergeno "No known allergy" no aporta
  sustancias) la fachada devuelve un marcador de otro sistema de codigos
  (`urn:ietf:rfc:3986`), que nunca coincide con un codigo SNOMED CT.
- **Cache** por URL (`CACHE_TTL_SECONDS`). HAPI tambien conserva las expansiones entre
  peticiones.

No hizo falta modificar HAPI. Con un `ProxyRepository` completo y un servidor que
resuelva ValueSets implicitos en la busqueda por URL, la fachada sobraria: queda como
mejora a proponer en Clinical Reasoning.

### ValueSets dinamicos

CQL 1.5 permite construir un ValueSet en tiempo de ejecucion. Hay que calificar el tipo
como `System.ValueSet`, porque `ValueSet` a secas se resuelve al recurso FHIR:

```cql
define function Contiene(codigos List<System.Code>, ecl String):
  exists (codigos C where C in System.ValueSet { id: 'http://snomed.info/sct?fhir_vs=ecl/' + ecl })
```

Esto permite que la regla de alergia arme la ECL con el codigo del alergeno del
paciente. Los codigos se convierten a `System.Code` a mano (funcion `Snomed`) porque
`in` sobre un `FHIR.CodeableConcept` requiere FHIRHelpers, que la guia no carga.

## Decisiones

### D1. Medicamentos

`MedicationRequest.medicationCodeableConcept` se codifica con un producto SNOMED CT
(`< 763158003 |Medicinal product|`). Los casos de prueba usan un CD oral y conservan el
codigo local como segundo `coding`, como alias de transicion. La correspondencia esta en
`guias/alertas-medicamentos/snomed.json`.

| Codigo local | Sustancia | MP ("X only product") | CD de prueba |
| --- | --- | --- | --- |
| amoxicilina | 372687004 Amoxicillin | 774586009 | 1148481002 Amoxicillin 200 mg oral tablet |
| ampicilina | 387170002 Ampicillin | 774590006 | 323571002 Ampicillin 500 mg oral capsule |
| trimetoprima-sulfametoxazol | 363528007 Sulfamethoxazole + 387179001 Trimethoprim | 777642002 | 409619002 Sulfamethoxazole 100 mg and trimethoprim 20 mg oral tablet |
| ibuprofeno | 387207008 Ibuprofen | 776287003 | 370192006 Ibuprofen 100 mg oral tablet |
| diclofenaco | 7034005 Diclofenac | 775563008 | 374627000 Diclofenac sodium 50 mg oral tablet |
| paracetamol | 387517004 Paracetamol | 777067000 | 1172863005 Acetaminophen 1 g oral tablet |
| warfarina | 372756006 Warfarin | 777947006 | 375383004 Warfarin sodium 6 mg oral tablet |
| enalapril | 372658000 Enalapril | 775758007 | 318851002 Enalapril maleate 5 mg oral tablet |
| metformina | 372567009 Metformin | 776713006 | 376701008 Metformin hydrochloride 1 g oral tablet |
| omeprazol | 387137007 Omeprazole | 776991000 | 317307004 Omeprazole 40 mg oral tablet |
| losartan | 373567002 Losartan | 776577001 | 318956006 Losartan potassium 50 mg oral tablet |
| ciprofloxacino | 372840008 Ciprofloxacin | 775261009 | 783331005 Ciprofloxacin (as ciprofloxacin hydrochloride) 750 mg oral tablet |
| azitromicina | 387531004 Azithromycin | 774722005 | 1148505006 Azithromycin 600 mg oral tablet |
| loratadina | 386884002 Loratadine | 776572007 | 320822001 Loratadine 10 mg oral tablet |

### Agrupador de productos por principio activo

Todas las reglas usan el mismo patron para "productos que contienen la sustancia S":

```
< 763158003 |Medicinal product| :
    << 127489000 |Has active ingredient| =
       ( << S OR ( < 105590001 |Substance| : 738774007 |Is modification of| = << S ) )
```

Dos detalles, verificados en SnowstormX, hacen falta para no perder productos:

1. **`<< 127489000` en el atributo.** En la forma inferida, los CD solo tienen
   762949000 |Has precise active ingredient|, subtipo de *Has active ingredient*. Con
   `127489000 =` a secas, el CD 1231362003 (amoxicilina 400 mg + clavulanico 57 mg) no
   entra en el conjunto de productos con penicilina.
2. **Modificaciones en el valor.** El ingrediente preciso de un CD suele ser una sal, y
   una sal no es subtipo de su base sino una modificacion: 63167009 |Warfarin sodium|
   tiene `738774007 |Is modification of| = 372756006 |Warfarin|`. Sin esa rama, ninguno
   de los 11 CD de warfarina entra en el conjunto.

| Conjunto | `127489000 =` | `<< 127489000 =` | `<< 127489000 =` + modificaciones |
| --- | --- | --- | --- |
| productos con penicilina | 145 | 282 | 282 |
| productos con AINE | 647 | 1027 | 1027 |
| productos con warfarina | 6 | 6 | 17 |
| productos con ibuprofeno | 44 | 85 | 88 |
| productos con amoxicilina | — | 46 | 55 |

Para un medicamento con varias sustancias (trimetoprima-sulfametoxazol) el conjunto es
la interseccion (`AND`) de los conjuntos de cada sustancia.

`$subsumes` solo no alcanza: devuelve `not-subsumed` entre una base y su sal, entre un
hallazgo y una sustancia, y entre una sustancia y un producto. La pertenencia a una ECL
(`B AND << A`) cubre la subsuncion y ademas sales, ingredientes y formas.

### D2. Alergia: sin categorias

Las categorias de alergia desaparecen: la agregacion la da el nivel del alergeno
registrado.

- Alergia a 764146007 |Penicillin| (la clase): alerta con cualquier producto que
  contenga una penicilina.
- Alergia a 372687004 |Amoxicillin|: alerta solo con productos que contengan amoxicilina
  o una de sus sales.

Consecuencia aceptada: la guia no asume reactividad cruzada fuera de la jerarquia. Una
alergia registrada a amoxicilina no alerta una ampicilina.

Una sola ECL normaliza las tres formas de `AllergyIntolerance.code` (A es el alergeno):

```
Sustancias(A) = ( ( A AND < 105590001 )                  -- sustancia
               OR ( ( A . 246075003 ) AND < 105590001 )  -- hallazgo: su agente causal
               OR ( A . << 127489000 )                   -- producto: sus principios activos
               OR ( ( A . 246075003 ) . << 127489000 ) ) -- hallazgo cuyo agente es un producto

< 763158003 |Medicinal product| :
    [0..0] 411116001 |Has manufactured dose form| = dose-forms-locales,
    << 127489000 |Has active ingredient| =
       ( << Sustancias(A) OR ( < 105590001 |Substance| : 738774007 |Is modification of| = << Sustancias(A) ) )
```

Verificado: 764146007 y 91936005 |Allergy to penicillin| normalizan a 764146007;
1148481002 (CD de amoxicilina) y 372687004 normalizan a 372687004.

Se consideran solo alergias con `clinicalStatus = active` y sin
`verificationStatus = refuted`. Las declaraciones de ausencia (716186003 |No known
allergy| y sus subtipos) no aportan sustancias y no generan alerta.

**Politica de vias (decision clinica).** Los productos de uso local no generan alerta
de alergia: `dose-forms-locales` es
`<< 740596000 |Cutaneous dose form| OR << 385276004 |Ocular dose form| OR
<< 385277008 |Otic dose form| OR << 385290001 |Nasal dose form| OR
<< 385292009 |Vaginal dose form| OR << 385273007 |Dental dose form|`. Las formas
transdermica, oromucosa y rectal se mantienen porque tienen absorcion sistemica. Con
764146007, el conjunto pasa de 282 a 279 productos: quedan afuera los oftalmicos de
penicilina V (por ejemplo, 785159004 *Penicillin V potassium 3 mg/mL eye solution*).

**Datos de prueba.** Las categorias del Excel pasan a ser como se codifica la alergia de
los pacientes de prueba: "penicilina" como 764146007, "aines" como 372665008
|Non-steroidal anti-inflammatory agent|, "sulfas" como 372788003 |Sulfonamide
antibacterial| y "ninguna" como 716186003 |No known allergy|. Los 20 casos del Excel dan
el mismo resultado que en la version 0.2.4.

**Alineacion con IPS.** En IPS 2.0.1, `AllergyIntolerance.code` esta ligado (preferred)
a `allergies-intolerances-uv-ips`, solo SNOMED CT: productos, sustancias, propensiones y
`<< 716186003`. Las tres formas anteriores entran en ese ValueSet. El CodeSystem propio
de IPS 1.1.0 (`absent-unknown-uv-ips`) ya no esta en 2.0.1; un codigo de ese sistema no
es SNOMED CT y no genera alerta. CCG 1.0.0 todavia depende de IPS 1.1.0.

### D3. Dosis

La concentracion (strength) es parte del producto y SNOMED CT la modela en el CD por
ingrediente; el rango en mg/kg es conocimiento terapeutico y no esta en SNOMED CT. En
0.3.0 la tabla del Excel sigue en el CQL (`Rangos`): cada fila tiene la ECL de los
productos del medicamento y su rango, y se usa la primera fila a la que pertenece el
producto propuesto. La dosis sigue llegando en mg.

Con esto los productos combinados se evaluan con el rango de su primer componente con
fila en la tabla (amoxicilina + clavulanico usa el rango de la amoxicilina), y la
comparacion es sobre la dosis total en mg.

Trabajo pendiente: calcular los mg del ingrediente a partir de la concentracion del CD
(`Medication.ingredient.strength`, completado desde los atributos del CD si la HCE manda
solo el codigo) y de la cantidad en unidades de presentacion, con la base de la
concentracion (BoSS) del CD:

| Base de la concentracion | Medicamentos |
| --- | --- |
| Una sola, la base | amoxicilina, ampicilina, ibuprofeno, paracetamol, omeprazol, ciprofloxacino, azitromicina, loratadina; TMP-SMX (una por componente) |
| Una sola, una sal | warfarina (63167009), enalapril (387165009), metformina (109083009), losartan (108582002) |
| Dos | diclofenaco (62039007 sodico y 108515008 potasico) |

Decisiones para ese paso: los rangos del Excel se interpretan en la sustancia de
dosificacion habitual (la BoSS de los CD internacionales); se compara solo si la BoSS
esta entre las aceptadas; diclofenaco sodico y potasico son equivalentes mg a mg; no se
usan factores de conversion sal-base.

### D4. Interacciones

SNOMED CT no modela interacciones: los 8 pares del Excel siguen en el CQL. Cada extremo
es un conjunto de productos (agrupador de D1), y hay interaccion si el producto propuesto
pertenece a un extremo y algun medicamento activo al otro. Asi se detectan a traves de
combinaciones: el producto amoxicilina + omeprazol + rifabutina (830064001) activa los
pares warfarina-amoxicilina y warfarina-omeprazol. Un par se puede escribir a nivel de
clase (por ejemplo, warfarina + 372665008 AINE) cambiando solo la sustancia de la ECL.

### D5. Contraindicaciones (extension)

No estan en el Excel, pero usan el mismo mecanismo: una `Condition` activa en `<< D` y
el producto propuesto en el conjunto de la sustancia S. Para hallazgos `$subsumes`
tambien funciona porque es IS-A; en CQL se escribe igual, con `Contiene`.

### D6. Peso y unidades

El peso se mantiene en LOINC 29463-7, que exigen los perfiles de signos vitales de FHIR e
IPS. Las dosis siguen en UCUM (`mg`, `kg`).

### D7. Edicion de despliegue

En un pais la HCE prescribe productos de la extension nacional. Las reglas no cambian:
la ECL es la misma y, si la extension sigue el modelo de medicamentos internacional, sus
productos descienden de los MPF y CD internacionales y heredan sus atributos. Lo que
cambia es el servidor y la version (`TX_BASE`, `SNOMED_VERSION`); no hay paquetes por
edicion ni expansiones en el paquete.

Verificacion con la Edicion Argentina (`http://snomed.info/sct/11000221109`):

| Conjunto (mismas ECL) | Internacional | Argentina |
| --- | --- | --- |
| productos con penicilina (sin vias locales) | 279 | 740 |
| productos con AINE (sin vias locales) | 913 | 2009 |
| productos con warfarina | 17 | 21 |
| Todos los productos (`< 763158003`) | 25246 | 45831 |

| Control de cobertura | Internacional | Argentina |
| --- | --- | --- |
| Descienden de un producto con penicilina pero no entran en el conjunto | 0 | 0 |
| Formas farmaceuticas fuera de 736542009 \|Pharmaceutical dose form\| | 0 | 0 |
| Ingredientes fuera de 105590001 \|Substance\| | 0 | 0 |
| Productos sin principio activo modelado | 22 | 320 |

Los 320 productos argentinos sin principio activo son vacunas, nutricion parenteral,
radiofarmacos y similares; ninguno corresponde a los 14 medicamentos de la guia.

## Casos de prueba

Los 29 casos de la version 0.2.4 se regeneraron con codigos SNOMED CT y conservan sus
resultados. Casos nuevos:

| Caso | Esperado |
| --- | --- |
| `alergia-hallazgo`: alergia 91936005 y amoxicilina | alerta de alergia |
| `alergia-producto`: alergia al CD de amoxicilina y amoxicilina + clavulanico | alerta de alergia |
| `alergia-sin-reactividad-cruzada`: alergia a amoxicilina y ampicilina | sin alerta |
| `alergia-via-local`: alergia a penicilina y colirio de penicilina V | sin alerta |
| `alergia-refutada`: alergia a penicilina refutada y amoxicilina | sin alerta |
| `alergia-ciprofloxacino`: alergia fuera de las antiguas categorias | alerta de alergia |
| `sin-alergias`: sin `AllergyIntolerance` | sin alerta, sin 422 |
| `sin-peso`: sin peso y dosis alta | sin alerta, sin 422 |
| `fuera-de-la-guia`: amlodipina con warfarina activa | sin alerta |
| `dosis-producto-combinado`: amoxicilina + clavulanico 5000 mg en 70 kg | alerta de dosis |
| `interaccion-producto-combinado`: 830064001 con warfarina activa | alerta de interaccion |

Resultado: 40 de 40 casos aprobados contra HAPI y a traves del motor; 11 pruebas de
contrato aprobadas. La [tabla de escenarios](04-escenarios.md) detalla los 40 casos. Con el servicio de terminologia detenido, el motor devuelve 502.

## Hallazgos

1. **Posible error de contenido: iclaprim.** 725576004 |Iclaprim| aparece como hijo de
   372788003 |Sulfonamide antibacterial| ademas de *Trimethoprim and/or trimethoprim
   derivative*. Es una diaminopirimidina y no deberia tener estructura de sulfonamida.
   Una alergia registrada a las sulfonamidas antibioticas alertaria un producto con
   iclaprim.
2. **Nombre de la clase de penicilinas.** El FSN de 764146007 es *Substance with
   penicillin structure (substance)* y su sinonimo preferido es *Penicillin*.
3. **419199007 no sirve como raiz.** En esta edicion la raiz para alergias es
   609328004 |Allergic disposition|.
4. **SCTID con namespace de extension.** Algunos productos de la Edicion Internacional
   tienen SCTID con namespace de extension. El namespace indica solo donde se genero el
   identificador; quien mantiene el concepto lo indica el modulo, que cambia al
   promoverse. No hay que filtrar por namespace; si hiciera falta, se filtra por
   `moduleId`.
5. **Errores contenidos.** HAPI informa la falla de una condicion como
   `OperationOutcome` contenido en el `RequestGroup`. El motor los busca en todo el
   resultado; antes solo miraba el primer nivel y una falla de terminologia podia
   aparecer como "sin alerta".

## Impacto en los artefactos CCG

- La `Library` declara `relatedArtifact` `depends-on` SNOMED CT con la version usada.
- Se elimina `CodeSystem-categorias-alergia`. `CodeSystem-medicamentos` queda como alias
  de transicion.
- El paquete no incluye expansiones: la guia depende de un servidor de terminologia que
  resuelva ValueSets implicitos de SNOMED CT, que se indica en `terminologyEndpoint`.
- La validacion con el HL7 Validator usa `-tx n/a`: no valida los codigos SNOMED CT.

## Preguntas abiertas

- Quien opera el servidor de terminologia en un despliegue real y con que edicion y
  version (`TX_BASE`, `SNOMED_VERSION`).
- Reportar a Clinical Reasoning los `invoke` de instancia no implementados de
  `ProxyRepository` y el tratamiento de expansiones vacias.
- Dosis por concentracion del CD (D3).
- Rendimiento: cada `in` expande el conjunto completo; con la cache de HAPI y de la
  fachada, la primera evaluacion de cada conjunto es la unica que consulta SnowstormX.
