// Carga la guia diabetes-jm en HAPI y prueba la regla DM-2024-OGTT-01 con $r5.apply (o OP=$apply),
// usando la fachada de terminologia como terminologyEndpoint. Uso: node scripts/probar-diabetes.mjs
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const guia = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../guias/diabetes-jm/fhir');
const base = process.env.FHIR_BASE || 'http://localhost:8080/fhir';
const tx = process.env.TERMINOLOGY_ENDPOINT || 'http://terminologia:8099/fhir';
const sct = 'http://snomed.info/sct';
const patient = {resourceType: 'Patient', id: 'p1'};
// Cargar dependencias antes del plan.
const archivos = (await fs.readdir(guia)).filter(f => f.endsWith('.json'))
  .sort((a, b) => Number(a.startsWith('PlanDefinition')) - Number(b.startsWith('PlanDefinition')));
for (const f of archivos) {
  const r = JSON.parse(await fs.readFile(path.join(guia, f), 'utf8'));
  const res = await fetch(`${base}/${r.resourceType}/${r.id}`, {method: 'PUT', headers: {'Content-Type': 'application/fhir+json'}, body: JSON.stringify(r)});
  if (!res.ok) throw Error(`Error cargando ${f}: ${res.status} ${await res.text()}`);
}
let n = 0;
const ogtt = (value, day) => ({resourceType: 'Observation', id: 'o' + (++n), status: 'final', subject: {reference: 'Patient/p1'},
  code: {coding: [{system: sct, code: '113076002'}, {system: sct, code: '123030002'}]},
  effectiveDateTime: day, valueQuantity: {value, unit: 'mmol/L', system: 'http://unitsofmeasure.org', code: 'mmol/L'}});
const condition = code => ({resourceType: 'Condition', id: 'c' + (++n), subject: {reference: 'Patient/p1'},
  clinicalStatus: {coding: [{system: 'http://terminology.hl7.org/CodeSystem/condition-clinical', code: 'active'}]},
  code: {coding: [{system: sct, code}]}});
const scenarios = [
  ['sin datos', [], false],
  ['un OGTT 12.0, sin sintomas', [ogtt(12.0, '2024-05-01')], false],
  ['dos OGTT en dias distintos', [ogtt(12.0, '2024-05-01'), ogtt(11.5, '2024-06-01')], true],
  ['dos OGTT el mismo dia', [ogtt(12.0, '2024-05-01'), ogtt(11.5, '2024-05-01')], false],
  ['OGTT + poliuria (ValueSet intensional)', [ogtt(12.0, '2024-05-01'), condition('28442001')], true],
  ['OGTT bajo umbral + poliuria', [ogtt(10.0, '2024-05-01'), condition('28442001')], false],
  ['OGTT + cetoacidosis diabetica (ECL implicita)', [ogtt(12.0, '2024-05-01'), condition('420422005')], true],
  ['OGTT + cetoacidosis por DM1 (excluida por MINUS)', [ogtt(12.0, '2024-05-01'), condition('420270002')], false],
  ['dos OGTT + DM2 registrada (suprimida)', [ogtt(12.0, '2024-05-01'), ogtt(11.5, '2024-06-01'), condition('44054006')], false]
];
const collect = (v, type, out = []) => {
  if (v && typeof v === 'object') { if (v.resourceType === type) out.push(v); Object.values(v).forEach(x => collect(x, type, out)); }
  return out;
};
let failures = 0;
for (const [name, resources, expected] of scenarios) {
  const body = {resourceType: 'Parameters', parameter: [
    {name: 'subject', valueString: 'Patient/p1'},
    {name: 'data', resource: {resourceType: 'Bundle', type: 'collection', entry: [patient, ...resources].map(resource => ({resource}))}},
    {name: 'terminologyEndpoint', resource: {resourceType: 'Endpoint', status: 'active',
      connectionType: {system: 'http://terminology.hl7.org/CodeSystem/endpoint-connection-type', code: 'hl7-fhir-rest'},
      payloadType: [{text: 'FHIR'}], address: tx}}
  ]};
  const r = await fetch(base + '/PlanDefinition/DM2024OGTT01/' + (process.env.OP || '$r5.apply'), {method: 'POST',
    headers: {'Content-Type': 'application/fhir+json'}, body: JSON.stringify(body), signal: AbortSignal.timeout(120000)});
  const data = await r.json();
  const errors = collect(data, 'OperationOutcome').flatMap(o => o.issue || []).filter(i => ['error', 'fatal'].includes(i.severity));
  const cards = collect(data, 'CommunicationRequest');
  const ok = r.status === 200 && !errors.length && (cards.length > 0) === expected;
  if (!ok) failures++;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}: status ${r.status}, card ${cards.length > 0}, esperado ${expected}`
    + (errors.length ? '\n     ' + errors.map(e => e.diagnostics?.slice(0, 500)).join('\n     ') : '')
    + (cards.length && process.env.SHOW ? '\n     ' + cards[0].payload?.[0]?.contentString?.replace(/\n/g, ' | ') : ''));
}
console.log(`${scenarios.length - failures}/${scenarios.length} escenarios correctos`);
process.exit(failures ? 1 : 0);
