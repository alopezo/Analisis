// Fachada de terminologia para el motor CQL de HAPI.
// El TerminologyProvider de Clinical Reasoning resuelve `in` buscando el ValueSet por URL
// en el terminologyEndpoint y usando su expansion. Esta fachada responde esa busqueda para
// ValueSets implicitos de SNOMED CT (http://snomed.info/sct?fhir_vs=...) expandiendolos en
// un servidor de terminologia externo, y devuelve el ValueSet con la expansion incluida.
// Se incluye la expansion en la busqueda porque en cqf-fhir-utility 4.16 el invoke de
// instancia de ProxyRepository no esta implementado y el $expand remoto nunca se envia.
// Los ValueSets con URL propia (intensionales) se buscan en el servidor de contenido
// (CONTENT_BASE): si su compose es solo SNOMED CT se traduce a ECL y se expande igual.
import http from 'node:http';

const tx = process.env.TX_BASE || 'https://implementation-demo.snomedtools.org/fhir';
const systemVersion = process.env.SNOMED_VERSION || '';
const ttl = Number(process.env.CACHE_TTL_SECONDS || 3600) * 1000;
const contenido = process.env.CONTENT_BASE || '';
const pagina = 1000;
const SCT = 'http://snomed.info/sct';
const cache = new Map();

const outcome = (code, message) => ({resourceType: 'OperationOutcome', issue: [{severity: 'error', code, diagnostics: message}]});
const implicito = url => typeof url === 'string' && url.startsWith('http://snomed.info/sct') && url.includes('?fhir_vs');
// Escape de parametros de busqueda FHIR: HAPI envia las comas de la ECL como "\,".
const desescapar = value => value.replace(/\\([,|$\\])/g, '$1');
const idPara = url => 'sct-' + Buffer.from(url).toString('base64url').slice(-48).replace(/[^A-Za-z0-9-]/g, '-');

async function expandir(url) {
  const guardado = cache.get(url);
  if (guardado && Date.now() - guardado.time < ttl) return guardado.expansion;
  const contains = [];
  let total = 0, version;
  do {
    const query = new URLSearchParams({url, count: String(pagina), offset: String(contains.length)});
    if (systemVersion) query.set('system-version', systemVersion.includes('|') ? systemVersion : 'http://snomed.info/sct|' + systemVersion);
    const r = await fetch(`${tx}/ValueSet/$expand?${query}`, {
      headers: {Accept: 'application/fhir+json', 'Accept-Language': 'en'}, signal: AbortSignal.timeout(60000)});
    const vs = await r.json();
    if (!r.ok || !vs.expansion) throw Error(`El servidor de terminologia respondio ${r.status}: ${JSON.stringify(vs).slice(0, 300)}`);
    total = vs.expansion.total ?? 0;
    version ??= vs.expansion.parameter?.find(p => p.name === 'version')?.valueUri;
    const nuevos = vs.expansion.contains ?? [];
    contains.push(...nuevos);
    if (!nuevos.length) break;
  } while (contains.length < total);
  // Clinical Reasoning trata una expansion sin codigos como inexistente y falla al intentar el
  // $expand. Para un conjunto vacio (por ejemplo, el alergeno "No known allergy") se devuelve un
  // marcador de otro sistema de codigos, que nunca coincide con un codigo SNOMED CT.
  const codigos = contains.length ? contains.map(({system, code, display}) => ({system, code, display}))
    : [{system: 'urn:ietf:rfc:3986', code: 'urn:ccg:expansion-vacia', display: 'Expansion vacia'}];
  const expansion = {timestamp: new Date().toISOString(), total, parameter: version ? [{name: 'version', valueUri: version}] : [], contains: codigos};
  cache.set(url, {time: Date.now(), expansion});
  return expansion;
}

// Traduce el compose de un ValueSet SNOMED CT a una ECL: cada include es la conjuncion de sus
// filtros (o su lista de conceptos), los includes se unen con OR y los excludes se restan.
function eclDeCompose(vs) {
  const parte = inc => {
    if (inc.system !== SCT || inc.valueSet?.length) throw Error(`ValueSet ${vs.url}: solo se traducen includes de SNOMED CT sin valueSet`);
    if (inc.concept?.length) return '(' + inc.concept.map(c => c.code).join(' OR ') + ')';
    const filtros = (inc.filter || []).map(f => {
      if (f.property === 'constraint' && f.op === '=') return '(' + f.value + ')';
      if (f.property === 'concept' && f.op === 'is-a') return '<< ' + f.value;
      if (f.property === 'concept' && f.op === 'descendent-of') return '< ' + f.value;
      if (f.property === 'concept' && f.op === 'in') return '^ ' + f.value;
      throw Error(`ValueSet ${vs.url}: filtro no soportado ${f.property} ${f.op}`);
    });
    if (!filtros.length) throw Error(`ValueSet ${vs.url}: include sin conceptos ni filtros`);
    return '(' + filtros.join(' AND ') + ')';
  };
  const incluidos = (vs.compose?.include || []).map(parte);
  if (!incluidos.length) throw Error(`ValueSet ${vs.url}: sin compose.include`);
  const excluidos = (vs.compose?.exclude || []).map(parte);
  const ecl = '(' + incluidos.join(' OR ') + ')';
  return excluidos.length ? `${ecl} MINUS (${excluidos.join(' OR ')})` : ecl;
}

async function buscarEnContenido(canonical) {
  if (!contenido) return null;
  const [url, version] = canonical.split('|');
  const query = new URLSearchParams({url});
  if (version) query.set('version', version);
  // no-cache: HAPI reutiliza resultados de busqueda identicos (~60 s) y no veria un ValueSet recien cargado.
  const r = await fetch(`${contenido}/ValueSet?${query}`, {headers: {Accept: 'application/fhir+json', 'Cache-Control': 'no-cache'}, signal: AbortSignal.timeout(30000)});
  if (!r.ok) throw Error(`El servidor de contenido respondio ${r.status} buscando ${canonical}`);
  const encontrados = ((await r.json()).entry || []).map(e => e.resource);
  if (!encontrados.length) return null;
  const vs = encontrados.sort((a, b) => String(b.version || '').localeCompare(String(a.version || ''), undefined, {numeric: true}))[0];
  return {...vs, expansion: await expandir(`${SCT}?fhir_vs=ecl/${eclDeCompose(vs)}`)};
}

const valueSet = (url, expansion) => ({resourceType: 'ValueSet', id: idPara(url), url, status: 'active', expansion});

const server = http.createServer(async (req, res) => {
  const send = (status, data) => {res.writeHead(status, {'Content-Type': 'application/fhir+json'}); res.end(JSON.stringify(data));};
  const u = new URL(req.url, 'http://localhost');
  const ruta = u.pathname.replace(/^\/fhir/, '');
  try {
    if (ruta === '/health') return send(200, {status: 'ok', tx, contenido: contenido || null, systemVersion: systemVersion || null, cache: cache.size});
    if (ruta === '/metadata') return send(200, {resourceType: 'CapabilityStatement', status: 'active', date: '2026-12-08', kind: 'instance',
      fhirVersion: '4.0.1', format: ['json'], rest: [{mode: 'server', resource: [{type: 'ValueSet', interaction: [{code: 'search-type'}],
        searchParam: [{name: 'url', type: 'uri'}], operation: [{name: 'expand', definition: 'http://hl7.org/fhir/OperationDefinition/ValueSet-expand'}]}]}]});
    if (ruta === '/ValueSet' && req.method === 'GET') {
      const url = u.searchParams.has('url') ? desescapar(u.searchParams.get('url')) : null;
      const vs = !url ? null : implicito(url) ? valueSet(url, await expandir(url)) : await buscarEnContenido(url);
      if (!vs) return send(200, {resourceType: 'Bundle', type: 'searchset', total: 0, entry: []});
      return send(200, {resourceType: 'Bundle', type: 'searchset', total: 1, entry: [{resource: vs, search: {mode: 'match'}}]});
    }
    if (ruta === '/ValueSet/$expand') {
      const url = u.searchParams.get('url');
      if (!implicito(url)) return send(400, outcome('not-supported', 'Solo ValueSets implicitos de SNOMED CT'));
      return send(200, valueSet(url, await expandir(url)));
    }
    send(404, outcome('not-supported', 'Ruta no soportada: ' + ruta));
  } catch (e) {
    send(502, outcome('exception', e.message));
  }
});
server.listen(Number(process.env.PORT || 8099), process.env.HOST || '127.0.0.1', () => console.log('Fachada de terminologia escuchando, tx=' + tx));
