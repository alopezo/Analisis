// Corre los 40 escenarios de alertas-medicamentos por CDS Hooks (hook order-select) en HAPI con la extension
// extensiones/cds-hooks. Cada ejemplo de ejemplos/fhir se convierte en un pedido CDS Hooks: la prescripcion
// propuesta va en context.draftOrders y el resto del contexto (paciente, encuentro, alergias, peso y
// medicacion activa) en prefetch. Las cards se comparan con ejemplos/esperados.
// Uso: node scripts/probar-cds-hooks-medicacion.mjs   (requiere la guia cargada: node scripts/probar-hapi.mjs)
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const base = process.env.CDS_BASE || 'http://localhost:8080';
const guia = path.join(root, 'guias/alertas-medicamentos/fhir');
const reglas = ['alergia-medicamento', 'dosis-medicamento', 'interaccion-medicamento'];
const servicios = (process.env.SERVICIOS || reglas.join(',')).split(',');

// Titulo de la accion de cada regla: es el summary de su card.
const titulos = {};
for (const regla of reglas) {
  const plan = JSON.parse(await fs.readFile(path.join(guia, `PlanDefinition-${regla}.json`), 'utf8'));
  titulos[plan.action[0].title] = regla;
}

const publicados = async () => ((await (await fetch(`${base}/cds-services`)).json()).services || []).map(s => s.id);
// HAPI registra las PlanDefinition con un listener de cambios que puede perder las cargadas durante el
// arranque: si falta alguna, se actualiza (cambia date) y se espera.
for (const id of servicios) {
  if ((await publicados()).includes(id)) continue;
  const plan = await (await fetch(`${base}/fhir/PlanDefinition/${id}`)).json();
  if (plan.resourceType !== 'PlanDefinition') throw Error('Cargar antes la guia: node scripts/probar-hapi.mjs');
  plan.date = new Date().toISOString();
  await fetch(`${base}/fhir/PlanDefinition/${id}`, {method: 'PUT', headers: {'Content-Type': 'application/fhir+json'}, body: JSON.stringify(plan)});
  for (let i = 0; i < 30 && !(await publicados()).includes(id); i++) await new Promise(r => setTimeout(r, 1000));
  if (!(await publicados()).includes(id)) throw Error(`El servicio ${id} no aparece en ${base}/cds-services`);
}

// Claves de prefetch que declara cada servicio (HAPI publica solo el Patient). El paciente va en esas claves
// y el resto del contexto en una clave extra; todos los recursos del prefetch pasan a data.
const discovery = (await (await fetch(`${base}/cds-services`)).json()).services || [];
const clavesPaciente = id => Object.entries(discovery.find(s => s.id === id)?.prefetch || {})
  .filter(([, plantilla]) => plantilla.startsWith('Patient')).map(([clave]) => clave);
const searchset = resources => ({resourceType: 'Bundle', type: 'searchset', entry: resources.map(resource => ({resource}))});
const resultados = [];
for (const nombre of (await fs.readdir(path.join(root, 'ejemplos/fhir'))).filter(n => n.endsWith('.json')).sort()) {
  const ejemplo = JSON.parse(await fs.readFile(path.join(root, 'ejemplos/fhir', nombre), 'utf8'));
  const valor = n => ejemplo.parameter.find(p => p.name === n);
  const recursos = valor('data').resource.entry.map(e => e.resource);
  const propuesta = recursos.find(r => r.resourceType === 'MedicationRequest' && r.status === 'draft' && r.intent === 'proposal');
  const patientId = valor('subject').valueString.split('/')[1];
  const encounterId = valor('encounter')?.valueString.split('/')[1];
  const esperado = JSON.parse(await fs.readFile(path.join(root, 'ejemplos/esperados', nombre), 'utf8')).cards.sort();
  const contexto = {userId: 'Practitioner/ejemplo', patientId, ...(encounterId && {encounterId}),
    selections: [`MedicationRequest/${propuesta.id}`], draftOrders: searchset([propuesta])};
  const paciente = recursos.find(r => r.resourceType === 'Patient');
  const contextoClinico = searchset(recursos.filter(r => r !== propuesta && r.resourceType !== 'Patient'));
  const cards = [], errores = [];
  for (const id of servicios) {
    const prefetch = {contexto: contextoClinico};
    for (const clave of clavesPaciente(id)) prefetch[clave] = paciente;
    const r = await fetch(`${base}/cds-services/${id}`, {method: 'POST', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({hook: 'order-select', hookInstance: crypto.randomUUID(), context: contexto, prefetch}),
      signal: AbortSignal.timeout(120000)});
    const texto = await r.text();
    if (!r.ok) { errores.push(`${id}: ${r.status} ${texto.slice(0, 200)}`); continue; }
    for (const card of JSON.parse(texto).cards || []) cards.push(titulos[card.summary] || `?${card.summary}`);
  }
  const actual = [...new Set(cards)].sort();
  const ok = !errores.length && JSON.stringify(actual) === JSON.stringify(esperado);
  resultados.push({caso: nombre, ok, esperado, actual, errores});
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${nombre}: esperado [${esperado}] obtenido [${actual}]${errores.length ? '\n     ' + errores.join('\n     ') : ''}`);
}
const correctos = resultados.filter(r => r.ok).length;
console.log(`${correctos}/${resultados.length} escenarios correctos`);
await fs.mkdir(path.join(root, 'reportes'), {recursive: true});
await fs.writeFile(path.join(root, 'reportes/resultados-cds-hooks.json'), JSON.stringify(resultados, null, 2));
process.exit(correctos === resultados.length ? 0 : 1);
