// Prueba la regla DM-2024-OGTT-01 por CDS Hooks (modulo oficial de HAPI): POST /cds-services/DM2024OGTT01
// con el hook patient-view y los datos del paciente en el prefetch. Uso:
//   CDS_BASE=http://localhost:8081 node scripts/probar-cds-hooks.mjs
// Requiere la guia diabetes-jm cargada en ese HAPI (FHIR_BASE=<base>/fhir node scripts/probar-diabetes.mjs).
// Con HAPI 8.12.0 fallan los casos de control: el servicio CDS no usa terminologyEndpoint y emite la card
// cuando la condicion CQL falla. Ver docs/05-cds-hooks.md.
const base = process.env.CDS_BASE || 'http://localhost:8081';
const sct = 'http://snomed.info/sct';
let n = 0;
const ogtt = (value, day) => ({resourceType: 'Observation', id: 'o' + (++n), status: 'final', subject: {reference: 'Patient/p1'},
  code: {coding: [{system: sct, code: '113076002'}, {system: sct, code: '123030002'}]},
  effectiveDateTime: day, valueQuantity: {value, unit: 'mmol/L', system: 'http://unitsofmeasure.org', code: 'mmol/L'}});
const condition = code => ({resourceType: 'Condition', id: 'c' + (++n), subject: {reference: 'Patient/p1'},
  clinicalStatus: {coding: [{system: 'http://terminology.hl7.org/CodeSystem/condition-clinical', code: 'active'}]},
  code: {coding: [{system: sct, code}]}});
const bundle = resources => ({resourceType: 'Bundle', type: 'searchset', entry: resources.map(resource => ({resource}))});
const scenarios = [
  ['sin datos', [], [], false],
  ['dos OGTT en dias distintos', [ogtt(12.0, '2024-05-01'), ogtt(11.5, '2024-06-01')], [], true],
  ['dos OGTT el mismo dia', [ogtt(12.0, '2024-05-01'), ogtt(11.5, '2024-05-01')], [], false],
  ['un OGTT + fiebre (no es sintoma: control de falla abierta)', [ogtt(12.0, '2024-05-01')], [condition('386661006')], false],
  ['OGTT + poliuria (ValueSet intensional)', [ogtt(12.0, '2024-05-01')], [condition('28442001')], true],
  ['OGTT + cetoacidosis diabetica (ECL implicita)', [ogtt(12.0, '2024-05-01')], [condition('420422005')], true],
  ['dos OGTT + DM2 registrada (suprimida)', [ogtt(12.0, '2024-05-01'), ogtt(11.5, '2024-06-01')], [condition('44054006')], false]
];
let failures = 0;
for (const [name, observations, conditions, expected] of scenarios) {
  const body = {hook: 'patient-view', hookInstance: crypto.randomUUID(), context: {userId: 'Practitioner/u1', patientId: 'p1'},
    prefetch: {item1: {resourceType: 'Patient', id: 'p1'}, observations: bundle(observations), conditions: bundle(conditions)}};
  const r = await fetch(`${base}/cds-services/DM2024OGTT01`, {method: 'POST', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(body), signal: AbortSignal.timeout(120000)});
  const text = await r.text();
  let data; try { data = JSON.parse(text); } catch { data = {text}; }
  const cards = data.cards || [];
  const ok = r.ok && (cards.length > 0) === expected;
  if (!ok) failures++;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}: status ${r.status}, cards ${cards.length}, esperado ${expected ? 'card' : 'sin card'}`
    + (!r.ok || (!ok && process.env.SHOW !== '0') ? '\n     ' + text.slice(0, 600) : '')
    + (cards.length && process.env.SHOW ? '\n     ' + JSON.stringify(cards[0]).slice(0, 600) : ''));
}
console.log(`${scenarios.length - failures}/${scenarios.length} escenarios correctos`);
process.exit(failures ? 1 : 0);
