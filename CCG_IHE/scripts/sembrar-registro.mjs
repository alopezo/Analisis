// Conserva los tarballs oficiales. Evita desempaquetarlos para volver a empaquetar
// miles de archivos al poblar las dependencias del registro de laboratorio.
import fs from 'node:fs/promises';
import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
const registry='http://localhost:4873';
const dir=new URL('../tmp/vendor/',import.meta.url);
function manifest(archive) {
  const tar=gunzipSync(archive);
  for(let i=0;i+512<=tar.length;) {
    const header=tar.subarray(i,i+512);
    const name=header.subarray(0,100).toString().replace(/\0.*$/s,'');
    const size=parseInt(header.subarray(124,136).toString().replace(/\0.*$/s,'').trim() || '0',8);
    if(name==='package/package.json') return JSON.parse(tar.subarray(i+512,i+512+size).toString('utf8').replace(/^\uFEFF/,''));
    i+=512+Math.ceil(size/512)*512;
  }
  throw Error('package.json ausente');
}
for(const file of (await fs.readdir(dir)).filter(n=>n.endsWith('.tgz'))) {
  const archive=await fs.readFile(new URL(file,dir));
  const m=manifest(archive);
  if(!/^[a-z0-9.-]+$/.test(m.name) || !/^[0-9.]+$/.test(m.version)) throw Error('Identificador inesperado');
  const existing=await fetch(registry+'/'+m.name,{signal:AbortSignal.timeout(30000)});
  if(existing.ok && (await existing.json()).versions?.[m.version]) {console.log('Existe '+m.name+'@'+m.version);continue;}
  const filename=m.name+'-'+m.version+'.tgz';
  const version={...m,dist:{shasum:createHash('sha1').update(archive).digest('hex'),tarball:registry+'/'+m.name+'/-/'+filename}};
  const body={_id:m.name,name:m.name,'dist-tags':{latest:m.version},versions:{[m.version]:version},_attachments:{[filename]:{content_type:'application/octet-stream',data:archive.toString('base64'),length:archive.length}}};
  const response=await fetch(registry+'/'+m.name,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(60000)});
  if(!response.ok) throw Error(m.name+': '+response.status+' '+await response.text());
  console.log('Disponible '+m.name+'@'+m.version);
}
