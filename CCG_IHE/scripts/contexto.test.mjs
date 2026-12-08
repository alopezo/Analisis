import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {validarContexto} from '../motor/contexto.mjs';
const source=JSON.parse(fs.readFileSync(new URL('../ejemplos/fhir/negativo.json',import.meta.url)));
const data=p=>p.parameter.find(x=>x.name==='data').resource;
const resources=p=>data(p).entry;
const without=type=>p=>{data(p).entry=data(p).entry.filter(e=>e.resource.resourceType!==type);};
test('acepta contexto completo',()=>assert.doesNotThrow(()=>validarContexto(source)));
// Si no hay informacion no hay alerta: los datos ausentes no se rechazan.
for(const [name,edit] of [
  ['sin alergias registradas',without('AllergyIntolerance')],
  ['sin peso',without('Observation')],
  ['medicamento fuera de la guia',p=>{resources(p).find(e=>e.resource.resourceType==='MedicationRequest').resource.medicationCodeableConcept={coding:[{system:'http://snomed.info/sct',code:'783049000'}]};}],
  ['con terminologyEndpoint',p=>p.parameter.push({name:'terminologyEndpoint',resource:{resourceType:'Endpoint',status:'active',address:'http://terminologia:8099/fhir'}})]
]) test('acepta '+name,()=>{const input=structuredClone(source);edit(input);assert.doesNotThrow(()=>validarContexto(input));});
for(const [name,edit,pattern] of [
  ['peso cero',p=>resources(p).find(e=>e.resource.resourceType==='Observation').resource.valueQuantity.value=0,/Peso/],
  ['peso en libras',p=>resources(p).find(e=>e.resource.resourceType==='Observation').resource.valueQuantity.code='lb',/Peso/],
  ['dosis en gramos',p=>resources(p).find(e=>e.resource.resourceType==='MedicationRequest').resource.dosageInstruction[0].doseAndRate[0].doseQuantity.code='g',/Dosis/],
  ['otro paciente',p=>resources(p).find(e=>e.resource.resourceType==='MedicationRequest').resource.subject.reference='Patient/otro',/otro paciente/],
  ['alergia de otro paciente',p=>resources(p).find(e=>e.resource.resourceType==='AllergyIntolerance').resource.patient.reference='Patient/otro',/otro paciente/],
  ['propuesta duplicada',p=>resources(p).push(structuredClone(resources(p).find(e=>e.resource.resourceType==='MedicationRequest'))),/exactamente una/]
]) test('rechaza '+name,()=>{const input=structuredClone(source);edit(input);assert.throws(()=>validarContexto(input),pattern);});
