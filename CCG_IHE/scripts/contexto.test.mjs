import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {validarContexto} from '../motor/contexto.mjs';
const catalogo=JSON.parse(fs.readFileSync(new URL('../guias/alertas-medicamentos/catalogo.json',import.meta.url)));
const source=JSON.parse(fs.readFileSync(new URL('../ejemplos/fhir/negativo.json',import.meta.url)));
const resources=p=>p.parameter.find(p=>p.name==='data').resource.entry;
test('acepta contexto completo',()=>assert.doesNotThrow(()=>validarContexto(source,catalogo)));
for(const [name,edit,pattern] of [
  ['peso cero',p=>resources(p).find(e=>e.resource.resourceType==='Observation').resource.valueQuantity.value=0,/Peso/],
  ['peso en libras',p=>resources(p).find(e=>e.resource.resourceType==='Observation').resource.valueQuantity.code='lb',/Peso/],
  ['dosis en gramos',p=>resources(p).find(e=>e.resource.resourceType==='MedicationRequest').resource.dosageInstruction[0].doseAndRate[0].doseQuantity.code='g',/Dosis/],
  ['alergias desconocidas',p=>{const b=p.parameter.find(x=>x.name==='data').resource;b.entry=b.entry.filter(e=>e.resource.resourceType!=='AllergyIntolerance');},/Alergias desconocidas/],
  ['otro paciente',p=>resources(p).find(e=>e.resource.resourceType==='MedicationRequest').resource.subject.reference='Patient/otro',/otro paciente/],
  ['medicamento desconocido',p=>resources(p).find(e=>e.resource.resourceType==='MedicationRequest').resource.medicationCodeableConcept.coding[0].code='desconocido',/fuera del catalogo/],
  ['propuesta duplicada',p=>resources(p).push(structuredClone(resources(p).find(e=>e.resource.resourceType==='MedicationRequest'))),/exactamente una/]
]) test('rechaza '+name,()=>{const input=structuredClone(source);edit(input);assert.throws(()=>validarContexto(input,catalogo),pattern);});
