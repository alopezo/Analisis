import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {validarContexto} from './contexto.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const hapi=process.env.HAPI_BASE || 'http://localhost:8080/fhir';
// Servidor de terminologia para los ValueSets ECL del CQL (parametro terminologyEndpoint de CPG $apply).
const terminologia=process.env.TERMINOLOGY_ENDPOINT;
const endpoint=address=>({resourceType:'Endpoint',status:'active',connectionType:{system:'http://terminology.hl7.org/CodeSystem/endpoint-connection-type',code:'hl7-fhir-rest'},payloadType:[{text:'FHIR'}],address});
await fs.mkdir(path.join(root,'reportes'),{recursive:true});
const audit=(event)=>fs.appendFile(path.join(root,'reportes/auditoria-motor.ndjson'),JSON.stringify({time:new Date().toISOString(),...event})+'\n');
function outcome(message) {return {resourceType:'OperationOutcome',issue:[{severity:'error',code:'processing',diagnostics:message}]};}
const server=http.createServer(async(req,res)=>{
  const id=randomUUID();
  const send=(status,data)=>{res.writeHead(status,{'Content-Type':'application/fhir+json'});res.end(JSON.stringify(data));};
  if(req.method==='GET' && req.url==='/health') return send(200,{status:'ok',mode:'prototipo-no-conformidad-CCG-declarada'});
  if(req.method!=='POST' || req.url!=='/fhir/PlanDefinition/alertas-medicamentos/$apply') return send(404,outcome('Ruta desconocida'));
  try {
    let body=''; for await (const chunk of req) {body+=chunk; if(Buffer.byteLength(body)>1024*1024) throw Error('Entrada supera 1 MiB');}
    let parameters; try {parameters=JSON.parse(body);validarContexto(parameters);} catch(e) {return send(422,outcome(e.message));}
    if(terminologia && !parameters.parameter.some(p=>p.name==='terminologyEndpoint')) parameters.parameter.push({name:'terminologyEndpoint',resource:endpoint(terminologia)});
    await audit({id,event:'submission',parameters});
    const result=await fetch(hapi+'/PlanDefinition/alertas-medicamentos/$r5.apply',{method:'POST',headers:{'Content-Type':'application/fhir+json'},body:JSON.stringify(parameters),signal:AbortSignal.timeout(120000)});
    const data=await result.json();
    if(!result.ok) throw Error(JSON.stringify(data));
    const bundle=data.resourceType==='Bundle'?data:data.parameter?.find(p=>p.name==='return')?.resource;
    if(bundle?.resourceType!=='Bundle') throw Error('HAPI no devolvio un Bundle');
    const resources=(bundle.entry || []).map(e=>e.resource);
    // HAPI informa los errores de evaluacion de una condicion como OperationOutcome contenido en el
    // RequestGroup: se buscan en todo el resultado para no confundir una falla con "sin alerta".
    const outcomes=[];
    const collect=v=>{if(v && typeof v==='object'){if(v.resourceType==='OperationOutcome') outcomes.push(v); Object.values(v).forEach(collect);}};
    collect(bundle);
    const errors=outcomes.flatMap(r=>r.issue || []).filter(i=>['error','fatal'].includes(i.severity));
    if(errors.length) throw Error(errors.map(e=>e.diagnostics).join('; '));
    const requests=resources.filter(r=>r.resourceType==='CommunicationRequest');
    const requestIds=new Set(requests.map(r=>r.id));
    const groups=resources.filter(r=>r.resourceType==='RequestGroup' && r.action?.some(a=>requestIds.has(a.resource?.reference?.replace(/^#/,''))));
    for(const group of groups) {
      for(const action of group.action || []) {
        const request=requests.find(r=>r.id===action.resource?.reference?.replace(/^#/,''));
        if(!request) continue;
        const canonical=group.instantiatesCanonical?.[0];
        request.extension=[...(request.extension || []),{url:'http://hl7.org/fhir/StructureDefinition/workflow-instantiatesCanonical',valueCanonical:canonical}];
        request.payload=[{contentString:action.title}];
        action.resource.reference='CommunicationRequest/'+request.id;
      }
    }
    const output={resourceType:'Bundle',type:'collection',entry:[...groups,...requests].map(r=>({fullUrl:'http://localhost:8090/fhir/'+r.resourceType+'/'+r.id,resource:r}))};
    await audit({id,event:'response',response:output});
    send(200,output);
  } catch(e) {await audit({id,event:'error',message:e.message});send(502,outcome(e.message));}
});
server.listen(Number(process.env.PORT || 8090),process.env.HOST || '127.0.0.1',()=>console.log('Motor didactico escuchando'));
