# Escenarios de prueba

La guia tiene tres reglas, y cada una es una CARD (PlanDefinition `eca-rule`) del
protocolo `alertas-medicamentos`:

| Regla | CARD | Expresion CQL | Que evalua |
| --- | --- | --- | --- |
| Alergia | `alergia-medicamento` | `Alergia` | El producto propuesto contiene una sustancia subsumida por un alergeno activo del paciente |
| Dosis | `dosis-medicamento` | `DosisFueraDeRango` | La dosis en mg esta fuera de peso x rango mg/kg del medicamento |
| Interaccion | `interaccion-medicamento` | `Interaccion` | El producto propuesto y un medicamento activo forman un par de la tabla |

Cada escenario es un pedido `$apply` completo y se evaluan siempre las tres reglas. Las
columnas Alergia, Dosis e Interaccion muestran el resultado esperado de cada regla;
**Foco** indica que regla se busca probar. Los datos de cada caso estan en
`ejemplos/fhir/` y el resultado esperado en `ejemplos/esperados/`.

Todos los medicamentos y alergias estan codificados en SNOMED CT. El CQL no contiene
ningun codigo de los productos de prueba, solo ECL sobre sustancias: para que un caso
alerte, el servidor de terminologia tiene que resolver que el producto del paciente
pertenece al conjunto (ver [el diseno](03-mapeo-snomed.md)).

## Resumen

| Regla | Escenarios con alerta esperada |
| --- | --- |
| Alergia | 9 |
| Dosis | 7 |
| Interaccion | 11 |
| Ninguna (sin alerta) | 15 |
| **Total de escenarios** | **40** |

`multiples-alertas` cuenta en las tres reglas.

## Ejemplos del Excel (20)

Prescripciones de la hoja `Prescripciones` del Excel original; `excel-NN` corresponde a
la fila con `id_prescripcion` NN. El resultado esperado sale de las celdas guardadas en
el Excel, que funcionan como oraculo independiente. Los rangos de dosis son peso x
minimo y peso x maximo en mg/kg de la hoja `Medicamentos_Referencia`. Las
categorias de alergia del Excel se codifican como 764146007 |Penicillin|, 372665008
|Non-steroidal anti-inflammatory agent|, 372788003 |Sulfonamide antibacterial| y
716186003 |No known allergy|. Dan el mismo resultado que en la version 0.2.4.

| Caso | Foco | Alergia | Dosis | Interaccion | Medicamento propuesto | Alergia registrada | Peso | Dosis | Medicamento activo | Que demuestra |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `excel-01` | Las tres | — | — | — | 1172863005 Acetaminophen 1 g oral tablet | 716186003 No known allergy | 70 kg | 800 mg | — | Paracetamol 800 mg dentro del rango (700-1050 mg); sin alergias conocidas ni medicamentos activos: ninguna regla se dispara. |
| `excel-02` | Alergia | **Alerta** | — | — | 1148481002 Amoxicillin 200 mg oral tablet | 764146007 Penicillin | 65 kg | 1500 mg | — | Alergia a la clase penicilina y un comprimido de amoxicilina: el producto se resuelve a su ingrediente, que esta bajo penicilina. Dosis en rango (1300-2600 mg). |
| `excel-03` | Interaccion | — | — | **Alerta** | 370192006 Ibuprofen 100 mg oral tablet | 716186003 No known allergy | 55 kg | 300 mg | 375383004 Warfarin sodium 6 mg oral tablet | Ibuprofeno con warfarina sodica activa: par warfarina-ibuprofeno; la sal entra en el conjunto de warfarina por Is modification of. |
| `excel-04` | Dosis | — | **Alerta** | — | 783331005 Ciprofloxacin (as ciprofloxacin hydrochloride) 750 mg oral tablet | 716186003 No known allergy | 80 kg | 2000 mg | — | Ciprofloxacino 2000 mg supera el maximo (80 kg x 20 mg/kg = 1600 mg). |
| `excel-05` | Alergia | **Alerta** | — | — | 409619002 Sulfamethoxazole 100 mg and trimethoprim 20 mg oral tablet | 372788003 Sulfonamide antibacterial | 60 kg | 500 mg | — | Alergia a las sulfonamidas antibioticas y trimetoprima-sulfametoxazol: el sulfametoxazol esta bajo la clase. |
| `excel-06` | Interaccion | — | — | **Alerta** | 370192006 Ibuprofen 100 mg oral tablet | 716186003 No known allergy | 90 kg | 500 mg | 318851002 Enalapril maleate 5 mg oral tablet | Ibuprofeno con enalapril maleato activo: par enalapril-ibuprofeno a traves de la sal. |
| `excel-07` | Las tres | — | — | — | 318956006 Losartan potassium 50 mg oral tablet | 716186003 No known allergy | 50 kg | 40 mg | — | Losartan 40 mg dentro del rango (25-70 mg) y sin medicamentos activos: ninguna regla se dispara. |
| `excel-08` | Alergia | **Alerta** | — | — | 374627000 Diclofenac sodium 50 mg oral tablet | 372665008 Non-steroidal anti-inflammatory agent | 75 kg | 150 mg | — | Alergia a AINE y diclofenaco sodico: el diclofenaco esta bajo la clase AINE y la sal sodica entra por Is modification of. |
| `excel-09` | Interaccion | — | — | **Alerta** | 375383004 Warfarin sodium 6 mg oral tablet | 716186003 No known allergy | 68 kg | 5 mg | 317307004 Omeprazole 40 mg oral tablet | Warfarina sodica propuesta con omeprazol activo: par omeprazol-warfarina. |
| `excel-10` | Las tres | — | — | — | 376701008 Metformin hydrochloride 1 g oral tablet | 716186003 No known allergy | 85 kg | 1200 mg | — | Metformina 1200 mg dentro del rango (850-1700 mg): ninguna regla se dispara. |
| `excel-11` | Interaccion | — | — | **Alerta** | 376701008 Metformin hydrochloride 1 g oral tablet | 716186003 No known allergy | 45 kg | 600 mg | 783331005 Ciprofloxacin (as ciprofloxacin hydrochloride) 750 mg oral tablet | Metformina con ciprofloxacino activo: par metformina-ciprofloxacino. |
| `excel-12` | Alergia | **Alerta** | — | — | 323571002 Ampicillin 500 mg oral capsule | 764146007 Penicillin | 78 kg | 3000 mg | — | Alergia a penicilina y ampicilina: la ampicilina tambien esta bajo la clase penicilina. |
| `excel-13` | Dosis | — | **Alerta** | — | 1148505006 Azithromycin 600 mg oral tablet | 716186003 No known allergy | 88 kg | 300 mg | — | Azitromicina 300 mg por debajo del minimo (88 kg x 5 mg/kg = 440 mg). |
| `excel-14` | Las tres | — | — | — | 320822001 Loratadine 10 mg oral tablet | 716186003 No known allergy | 58 kg | 10 mg | — | Loratadina 10 mg dentro del rango (5,8-17,4 mg): ninguna regla se dispara. |
| `excel-15` | Dosis | — | **Alerta** | — | 370192006 Ibuprofen 100 mg oral tablet | 716186003 No known allergy | 25 kg | 300 mg | — | Ibuprofeno 300 mg supera el maximo para 25 kg (25 x 10 mg/kg = 250 mg). |
| `excel-16` | Interaccion | — | — | **Alerta** | 370192006 Ibuprofen 100 mg oral tablet | 716186003 No known allergy | 82 kg | 500 mg | 318956006 Losartan potassium 50 mg oral tablet | Ibuprofeno con losartan potasico activo: par losartan-ibuprofeno a traves de la sal. |
| `excel-17` | Interaccion | — | — | **Alerta** | 375383004 Warfarin sodium 6 mg oral tablet | 716186003 No known allergy | 63 kg | 6 mg | 1148505006 Azithromycin 600 mg oral tablet | Warfarina sodica propuesta con azitromicina activa: par azitromicina-warfarina. |
| `excel-18` | Las tres | — | — | — | 318851002 Enalapril maleate 5 mg oral tablet | 716186003 No known allergy | 95 kg | 30 mg | — | Enalapril 30 mg dentro del rango (9,5-47,5 mg): ninguna regla se dispara. |
| `excel-19` | Alergia | — | — | — | 1172863005 Acetaminophen 1 g oral tablet | 372788003 Sulfonamide antibacterial | 40 kg | 500 mg | — | Alergia a sulfonamidas y paracetamol: el paracetamol no esta bajo esa clase, asi que no hay alerta. Dosis en rango (400-600 mg). |
| `excel-20` | Interaccion | — | — | **Alerta** | 375383004 Warfarin sodium 6 mg oral tablet | 716186003 No known allergy | 72 kg | 4 mg | 783331005 Ciprofloxacin (as ciprofloxacin hydrochloride) 750 mg oral tablet | Warfarina sodica propuesta con ciprofloxacino activo: par ciprofloxacino-warfarina. |

## Casos base (9)

Casos de borde de la version 0.2.4, regenerados con SNOMED CT.

| Caso | Foco | Alergia | Dosis | Interaccion | Medicamento propuesto | Alergia registrada | Peso | Dosis | Medicamento activo | Que demuestra |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `alergia-positiva` | Alergia | **Alerta** | — | — | 1148481002 Amoxicillin 200 mg oral tablet | 764146007 Penicillin | 70 kg | 1500 mg | — | Alergia a la clase penicilina y un comprimido de amoxicilina: el producto se resuelve a su ingrediente y la amoxicilina esta bajo penicilina. |
| `negativo` | Las tres | — | — | — | 1148481002 Amoxicillin 200 mg oral tablet | 372665008 Non-steroidal anti-inflammatory agent | 70 kg | 1500 mg | — | Alergia a AINE, amoxicilina en rango y sin medicamentos activos: ninguna regla se dispara. |
| `dosis-positiva` | Dosis | — | **Alerta** | — | 1148481002 Amoxicillin 200 mg oral tablet | 372665008 Non-steroidal anti-inflammatory agent | 70 kg | 5000 mg | — | Amoxicilina por encima del maximo (70 kg x 40 mg/kg = 2800 mg). |
| `dosis-minima` | Dosis | — | — | — | 1148481002 Amoxicillin 200 mg oral tablet | 372665008 Non-steroidal anti-inflammatory agent | 70 kg | 1400 mg | — | Limite inferior inclusivo (70 x 20 = 1400 mg): sin alerta. |
| `dosis-maxima` | Dosis | — | — | — | 1148481002 Amoxicillin 200 mg oral tablet | 372665008 Non-steroidal anti-inflammatory agent | 70 kg | 2800 mg | — | Limite superior inclusivo (2800 mg): sin alerta. |
| `dosis-baja` | Dosis | — | **Alerta** | — | 1148481002 Amoxicillin 200 mg oral tablet | 372665008 Non-steroidal anti-inflammatory agent | 70 kg | 1399 mg | — | Un mg por debajo del minimo: alerta. |
| `interaccion-positiva` | Interaccion | — | — | **Alerta** | 370192006 Ibuprofen 100 mg oral tablet | 764146007 Penicillin | 70 kg | 500 mg | 375383004 Warfarin sodium 6 mg oral tablet | Ibuprofeno propuesto con warfarina sodica activa: la sal entra en el conjunto de warfarina por Is modification of. |
| `interaccion-inversa` | Interaccion | — | — | **Alerta** | 375383004 Warfarin sodium 6 mg oral tablet | 764146007 Penicillin | 70 kg | 7 mg | 370192006 Ibuprofen 100 mg oral tablet | El mismo par en el otro sentido: warfarina sodica propuesta con ibuprofeno activo. |
| `multiples-alertas` | Las tres | **Alerta** | **Alerta** | **Alerta** | 370192006 Ibuprofen 100 mg oral tablet | 372665008 Non-steroidal anti-inflammatory agent | 70 kg | 5000 mg | 375383004 Warfarin sodium 6 mg oral tablet | Alergia a AINE con ibuprofeno, dosis excesiva y warfarina activa: las tres reglas en un mismo pedido. |

## Casos SNOMED CT (11)

Casos agregados en la version 0.3.0. Casi todos dependen de la jerarquia de SNOMED CT y
no podrian resolverse con codigos locales; `alergia-refutada`, `sin-alergias` y
`sin-peso` prueban el principio de validacion.

| Caso | Foco | Alergia | Dosis | Interaccion | Medicamento propuesto | Alergia registrada | Peso | Dosis | Medicamento activo | Que demuestra |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `alergia-hallazgo` | Alergia | **Alerta** | — | — | 1148481002 Amoxicillin 200 mg oral tablet | 91936005 Allergy to penicillin | 70 kg | 1500 mg | — | La alergia esta registrada como hallazgo; la ECL obtiene la sustancia por su agente causal (246075003). |
| `alergia-producto` | Alergia | **Alerta** | — | — | 1231362003 Amoxicillin 400 mg and clavulanic acid (as clavulanate potassium) 57 mg oral tablet | 1148481002 Amoxicillin 200 mg oral tablet | 70 kg | 1500 mg | — | La alergia esta registrada como un producto (CD de amoxicilina) y se prescribe otro producto (amoxicilina + clavulanico): coinciden solo por el ingrediente. |
| `alergia-sin-reactividad-cruzada` | Alergia | — | — | — | 323571002 Ampicillin 500 mg oral capsule | 372687004 Amoxicillin | 70 kg | 2000 mg | — | Alergia a amoxicilina y ampicilina: la subsuncion tiene direccion y no se asume reactividad cruzada fuera de la jerarquia. |
| `alergia-via-local` | Alergia | — | — | — | 785159004 Penicillin V potassium 3 mg/mL eye solution | 764146007 Penicillin | 70 kg | 1 mg | — | Colirio de penicilina V con alergia a penicilina: la forma ocular (411116001) esta excluida por la politica de vias. |
| `alergia-refutada` | Alergia | — | — | — | 1148481002 Amoxicillin 200 mg oral tablet | 764146007 Penicillin (refutada) | 70 kg | 1500 mg | — | Control: una alergia con verificationStatus refuted no cuenta. |
| `alergia-ciprofloxacino` | Alergia | **Alerta** | — | — | 783331005 Ciprofloxacin (as ciprofloxacin hydrochloride) 750 mg oral tablet | 372840008 Ciprofloxacin | 70 kg | 1000 mg | — | Alergia que no tenia categoria en el Excel: con subsuncion cualquier sustancia funciona. |
| `sin-alergias` | Alergia | — | — | — | 1148481002 Amoxicillin 200 mg oral tablet | sin registro | 70 kg | 1500 mg | — | Sin AllergyIntolerance: no hay alerta y el motor no responde 422 (si no hay informacion, no hay alerta). |
| `sin-peso` | Dosis | — | — | — | 1148481002 Amoxicillin 200 mg oral tablet | 372665008 Non-steroidal anti-inflammatory agent | sin registro | 5000 mg | — | Sin peso y con dosis alta: la regla de dosis no se evalua y no hay 422. |
| `fuera-de-la-guia` | Las tres | — | — | — | 783049000 Amlodipine (as amlodipine besylate) 5 mg oral tablet | 764146007 Penicillin | 70 kg | 5 mg | 375383004 Warfarin sodium 6 mg oral tablet | Amlodipina, producto real fuera de los conjuntos de la guia, con warfarina activa: ninguna regla se dispara y no hay 422. |
| `dosis-producto-combinado` | Dosis | — | **Alerta** | — | 1231362003 Amoxicillin 400 mg and clavulanic acid (as clavulanate potassium) 57 mg oral tablet | 372665008 Non-steroidal anti-inflammatory agent | 70 kg | 5000 mg | — | Amoxicilina + clavulanico entra en la fila de rangos de la amoxicilina por su ingrediente: 5000 mg supera 2800 mg. |
| `interaccion-producto-combinado` | Interaccion | — | — | **Alerta** | 830064001 Amoxicillin and omeprazole and rifabutin only product | 372665008 Non-steroidal anti-inflammatory agent | 70 kg | 1500 mg | 375383004 Warfarin sodium 6 mg oral tablet | Producto de tres ingredientes (amoxicilina + omeprazol + rifabutina) con warfarina activa: cae en los pares warfarina-amoxicilina y warfarina-omeprazol. |

## Pruebas de contrato

Ademas, `scripts/contexto.test.mjs` tiene once pruebas del contrato de entrada del motor,
sin ejecutar reglas:

| Resultado | Caso |
| --- | --- |
| Acepta | contexto completo; sin alergias registradas; sin peso; medicamento fuera de la guia; con `terminologyEndpoint` |
| Rechaza (422) | peso cero; peso en libras; dosis en gramos; datos de otro paciente; alergia de otro paciente; propuesta duplicada |

## Como ejecutar

Los 40 escenarios corren por tres vias, con el mismo resultado esperado:

| Via | Comando | Resultado |
| --- | --- | --- |
| `$apply` directo a HAPI | `node scripts/probar-hapi.mjs` | 40/40 |
| `$apply` a traves del motor | `APPLY_BASE=http://localhost:8090/fhir node scripts/probar-hapi.mjs` | 40/40 |
| CDS Hooks `order-select` | `node scripts/probar-cds-hooks-medicacion.mjs` | 40/40 |

Por CDS Hooks, la prescripcion propuesta va en `context.draftOrders` y el resto del contexto en
`prefetch`; se llama a los tres servicios y se juntan las cards (ver
[CDS Hooks](05-cds-hooks.md)). Detalle en [el manual de ejecucion](02-ejecucion.md).
