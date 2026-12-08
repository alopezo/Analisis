import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const base = process.env.FHIR_BASE || 'http://localhost:8080/fhir';
const applyBase = process.env.APPLY_BASE || base;
const prefix = process.env.APPLY_BASE ? 'motor-' : 'hapi-';
const guideDir = process.env.GUIDE_DIR || path.join(root, 'guias/alertas-medicamentos/fhir');
const report = path.join(root, 'reportes');
// Al llamar a HAPI directamente, el cliente aporta el terminologyEndpoint (direccion vista desde HAPI).
// A traves del motor, lo agrega el motor.
const terminologia = process.env.TERMINOLOGY_ENDPOINT || 'http://terminologia:8099/fhir';
const endpoint = {resourceType:'Endpoint', status:'active', connectionType:{system:'http://terminology.hl7.org/CodeSystem/endpoint-connection-type', code:'hl7-fhir-rest'},
  payloadType:[{text:'FHIR'}], address:terminologia};
await fs.mkdir(report, {recursive: true});
async function save(name, obj) { await fs.writeFile(path.join(report, name), JSON.stringify(obj, null, 2)); }
async function request(url, method = 'GET', body) {
  const r = await fetch(url, {method, headers: {'Content-Type':'application/fhir+json', Accept:'application/fhir+json'},
    body:body && JSON.stringify(body), signal:AbortSignal.timeout(120000)});
  const text = await r.text();
  let data; try {data = JSON.parse(text);} catch {data = {text};}
  return {status:r.status, data};
}
const metadata = await request(base + '/metadata');
await save('capability-statement.json', metadata);
if (metadata.status !== 200 || metadata.data.fhirVersion !== '4.0.1') throw Error('HAPI R4 no disponible');
const files = await fs.readdir(guideDir);
// Cargar dependencias antes de los planes.
files.sort((a,b) => Number(a.startsWith('PlanDefinition')) - Number(b.startsWith('PlanDefinition')));
for (const name of files.filter(n=>n.endsWith('.json'))) {
  const r = JSON.parse(await fs.readFile(path.join(guideDir,name),'utf8'));
  if (!r.resourceType) continue; // Manifiesto NPM, no es un recurso FHIR.
  const result = await request(`${base}/${r.resourceType}/${r.id}`, 'PUT', r);
  if (result.status >= 300) {await save('error-carga.json',result); throw Error('Error cargando ' + name);}
}
const results = [];
function collect(value, type, found = []) {
  if (value && typeof value === 'object') {
    if (value.resourceType === type) found.push(value);
    for (const v of Object.values(value)) if (v && typeof v === 'object') collect(v,type,found);
  }
  return found;
}
for (const name of (await fs.readdir(path.join(root,'ejemplos/fhir'))).filter(n=>n.endsWith('.json'))) {
  const input = JSON.parse(await fs.readFile(path.join(root,'ejemplos/fhir',name),'utf8'));
  if (!process.env.APPLY_BASE) input.parameter.push({name:'terminologyEndpoint', resource:endpoint});
  const expected = JSON.parse(await fs.readFile(path.join(root,'ejemplos/esperados',name),'utf8')).cards;
  const operation = process.env.APPLY_OPERATION || '$apply';
  const result = await request(applyBase + '/PlanDefinition/alertas-medicamentos/' + operation,'POST',input);
  await save(prefix + 'apply-' + name, result);
  const requests = collect(result.data,'CommunicationRequest');
  const requestIds = new Set(requests.map(r=>r.id));
  const cards = [...new Set(collect(result.data,'RequestGroup').filter(r=>(r.action || []).some(a=>requestIds.has(a.resource?.reference?.replace(/^#/,'').split('/').at(-1))))
    .flatMap(r=>(r.instantiatesCanonical || []).map(c=>c.split('|')[0].split('/').at(-1))))].sort();
  const errors = collect(result.data,'OperationOutcome').flatMap(r=>r.issue || []).filter(i=>['error','fatal'].includes(i.severity));
  const ok = result.status === 200 && errors.length === 0 && JSON.stringify(cards) === JSON.stringify([...expected].sort());
  results.push({caso:name, status:result.status, expected, actual:cards, errors, ok, responseType:result.data.resourceType});
  console.log(JSON.stringify({...results.at(-1), errors:errors.map(e=>e.diagnostics?.slice(0,600))}));
}
await save('resultados-' + (process.env.APPLY_BASE ? 'motor' : 'hapi') + '.json', results);
if (results.some(r=>!r.ok)) process.exitCode = 1;
